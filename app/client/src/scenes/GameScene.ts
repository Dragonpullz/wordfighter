import Phaser from "phaser";
import { GRID_SIZE, type Direction, type ItemType, type MatchSnapshot } from "@word-fighter/shared";
import type { Connection } from "../net/connection.js";
import { W, H, MID_X, COL, HEX, FONT } from "../theme.js";
import { GNOME_FRAME_COUNT, GNOME_SHEETS, BLUE_GNOME_IDLE_KEY, BLUE_GNOME_IDLE_ANIM } from "../assets.js";

// 16:9 layout — board is a centered square, HUD panels on left & right
const BOARD_SIZE = H - 40; // 680px tall board (floor grid + surrounding wall frame)
const BOARD_X = MID_X - BOARD_SIZE / 2;  // left edge of board
const BOARD_Y = 20;                       // top edge of board

// The dungeon wall frame is real art (AutoSprites). Its inner opening is inset
// ~8.4% on each side; the play grid is rendered separately inside that opening.
const FRAME_BORDER = Math.round(BOARD_SIZE * 0.084);
const FLOOR_X = BOARD_X + FRAME_BORDER;    // play grid origin (inside the walls)
const FLOOR_Y = BOARD_Y + FRAME_BORDER;
const FLOOR_SIZE = BOARD_SIZE - FRAME_BORDER * 2; // play grid size
const CELL = FLOOR_SIZE / GRID_SIZE;
const FLOOR_TEX = "dungeon-floor";

const PANEL_W = BOARD_X - 20;  // width of each side panel
const LEFT_PANEL_X = 10;
const RIGHT_PANEL_X = BOARD_X + BOARD_SIZE + 10;

const COLORS = [COL.playerBlue, COL.playerRed];
const COLOR_HEX = [HEX.blue, HEX.red];
const ITEM_LABELS: Record<ItemType, string> = { PICKAXE: "PICK", STUN_BOMB: "BOMB", SPEED_BOOTS: "GO" };
const ITEM_COLORS: Record<ItemType, number> = { PICKAXE: 0x72a7ff, STUN_BOMB: 0xff5c8a, SPEED_BOOTS: 0xf7d45a };
import { ITEM_TEXTURE_KEYS } from "../items.js";

const GNOME_IDLE_LOOP_FRAMES = 30;
const INTERP = 0.28;          // render-position smoothing toward authoritative snapshot

// The AutoSprites frames place the character's feet at different vertical fractions
// per sheet (red sits ~0.97, blue ~0.84-0.92). We anchor each sheet at its real feet
// pixel so the gnome plants on the tile instead of floating. Keyed by animation key.
const GNOME_FEET: Record<string, number> = {
  "gnome-idle-down": 0.969,
  "gnome-idle-down-blue": 0.846,
  "gnome-walk-up": 0.964,
  "gnome-walk-right": 0.970,
  "gnome-walk-down": 0.967,
  "gnome-walk-northeast": 0.967,
  "gnome-walk-southeast": 0.965,
  "gnome-walk-left": 0.877,
  "gnome-walk-northwest": 0.820,
  "gnome-walk-southwest": 0.924,
  "gnome-walk-up-blue": 0.882,
  "gnome-walk-right-blue": 0.923,
  "gnome-walk-down-blue": 0.912,
  "gnome-walk-northeast-blue": 0.868,
  "gnome-walk-southeast-blue": 0.915,
  "gnome-walk-left-blue": 0.823,
  "gnome-walk-northwest-blue": 0.854,
  "gnome-walk-southwest-blue": 0.886,
};
const GNOME_FEET_DEFAULT = 0.93;
const GNOME_FOOT_Y = CELL * 0.30;   // contact point below the cell centre (matches the shadow)

// Depth bands keep the layered scene ordered without rebuilding everything each frame.
const DEPTH = { static: 0, letters: 5, board: 6, gnome: 10, hud: 20, edit: 1000 } as const;

interface GnomeView {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Sprite;
  ring: Phaser.GameObjects.Graphics;
  name: Phaser.GameObjects.Text;
}

// ─── Decor editor ───────────────────────────────────────────────────────────
// Static wall props are data-driven so they can be dragged/scaled live in an
// in-game admin editor (toggle with F2). Edits persist to localStorage and can
// be exported (P) to bake back into defaultDecor().
const DECOR_LS_KEY = "wf-decor-layout-v1";

// Assets that can be spawned from the editor's "add" palette (N to cycle, A to add).
const DECOR_ASSETS: { key: string; name: string }[] = [
  { key: "dungeon-door", name: "door" },
  { key: "dungeon-plant", name: "plant" },
  { key: "dungeon-bones", name: "bones" },
];

interface DecorDef {
  id: string;    // unique instance id (allows duplicates of the same texture)
  key: string;   // texture key
  name: string;  // human label
  x: number; y: number;
  w: number; h: number;   // display size in px
  ox: number; oy: number; // origin
  rot: number;            // rotation in degrees
  depth: number;
}

let decorIdSeq = 0;
function nextDecorId(key: string): string {
  return `${key}-${Date.now().toString(36)}-${(decorIdSeq++).toString(36)}`;
}

function defaultDecor(): DecorDef[] {
  const cx = BOARD_X + BOARD_SIZE / 2;
  const doorH = FRAME_BORDER * 2.2;
  return [
    { id: "door", key: "dungeon-door", name: "door", x: Math.round(cx), y: Math.round(FLOOR_Y), w: Math.round(doorH * 0.878), h: Math.round(doorH), ox: 0.5, oy: 1, rot: 0, depth: DEPTH.static + 3 },
    { id: "plant", key: "dungeon-plant", name: "plant", x: Math.round(BOARD_X - 20), y: Math.round(BOARD_Y + BOARD_SIZE - FRAME_BORDER * 0.95), w: Math.round(FRAME_BORDER * 2.6), h: Math.round(FRAME_BORDER * 2.6), ox: 0.5, oy: 0.5, rot: 0, depth: DEPTH.static + 4 },
    { id: "bones", key: "dungeon-bones", name: "bones", x: Math.round(BOARD_X + BOARD_SIZE + 20), y: Math.round(BOARD_Y + BOARD_SIZE - FRAME_BORDER * 0.95), w: Math.round(FRAME_BORDER * 2.6), h: Math.round(FRAME_BORDER * 2.6), ox: 0.5, oy: 0.5, rot: 0, depth: DEPTH.static + 4 },
  ];
}

export class GameScene extends Phaser.Scene {
  private connection!: Connection;
  private lastDirection: Direction = "STOP";
  private keys!: {
    up: Phaser.Input.Keyboard.Key[];
    down: Phaser.Input.Keyboard.Key[];
    left: Phaser.Input.Keyboard.Key[];
    right: Phaser.Input.Keyboard.Key[];
    space: Phaser.Input.Keyboard.Key;
    esc: Phaser.Input.Keyboard.Key;
    useItem: Phaser.Input.Keyboard.Key[];
    enter: Phaser.Input.Keyboard.Key;
  };

  // Persistent layers / objects (built once or updated in place — never rebuilt per frame)
  private staticBuilt = false;
  private lettersLayer?: Phaser.GameObjects.Container;
  private letterSig = "";
  private gnomes: Record<string, GnomeView> = {};
  private renderPos: Record<string, { x: number; y: number }> = {};

  // Per-frame layers (cheap to recreate; small object counts)
  private dynBoard?: Phaser.GameObjects.Container;
  private dynHud?: Phaser.GameObjects.Container;

  // Click-to-move (Diablo-style): steer the local gnome toward a floor target.
  private moveTarget?: { x: number; y: number }; // game-space (screen) coords
  private pointerHeld = false;

  // Decor editor state
  private decorDefs: DecorDef[] = [];
  private decorImages: Record<string, Phaser.GameObjects.Image> = {};
  private editMode = false;
  private editSelected = 0;
  private editPalette = 0;
  private editOverlay?: Phaser.GameObjects.Container;
  private editText?: Phaser.GameObjects.Text;

  // Window-level toggle so function keys (F2) reliably reach us — Phaser's
  // keyboard plugin does not emit keydown for F-keys.
  private onToggleKey = (e: KeyboardEvent): void => {
    if (e.key === "F2" || e.key === "`" || e.key === "~") {
      e.preventDefault();
      this.toggleEditMode();
    }
  };

  // ─── Click-to-move pointer handlers (Diablo-style) ──────────────────────────
  /** True while the local player can be steered by the mouse this moment. */
  private canClickMove(): boolean {
    if (this.editMode || this.connection.result) return false;
    const phase = this.connection.snapshot?.phase;
    return phase !== "TIEBREAKER";
  }

  private onPointerDown = (p: Phaser.Input.Pointer): void => {
    if (!this.canClickMove()) return;
    const inFloor =
      p.worldX >= FLOOR_X && p.worldX <= FLOOR_X + FLOOR_SIZE &&
      p.worldY >= FLOOR_Y && p.worldY <= FLOOR_Y + FLOOR_SIZE;
    if (!inFloor) return;
    this.pointerHeld = true;
    this.moveTarget = { x: p.worldX, y: p.worldY };
  };

  private onPointerMove = (p: Phaser.Input.Pointer): void => {
    if (!this.pointerHeld || !this.canClickMove()) return;
    this.moveTarget = { x: p.worldX, y: p.worldY };
  };

  private onPointerUp = (): void => {
    this.pointerHeld = false;
    // Leave moveTarget set so a single click walks to the release point, then stops.
  };

  constructor() {
    super("game");
  }

  init(): void {
    this.connection = this.registry.get("connection") as Connection;
  }

  create(): void {
    // Reset persistent state on (re)entry so a rematch rebuilds cleanly.
    this.staticBuilt = false;
    this.letterSig = "";
    this.lettersLayer = undefined;
    this.dynBoard = undefined;
    this.dynHud = undefined;
    this.gnomes = {};
    this.renderPos = {};
    this.decorDefs = [];
    this.decorImages = {};
    this.moveTarget = undefined;
    this.pointerHeld = false;
    this.editMode = false;
    this.editSelected = 0;
    this.editPalette = 0;
    this.editOverlay = undefined;
    this.editText = undefined;

    const kb = this.input.keyboard;
    if (kb) {
      const key = (code: number) => kb.addKey(code, false, false);
      const K = Phaser.Input.Keyboard.KeyCodes;
      this.keys = {
        up: [key(K.W), key(K.UP)],
        down: [key(K.S), key(K.DOWN)],
        left: [key(K.A), key(K.LEFT)],
        right: [key(K.D), key(K.RIGHT)],
        space: key(K.SPACE),
        esc: key(K.ESC),
        useItem: [key(K.E), key(K.SHIFT)],
        enter: key(K.ENTER),
      };
      kb.on("keydown", (e: KeyboardEvent) => this.onKeyDown(e));
      kb.on("keyup", () => this.updateMovement());
    }

    this.input.on("pointerdown", this.onPointerDown);
    this.input.on("pointermove", this.onPointerMove);
    this.input.on("pointerup", this.onPointerUp);

    this.buildFloorTexture();
    this.createGnomeAnimations();

    window.addEventListener("keydown", this.onToggleKey);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener("keydown", this.onToggleKey);
      this.input.off("pointerdown", this.onPointerDown);
      this.input.off("pointermove", this.onPointerMove);
      this.input.off("pointerup", this.onPointerUp);
      if (this.editMode) this.exitEditMode();
    });
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (this.editMode) { this.handleEditKey(e); return; }

    const snapshot = this.connection.snapshot;
    if (!snapshot) return;

    if (this.connection.result) {
      if (e.key === "Enter") this.connection.rematchReady();
      return;
    }

    if (snapshot.phase === "TIEBREAKER" && this.connection.tieBeat && !e.repeat) {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const action: Direction | null =
        k === "w" || k === "ArrowUp" ? "UP" :
        k === "a" || k === "ArrowLeft" ? "LEFT" :
        k === "s" || k === "ArrowDown" ? "DOWN" :
        k === "d" || k === "ArrowRight" ? "RIGHT" :
        e.key === " " ? "STOP" : null;
      if (action) {
        e.preventDefault();
        this.connection.sendTiebreakerInput(this.connection.tieBeat.id, action);
      }
      return;
    }

    if (e.key === " ") { e.preventDefault(); this.connection.toggleTrace(); }
    else if (e.key === "Escape" || e.key === "Backspace") { e.preventDefault(); this.connection.clearPath(); }
    else if (e.key === "e" || e.key === "E" || e.key === "Shift") { e.preventDefault(); this.connection.useItemAction(); }

    this.updateMovement();
  }

  private updateMovement(): void {
    if (!this.keys) return;
    const held = (group: Phaser.Input.Keyboard.Key[]) => group.some((k) => k.isDown);
    const up = held(this.keys.up);
    const down = held(this.keys.down);
    const left = held(this.keys.left);
    const right = held(this.keys.right);

    let direction: Direction = "STOP";
    if (up && right) direction = "UP_RIGHT";
    else if (up && left) direction = "UP_LEFT";
    else if (down && right) direction = "DOWN_RIGHT";
    else if (down && left) direction = "DOWN_LEFT";
    else if (up) direction = "UP";
    else if (down) direction = "DOWN";
    else if (left) direction = "LEFT";
    else if (right) direction = "RIGHT";

    if (direction !== "STOP") {
      this.moveTarget = undefined; // keyboard takes over from click-to-move
    } else if (this.moveTarget) {
      return; // all keys released but click-to-move is still steering — don't send STOP
    }

    if (direction !== this.lastDirection) {
      this.lastDirection = direction;
      this.connection.move(direction);
    }
  }

  /** Direction (one of 8) pointing from the gnome toward a screen vector. */
  private dirFromVector(dx: number, dy: number): Direction {
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI; // screen space: +y is down
    const idx = ((Math.round(angle / 45) % 8) + 8) % 8;
    const map: Direction[] = ["RIGHT", "DOWN_RIGHT", "DOWN", "DOWN_LEFT", "LEFT", "UP_LEFT", "UP", "UP_RIGHT"];
    return map[idx] ?? "STOP";
  }

  /** Steers the local gnome toward the active click-to-move target each frame. */
  private updateClickMove(snapshot: MatchSnapshot): void {
    if (!this.moveTarget) return;
    if (!this.canClickMove()) { this.moveTarget = undefined; this.pointerHeld = false; return; }

    const me = this.connection.playerId ? snapshot.players[this.connection.playerId] : null;
    if (!me) return;

    const px = FLOOR_X + me.x * CELL;
    const py = FLOOR_Y + me.y * CELL;
    const dx = this.moveTarget.x - px;
    const dy = this.moveTarget.y - py;
    const distCells = Math.hypot(dx, dy) / CELL;

    // Close enough: stop. If still holding the button, keep the target so a drag resumes.
    if (distCells < 0.25) {
      if (this.lastDirection !== "STOP") { this.lastDirection = "STOP"; this.connection.move("STOP"); }
      if (!this.pointerHeld) this.moveTarget = undefined;
      return;
    }

    const dir = this.dirFromVector(dx, dy);
    if (dir !== this.lastDirection) { this.lastDirection = dir; this.connection.move(dir); }
  }

  override update(): void {
    const snapshot = this.connection.snapshot;
    if (!snapshot) return;

    this.buildStatic();
    this.ensureLetters(snapshot);

    // Rebuild only the lightweight dynamic layers each frame; gnomes persist & interpolate.
    this.dynBoard?.destroy(true);
    this.dynHud?.destroy(true);
    const board = this.add.container().setDepth(DEPTH.board);
    const hud = this.add.container().setDepth(DEPTH.hud);
    this.dynBoard = board;
    this.dynHud = hud;

    const g = this.add.graphics();
    board.add(g);
    this.drawTraceGlow(g, snapshot);
    this.drawPaths(g, snapshot);
    this.drawItems(g, board, snapshot);

    this.updateGnomes(snapshot);
    this.drawHUD(hud, snapshot);

    this.updateClickMove(snapshot);

    if (this.editMode) this.updateEditOverlay();
  }

  /** Builds the static scene once: background, side panels, dungeon frame, floor, decor props. */
  private buildStatic(): void {
    if (this.staticBuilt) return;
    this.staticBuilt = true;

    const bg = this.add.graphics().setDepth(DEPTH.static);
    bg.fillStyle(COL.bg, 1);
    bg.fillRect(0, 0, W, H);
    this.drawSidePanels(bg);

    if (this.textures.exists("dungeon-frame")) {
      this.add.image(BOARD_X, BOARD_Y, "dungeon-frame")
        .setOrigin(0, 0)
        .setDisplaySize(BOARD_SIZE, BOARD_SIZE)
        .setDepth(DEPTH.static + 1);
    }
    if (this.textures.exists(FLOOR_TEX)) {
      this.add.image(FLOOR_X, FLOOR_Y, FLOOR_TEX).setOrigin(0, 0).setDepth(DEPTH.static + 2);
    }
    this.drawDecor();
  }

  /** Decor props mounted on the wall frame. Data-driven so they can be moved/scaled
   *  live in the in-game decor editor (F2). Kept off the play grid by design. */
  private drawDecor(): void {
    this.decorDefs = this.loadDecor();
    for (const def of this.decorDefs) this.addDecorImage(def);
  }

  /** Creates (or recreates) the live image for a decor def, keyed by its id. */
  private addDecorImage(def: DecorDef): Phaser.GameObjects.Image | undefined {
    if (!this.textures.exists(def.key)) return undefined;
    const img = this.add.image(def.x, def.y, def.key)
      .setOrigin(def.ox, def.oy)
      .setDisplaySize(def.w, def.h)
      .setAngle(def.rot)
      .setDepth(def.depth);
    this.decorImages[def.id] = img;
    return img;
  }

  // ─── Decor editor ──────────────────────────────────────────────────────────

  private loadDecor(): DecorDef[] {
    try {
      const raw = localStorage.getItem(DECOR_LS_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<DecorDef>[];
        if (Array.isArray(saved) && saved.length) {
          return saved
            .filter((s) => s && typeof s.key === "string")
            .map((s) => this.normalizeDef(s));
        }
      }
    } catch { /* ignore malformed saved layout */ }
    return defaultDecor();
  }

  /** Fills any missing fields on a saved def (back-compat with older layouts). */
  private normalizeDef(s: Partial<DecorDef>): DecorDef {
    return {
      id: s.id ?? nextDecorId(s.key ?? "decor"),
      key: s.key ?? "dungeon-bones",
      name: s.name ?? s.key ?? "decor",
      x: s.x ?? BOARD_X + BOARD_SIZE / 2,
      y: s.y ?? BOARD_Y + BOARD_SIZE / 2,
      w: s.w ?? FRAME_BORDER * 2,
      h: s.h ?? FRAME_BORDER * 2,
      ox: s.ox ?? 0.5,
      oy: s.oy ?? 0.5,
      rot: s.rot ?? 0,
      depth: s.depth ?? DEPTH.static + 4,
    };
  }

  private saveDecor(): void {
    try {
      localStorage.setItem(DECOR_LS_KEY, JSON.stringify(this.decorDefs));
    } catch { /* storage may be unavailable */ }
  }

  /** Destroys all decor images and rebuilds them from the current defs. */
  private rebuildDecor(): void {
    for (const img of Object.values(this.decorImages)) img.destroy();
    this.decorImages = {};
    for (const def of this.decorDefs) {
      const img = this.addDecorImage(def);
      if (img && this.editMode) {
        img.setInteractive({ draggable: true, useHandCursor: true });
        this.input.setDraggable(img);
      }
    }
  }

  /** Re-applies the working defs to the live decor images. */
  private applyDecor(): void {
    for (const def of this.decorDefs) {
      const img = this.decorImages[def.id];
      if (!img) continue;
      img.setPosition(def.x, def.y).setOrigin(def.ox, def.oy).setDisplaySize(def.w, def.h).setAngle(def.rot).setDepth(def.depth);
    }
  }

  private toggleEditMode(): void {
    this.editMode = !this.editMode;
    if (this.editMode) this.enterEditMode();
    else this.exitEditMode();
  }

  private enterEditMode(): void {
    for (const def of this.decorDefs) {
      const img = this.decorImages[def.id];
      if (!img) continue;
      img.setInteractive({ draggable: true, useHandCursor: true });
      this.input.setDraggable(img);
    }
    this.input.on("dragstart", this.onDecorDragStart);
    this.input.on("drag", this.onDecorDrag);
    this.buildEditOverlay();
  }

  private exitEditMode(): void {
    this.input.off("dragstart", this.onDecorDragStart);
    this.input.off("drag", this.onDecorDrag);
    for (const def of this.decorDefs) this.decorImages[def.id]?.disableInteractive();
    this.editOverlay?.destroy(true);
    this.editOverlay = undefined;
    this.editText = undefined;
    this.saveDecor();
  }

  private onDecorDragStart = (_p: Phaser.Input.Pointer, obj: Phaser.GameObjects.GameObject): void => {
    const idx = this.decorDefs.findIndex((d) => this.decorImages[d.id] === obj);
    if (idx >= 0) this.editSelected = idx;
  };

  private onDecorDrag = (_p: Phaser.Input.Pointer, obj: Phaser.GameObjects.GameObject, dragX: number, dragY: number): void => {
    const def = this.decorDefs.find((d) => this.decorImages[d.id] === obj);
    if (!def) return;
    def.x = Math.round(dragX);
    def.y = Math.round(dragY);
    (obj as Phaser.GameObjects.Image).setPosition(def.x, def.y);
    this.saveDecor();
  };

  private scaleDef(def: DecorDef, factor: number): void {
    def.w = Math.max(8, Math.round(def.w * factor));
    def.h = Math.max(8, Math.round(def.h * factor));
  }

  /** Spawns the currently-highlighted palette asset at the board centre. */
  private addDecor(): void {
    const asset = DECOR_ASSETS[this.editPalette];
    if (!asset || !this.textures.exists(asset.key)) return;
    const size = Math.round(FRAME_BORDER * 2.6);
    const def: DecorDef = {
      id: nextDecorId(asset.key),
      key: asset.key,
      name: asset.name,
      x: Math.round(BOARD_X + BOARD_SIZE / 2),
      y: Math.round(BOARD_Y + BOARD_SIZE / 2),
      w: size, h: size, ox: 0.5, oy: 0.5, rot: 0, depth: DEPTH.static + 4,
    };
    this.decorDefs.push(def);
    const img = this.addDecorImage(def);
    if (img) {
      img.setInteractive({ draggable: true, useHandCursor: true });
      this.input.setDraggable(img);
    }
    this.editSelected = this.decorDefs.length - 1;
    this.editText?.setData("flash", `ADDED ${asset.name}`);
    this.saveDecor();
  }

  /** Removes the selected decor instance. */
  private deleteSelected(): void {
    const def = this.decorDefs[this.editSelected];
    if (!def) return;
    this.decorImages[def.id]?.destroy();
    delete this.decorImages[def.id];
    this.decorDefs.splice(this.editSelected, 1);
    if (this.editSelected >= this.decorDefs.length) this.editSelected = Math.max(0, this.decorDefs.length - 1);
    this.editText?.setData("flash", `DELETED ${def.name}`);
    this.saveDecor();
  }

  /** Handles editor keyboard while edit mode is active. */
  private handleEditKey(e: KeyboardEvent): void {
    const def = this.decorDefs[this.editSelected];
    const step = e.shiftKey ? 10 : 1;
    const scaleStep = e.shiftKey ? 0.08 : 0.02;
    const rotStep = e.shiftKey ? 15 : 5;
    switch (e.key) {
      case "Tab": this.editSelected = (this.editSelected + 1) % Math.max(1, this.decorDefs.length); break;
      case "ArrowLeft": if (def) def.x -= step; break;
      case "ArrowRight": if (def) def.x += step; break;
      case "ArrowUp": if (def) def.y -= step; break;
      case "ArrowDown": if (def) def.y += step; break;
      case "[": if (def) this.scaleDef(def, 1 - scaleStep); break;
      case "]": if (def) this.scaleDef(def, 1 + scaleStep); break;
      case ",": case "<": if (def) def.rot = Math.round(def.rot - rotStep); break;
      case ".": case ">": if (def) def.rot = Math.round(def.rot + rotStep); break;
      case "n": case "N": this.editPalette = (this.editPalette + 1) % DECOR_ASSETS.length; break;
      case "a": case "A": this.addDecor(); break;
      case "x": case "X": case "Delete": this.deleteSelected(); break;
      case "p": case "P": this.exportDecor(); break;
      case "r": case "R": this.decorDefs = defaultDecor(); this.editSelected = 0; this.rebuildDecor(); break;
      default: return;
    }
    e.preventDefault();
    this.applyDecor();
    this.saveDecor();
  }

  /** Logs + copies the current layout so it can be baked into defaultDecor(). */
  private exportDecor(): void {
    const json = JSON.stringify(this.decorDefs, null, 2);
    // eslint-disable-next-line no-console
    console.log("[decor layout]\n" + json);
    try { void navigator.clipboard?.writeText(json); } catch { /* clipboard may be blocked */ }
    this.editText?.setData("flash", "EXPORTED → console + clipboard");
  }

  private buildEditOverlay(): void {
    const c = this.add.container(0, 0).setDepth(DEPTH.edit);
    const bg = this.add.graphics();
    bg.fillStyle(0x0a0e17, 0.85);
    bg.fillRoundedRect(MID_X - 260, 12, 520, 110, 8);
    bg.lineStyle(1, COL.gold, 0.5);
    bg.strokeRoundedRect(MID_X - 260, 12, 520, 110, 8);
    const text = this.add.text(MID_X, 22, "", {
      color: HEX.white, fontSize: "12px", fontFamily: FONT.mono, align: "center",
    }).setOrigin(0.5, 0);
    c.add([bg, text]);
    this.editOverlay = c;
    this.editText = text;
    this.updateEditOverlay();
  }

  private updateEditOverlay(): void {
    if (!this.editText) return;
    const def = this.decorDefs[this.editSelected];
    const sel = def ? `▶ ${def.name}  x:${def.x} y:${def.y} w:${def.w} h:${def.h} r:${def.rot}°` : "(no prop)";
    const palette = DECOR_ASSETS[this.editPalette];
    const add = `add: ${palette?.name ?? "—"} (N cycle · A add · X delete)`;
    const flash = this.editText.getData("flash") as string | undefined;
    this.editText.setText([
      "DECOR EDIT — F2 exit · drag/arrows move (Shift=10) · [ ] scale · , . rotate · Tab next · P export · R reset",
      sel,
      add,
      flash ?? "",
    ].join("\n"));
    if (flash) this.editText.setData("flash", undefined);
  }


  private createGnomeAnimations(): void {
    for (const sheet of GNOME_SHEETS) {
      if (this.anims.exists(sheet.anim) || !this.textures.exists(sheet.key)) continue;
      const isIdle = sheet.anim.startsWith("gnome-idle");
      const frameCount = isIdle ? GNOME_IDLE_LOOP_FRAMES : GNOME_FRAME_COUNT;
      this.anims.create({
        key: sheet.anim,
        frames: this.anims.generateFrameNumbers(sheet.key, { start: 0, end: frameCount - 1 }),
        frameRate: isIdle ? 8 : 12,
        repeat: -1,
      });
    }
  }

  /** Picks the gnome animation for a facing direction + motion state. */
  private gnomeAnim(facing: Direction, moving: boolean, idx: number): { key: string; flip: boolean } {
    // Player 0 uses the weaponless blue walk set when available; fall back to red.
    const blue = idx === 0;
    const walk = (base: string): string => {
      const tinted = blue ? `${base}-blue` : base;
      return this.anims.exists(tinted) ? tinted : base;
    };
    if (!moving) {
      if (idx === 0 && this.anims.exists(BLUE_GNOME_IDLE_ANIM)) return { key: BLUE_GNOME_IDLE_ANIM, flip: false };
      return { key: "gnome-idle-down", flip: false };
    }
    switch (facing) {
      case "RIGHT": return { key: walk("gnome-walk-right"), flip: false };
      case "LEFT": return { key: walk("gnome-walk-left"), flip: false };
      case "UP": return { key: walk("gnome-walk-up"), flip: false };
      case "DOWN": return { key: walk("gnome-walk-down"), flip: false };
      case "UP_RIGHT": return { key: walk("gnome-walk-northeast"), flip: false };
      case "UP_LEFT": return { key: walk("gnome-walk-northwest"), flip: false };
      case "DOWN_RIGHT": return { key: walk("gnome-walk-southeast"), flip: false };
      case "DOWN_LEFT": return { key: walk("gnome-walk-southwest"), flip: false };
      default: return { key: walk("gnome-walk-down"), flip: false };
    }
  }

  private createGnome(idx: number): GnomeView {
    const color = COLORS[idx] ?? COL.playerBlue;
    const container = this.add.container(0, 0).setDepth(DEPTH.gnome);

    // Soft contact shadow at the feet — sits on the tile the gnome occupies.
    const shadow = this.add.ellipse(0, CELL * 0.30, CELL * 0.52, CELL * 0.15, 0x000000, 0.22);

    // Soft selection halo under the feet (gentle filled glow + faint rim).
    const ring = this.add.graphics();
    ring.fillStyle(color, 0.12);
    ring.fillEllipse(0, CELL * 0.30, CELL * 0.78, CELL * 0.26);
    ring.lineStyle(1.5, color, 0.30);
    ring.strokeEllipse(0, CELL * 0.30, CELL * 0.78, CELL * 0.26);

    const useBlue = idx === 0 && this.anims.exists(BLUE_GNOME_IDLE_ANIM);
    const idleKey = useBlue ? BLUE_GNOME_IDLE_KEY : "gnome-idle-down";
    const idleAnim = useBlue ? BLUE_GNOME_IDLE_ANIM : "gnome-idle-down";
    const sprite = this.add.sprite(0, GNOME_FOOT_Y, idleKey, 0);
    sprite.setDisplaySize(CELL * 1.55, CELL * 1.55);
    sprite.setOrigin(0.5, GNOME_FEET[idleAnim] ?? GNOME_FEET_DEFAULT);   // feet plant on the tile
    if (this.anims.exists(idleAnim)) sprite.play(idleAnim);

    const name = this.add.text(0, -CELL * 1.05, "", {
      color: COLOR_HEX[idx] ?? HEX.blue, fontSize: "11px", fontStyle: "bold", fontFamily: FONT.body,
    }).setOrigin(0.5, 1);

    container.add([shadow, ring, sprite, name]);
    return { container, sprite, ring, name };
  }

  /** Updates persistent gnome sprites with interpolation + walk animations (smooth movement). */
  private updateGnomes(snapshot: MatchSnapshot): void {
    const players = Object.values(snapshot.players);
    const live = new Set(players.map((p) => p.id));

    for (const id of Object.keys(this.gnomes)) {
      if (!live.has(id)) {
        this.gnomes[id]!.container.destroy();
        delete this.gnomes[id];
        delete this.renderPos[id];
      }
    }

    players.forEach((player, idx) => {
      let rp = this.renderPos[player.id];
      if (!rp) {
        rp = { x: player.x, y: player.y };
        this.renderPos[player.id] = rp;
      }
      rp.x = Phaser.Math.Linear(rp.x, player.x, INTERP);
      rp.y = Phaser.Math.Linear(rp.y, player.y, INTERP);
      // The server reports movement authoritatively; inferring it from the
      // interpolation residual flickers between snapshots and snaps the gnome
      // back to the front-facing idle, so trust the snapshot flag instead.
      const moving = player.moving;

      // player.x/y are grid-centre coordinates (cell index = floor(pos)); map straight to screen.
      const px = FLOOR_X + rp.x * CELL;
      const py = FLOOR_Y + rp.y * CELL;

      let view = this.gnomes[player.id];
      if (!view) view = this.gnomes[player.id] = this.createGnome(idx);

      view.container.setPosition(px, py).setDepth(DEPTH.gnome + py * 0.001);
      view.container.setAlpha(player.connected ? 1 : 0.4);

      const { key, flip } = this.gnomeAnim(player.facing, moving, idx);
      if (this.anims.exists(key) && view.sprite.anims.currentAnim?.key !== key) {
        view.sprite.play(key);
        view.sprite.setOrigin(0.5, GNOME_FEET[key] ?? GNOME_FEET_DEFAULT);   // re-plant feet per sheet
      }
      view.sprite.setFlipX(flip);

      view.ring.setVisible(player.id === this.connection.playerId);
      if (view.name.text !== player.name) view.name.setText(player.name);
    });
  }

  /** Per-player trace tiles glow — bright for the local player, faint for the opponent. */
  private drawTraceGlow(g: Phaser.GameObjects.Graphics, snapshot: MatchSnapshot): void {
    Object.values(snapshot.players).forEach((player, idx) => {
      const isSelf = player.id === this.connection.playerId;
      const color = COLORS[idx] ?? COL.playerBlue;
      const alpha = isSelf ? 0.28 : 0.05;
      for (const c of player.path) {
        const cx = FLOOR_X + c.x * CELL;
        const cy = FLOOR_Y + c.y * CELL;
        g.fillStyle(color, alpha);
        g.fillRoundedRect(cx + 2, cy + 2, CELL - 4, CELL - 4, 6);
        if (isSelf) {
          g.lineStyle(2, color, 0.55);
          g.strokeRoundedRect(cx + 2, cy + 2, CELL - 4, CELL - 4, 6);
        }
      }
    });
  }

  private drawSidePanels(g: Phaser.GameObjects.Graphics): void {
    // Left panel
    g.fillStyle(COL.panelDark, 0.7);
    g.fillRoundedRect(LEFT_PANEL_X, 10, PANEL_W, H - 20, 12);
    g.lineStyle(1, COL.panelBorder, 0.4);
    g.strokeRoundedRect(LEFT_PANEL_X, 10, PANEL_W, H - 20, 12);

    // Right panel
    g.fillStyle(COL.panelDark, 0.7);
    g.fillRoundedRect(RIGHT_PANEL_X, 10, PANEL_W, H - 20, 12);
    g.lineStyle(1, COL.panelBorder, 0.4);
    g.strokeRoundedRect(RIGHT_PANEL_X, 10, PANEL_W, H - 20, 12);
  }

  /** Bakes the stone floor grid (the play area) into one texture, sized to the frame opening. */
  private buildFloorTexture(): void {
    if (this.textures.exists(FLOOR_TEX)) this.textures.remove(FLOOR_TEX);
    const tex = this.textures.createCanvas(FLOOR_TEX, FLOOR_SIZE, FLOOR_SIZE);
    if (!tex) return;
    const ctx = tex.getContext();
    if (!ctx) return;
    const S = FLOOR_SIZE;

    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    };
    const bevel = (
      x: number, y: number, w: number, h: number, r: number,
      cr: number, cg: number, cb: number, hi: number, sh: number,
    ) => {
      rr(x, y, w, h, r);
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fill();
      const grad = ctx.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, `rgba(255,255,255,${hi})`);
      grad.addColorStop(0.16, "rgba(255,255,255,0)");
      grad.addColorStop(0.82, "rgba(0,0,0,0)");
      grad.addColorStop(1, `rgba(0,0,0,${sh})`);
      rr(x, y, w, h, r);
      ctx.fillStyle = grad;
      ctx.fill();
    };
    const hash = (a: number, b: number) => ((a * 73856093) ^ (b * 19349663)) >>> 0;

    ctx.clearRect(0, 0, S, S);

    // Dark recess the floor sits in — reads as mortar/shadow under the tiles
    ctx.fillStyle = "#171b28";
    rr(0, 0, S, S, 8);
    ctx.fill();

    // Stone floor grid — blue-grey beveled brick tiles with a hand-painted speckle
    for (let gy = 0; gy < GRID_SIZE; gy++) {
      for (let gx = 0; gx < GRID_SIZE; gx++) {
        const seed = hash(gx + 1, gy + 1);
        const dv = (seed % 22) - 10;
        const gap = CELL * 0.05;
        const tx = gx * CELL + gap;
        const ty = gy * CELL + gap;
        const ts = CELL - gap * 2;
        bevel(tx, ty, ts, ts, CELL * 0.1, 128 + dv, 137 + dv, 162 + dv, 0.16, 0.24);

        const sp = (seed >> 3) % 5;
        const span = Math.max(1, Math.floor(ts));
        for (let k = 0; k < sp; k++) {
          const hx = tx + ((seed >> (k * 3 + 2)) % span);
          const hy = ty + ((seed >> (k * 2 + 5)) % span);
          ctx.fillStyle = (seed >> k) & 1 ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.12)";
          ctx.beginPath(); ctx.arc(hx, hy, 1.4, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // Inner shadow around the floor edge where it meets the wall
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 4;
    rr(1, 1, S - 2, S - 2, 8);
    ctx.stroke();

    // Warm torch light bleeding in from the top edge
    const warm = ctx.createRadialGradient(S / 2, 0, 10, S / 2, 0, S * 0.6);
    warm.addColorStop(0, "rgba(255,184,96,0.14)");
    warm.addColorStop(1, "rgba(255,184,96,0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, S, S);

    // Vignette darkens the corners for depth
    const vig = ctx.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.72);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(0,0,0,0.40)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, S, S);

    tex.refresh();
  }

  /** Rebuilds the engraved grid letters only when the puzzle changes (kept off the per-frame path). */
  private ensureLetters(snapshot: MatchSnapshot): void {
    const grid = snapshot.puzzle.grid;
    const sig = grid.map((row) => row.join("")).join("|");
    if (sig === this.letterSig && this.lettersLayer) return;
    this.letterSig = sig;
    this.lettersLayer?.destroy(true);

    const layer = this.add.container().setDepth(DEPTH.letters);
    const rows = grid.length;
    for (let y = 0; y < rows; y++) {
      const cols = grid[y]?.length ?? 0;
      for (let x = 0; x < cols; x++) {
        const letter = grid[y]?.[x] ?? "";
        if (!letter) continue;
        const cx = FLOOR_X + x * CELL + CELL / 2;
        const cy = FLOOR_Y + y * CELL + CELL / 2;
        layer.add(this.add.text(cx, cy, letter, {
          color: "#222634", fontSize: `${Math.floor(CELL * 0.5)}px`, fontStyle: "bold", fontFamily: "Georgia, serif",
        }).setOrigin(0.5).setShadow(0, 1, "#eef1f7", 1, false, true));
      }
    }
    this.lettersLayer = layer;
  }

  private drawPaths(g: Phaser.GameObjects.Graphics, snapshot: MatchSnapshot): void {
    Object.values(snapshot.players).forEach((player, idx) => {
      if (player.path.length < 2) return;
      const isSelf = player.id === this.connection.playerId;
      const color = COLORS[idx] ?? COL.playerBlue;
      g.lineStyle(5, color, isSelf ? 0.5 : 0.12);
      g.beginPath();
      const first = player.path[0]!;
      g.moveTo(FLOOR_X + first.x * CELL + CELL / 2, FLOOR_Y + first.y * CELL + CELL / 2);
      for (let i = 1; i < player.path.length; i++) {
        const c = player.path[i]!;
        g.lineTo(FLOOR_X + c.x * CELL + CELL / 2, FLOOR_Y + c.y * CELL + CELL / 2);
      }
      g.strokePath();
    });
  }

  private drawItems(g: Phaser.GameObjects.Graphics, layer: Phaser.GameObjects.Container, snapshot: MatchSnapshot): void {
    for (const item of snapshot.worldItems) {
      const cx = FLOOR_X + item.x * CELL + CELL / 2;
      const cy = FLOOR_Y + item.y * CELL + CELL / 2;
      const col = ITEM_COLORS[item.type] ?? 0xffffff;

      // Glow circle behind the sprite
      g.fillStyle(col, 0.2);
      g.fillCircle(cx, cy, 18);

      // Item sprite (scaled to fit within the cell)
      const textureKey = ITEM_TEXTURE_KEYS[item.type];
      if (textureKey && this.textures.exists(textureKey)) {
        const sprite = this.add.image(cx, cy, textureKey).setOrigin(0.5);
        const tex = this.textures.get(textureKey).getSourceImage();
        const maxDim = Math.max(tex.width, tex.height);
        const scale = (CELL * 0.7) / maxDim;
        sprite.setScale(scale);
        layer.add(sprite);
      } else {
        // Fallback: colored circle with label
        g.fillStyle(col, 1);
        g.fillCircle(cx, cy, 12);
        layer.add(this.add.text(cx, cy, ITEM_LABELS[item.type] ?? "?", {
          color: "#07101e", fontSize: "9px", fontStyle: "bold",
        }).setOrigin(0.5));
      }
    }
  }

  private drawHUD(L: Phaser.GameObjects.Container, snapshot: MatchSnapshot): void {
    const startLen = this.children.length;
    const me = this.connection.playerId ? snapshot.players[this.connection.playerId] : null;
    const players = Object.values(snapshot.players);
    const now = Date.now();
    const seconds = snapshot.endsAt ? Math.max(0, Math.ceil((snapshot.endsAt - now) / 1000)) : 0;

    // ─── LEFT PANEL: Player info ───
    const lx = LEFT_PANEL_X + PANEL_W / 2;

    // Round + Phase
    this.add.text(lx, 35, `ROUND ${snapshot.roundNumber}`, {
      color: HEX.gold, fontSize: "16px", fontStyle: "bold", fontFamily: FONT.title,
    }).setOrigin(0.5);

    // Timer
    const timerColor = seconds <= 10 ? HEX.red : HEX.white;
    const timerText = snapshot.phase === "COUNTDOWN" ? `${seconds}` : `${seconds}s`;
    this.add.text(lx, 65, timerText, {
      color: timerColor, fontSize: "36px", fontStyle: "bold", fontFamily: FONT.title,
    }).setOrigin(0.5);

    // Phase label
    const phaseLabel =
      snapshot.phase === "COUNTDOWN" ? "GET READY" :
      snapshot.phase === "PLAYING" ? "FIGHT!" :
      snapshot.phase === "TIEBREAKER" ? "TIEBREAKER" :
      snapshot.phase;
    this.add.text(lx, 95, phaseLabel, {
      color: HEX.orange, fontSize: "12px", fontStyle: "bold", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    // Player cards in left panel
    players.forEach((player, idx) => {
      const cardY = 140 + idx * 130;
      const color = COLORS[idx] ?? COL.playerBlue;
      const hexColor = COLOR_HEX[idx] ?? HEX.blue;
      const isSelf = player.id === this.connection.playerId;

      const panelG = this.add.graphics();
      panelG.fillStyle(color, 0.1);
      panelG.fillRoundedRect(LEFT_PANEL_X + 12, cardY, PANEL_W - 24, 110, 8);
      panelG.lineStyle(1, color, isSelf ? 0.6 : 0.25);
      panelG.strokeRoundedRect(LEFT_PANEL_X + 12, cardY, PANEL_W - 24, 110, 8);

      // Name
      this.add.text(lx, cardY + 18, player.name, {
        color: hexColor, fontSize: "14px", fontStyle: "bold", fontFamily: FONT.heading,
      }).setOrigin(0.5);

      // Score / best word
      this.add.text(lx, cardY + 42, `${player.score} pts`, {
        color: HEX.goldBright, fontSize: "18px", fontStyle: "bold", fontFamily: FONT.mono,
      }).setOrigin(0.5);

      if (player.best) {
        this.add.text(lx, cardY + 66, `${player.best.word} (${player.best.score})`, {
          color: HEX.gold, fontSize: "12px", fontFamily: FONT.body,
        }).setOrigin(0.5);
      } else {
        this.add.text(lx, cardY + 66, "—", {
          color: HEX.textMuted, fontSize: "16px",
        }).setOrigin(0.5);
      }

      // Held item
      if (player.heldItem) {
        this.add.text(lx, cardY + 88, `🔥 ${player.heldItem.replace(/_/g, " ")}`, {
          color: HEX.goldBright, fontSize: "10px", fontFamily: FONT.body,
        }).setOrigin(0.5);
      }
    });

    // ─── RIGHT PANEL: Controls + status ───
    const rx = RIGHT_PANEL_X + PANEL_W / 2;

    // Tracing status
    if (me) {
      this.add.text(rx, 35, "STATUS", {
        color: HEX.textMuted, fontSize: "10px", fontFamily: FONT.heading, letterSpacing: 2,
      }).setOrigin(0.5);

      const traceLabel = me.tracing
        ? (me.candidate || "TRACING...")
        : "IDLE";
      const traceColor = me.tracing ? HEX.blue : HEX.textMuted;
      this.add.text(rx, 60, traceLabel, {
        color: traceColor, fontSize: "16px", fontStyle: "bold", fontFamily: FONT.mono,
        wordWrap: { width: PANEL_W - 30 },
      }).setOrigin(0.5);

      // Current word length
      if (me.tracing && me.path.length > 0) {
        this.add.text(rx, 90, `${me.path.length} letters`, {
          color: HEX.textMuted, fontSize: "11px", fontFamily: FONT.body,
        }).setOrigin(0.5);
      }
    }

    // Controls reference
    const controlsY = 160;
    this.add.text(rx, controlsY, "CONTROLS", {
      color: HEX.gold, fontSize: "11px", fontStyle: "bold", fontFamily: FONT.heading, letterSpacing: 2,
    }).setOrigin(0.5);

    const controls = [
      ["WASD / ↑↓←→", "Move"],
      ["SPACE", "Start tracing"],
      ["ESC", "Cancel trace"],
      ["E / SHIFT", "Use item"],
    ];
    controls.forEach(([key, desc], i) => {
      const cy = controlsY + 25 + i * 22;
      this.add.text(RIGHT_PANEL_X + 16, cy, key!, {
        color: HEX.goldBright, fontSize: "10px", fontStyle: "bold", fontFamily: FONT.mono,
      });
      this.add.text(RIGHT_PANEL_X + PANEL_W - 16, cy, desc!, {
        color: HEX.textMuted, fontSize: "10px", fontFamily: FONT.body,
      }).setOrigin(1, 0);
    });

    // ─── Board overlays ───

    // Candidate word at bottom of board
    if (me) {
      const label = me.tracing ? (me.candidate || "MOVE TO SPELL") : "SPACE TO TRACE";
      this.add.text(BOARD_X + BOARD_SIZE / 2, BOARD_Y + BOARD_SIZE - 6, label, {
        color: me.tracing ? HEX.blue : HEX.textMuted,
        fontSize: "13px", fontStyle: "bold", fontFamily: FONT.heading,
        backgroundColor: me.tracing ? "#1a2035cc" : "#0a0e17aa",
        padding: { x: 12, y: 3 },
      }).setOrigin(0.5, 1);
    }

    // Countdown overlay
    if (snapshot.phase === "COUNTDOWN") {
      const og = this.add.graphics();
      og.fillStyle(COL.bg, 0.7);
      og.fillRect(BOARD_X, BOARD_Y, BOARD_SIZE, BOARD_SIZE);

      this.add.text(BOARD_X + BOARD_SIZE / 2, BOARD_Y + BOARD_SIZE / 2 - 30, "GET READY", {
        color: HEX.textMuted, fontSize: "18px", fontFamily: FONT.heading,
      }).setOrigin(0.5);
      this.add.text(BOARD_X + BOARD_SIZE / 2, BOARD_Y + BOARD_SIZE / 2 + 20, seconds > 0 ? `${seconds}` : "FIGHT!", {
        color: HEX.gold, fontSize: "64px", fontStyle: "bold", fontFamily: FONT.title,
      }).setOrigin(0.5);
    }

    // Tiebreaker overlay
    if (snapshot.phase === "TIEBREAKER" && this.connection.tieBeat) {
      this.add.text(BOARD_X + BOARD_SIZE / 2, BOARD_Y + BOARD_SIZE / 2 - 50, "⚡ TIEBREAKER ⚡", {
        color: HEX.gold, fontSize: "20px", fontStyle: "bold", fontFamily: FONT.title,
      }).setOrigin(0.5);
      this.add.text(BOARD_X + BOARD_SIZE / 2, BOARD_Y + BOARD_SIZE / 2, this.connection.tieBeat.action, {
        color: HEX.white, fontSize: "36px", fontStyle: "bold", fontFamily: FONT.title,
      }).setOrigin(0.5);
      this.add.text(BOARD_X + BOARD_SIZE / 2, BOARD_Y + BOARD_SIZE / 2 + 40, "WASD / ARROWS · SPACE = STOP", {
        color: HEX.textMuted, fontSize: "11px", fontFamily: FONT.mono,
      }).setOrigin(0.5);
    }

    // Results overlay
    const result = this.connection.result;
    if (result) {
      const og = this.add.graphics();
      og.fillStyle(COL.bg, 0.88);
      og.fillRect(0, 0, W, H);

      // Results panel
      og.fillStyle(COL.panelDark, 0.95);
      og.fillRoundedRect(MID_X - 300, 80, 600, H - 160, 16);
      og.lineStyle(2, COL.gold, 0.5);
      og.strokeRoundedRect(MID_X - 300, 80, 600, H - 160, 16);

      const winnerName = result.winnerId ? result.players[result.winnerId]?.name : null;
      this.add.text(MID_X, 130, result.abandoned ? "MATCH ABANDONED" : "🏆 VICTORY 🏆", {
        color: HEX.gold, fontSize: "32px", fontStyle: "bold", fontFamily: FONT.title,
      }).setOrigin(0.5);

      if (!result.abandoned && winnerName) {
        this.add.text(MID_X, 175, winnerName, {
          color: HEX.goldBright, fontSize: "24px", fontStyle: "bold", fontFamily: FONT.heading,
        }).setOrigin(0.5);
      }

      this.add.text(MID_X, 220, `Target: ${result.targetWord}`, {
        color: HEX.textMuted, fontSize: "14px", fontFamily: FONT.body,
      }).setOrigin(0.5);

      // Player results
      let yPos = 270;
      for (const [id, data] of Object.entries(result.players)) {
        const isWinner = id === result.winnerId;
        const pG = this.add.graphics();
        pG.fillStyle(isWinner ? COL.gold : COL.stone, isWinner ? 0.15 : 0.5);
        pG.fillRoundedRect(MID_X - 200, yPos - 5, 400, 60, 8);
        if (isWinner) {
          pG.lineStyle(1, COL.gold, 0.5);
          pG.strokeRoundedRect(MID_X - 200, yPos - 5, 400, 60, 8);
        }

        this.add.text(MID_X - 180, yPos + 10, data.name, {
          color: isWinner ? HEX.gold : HEX.white, fontSize: "16px", fontStyle: "bold", fontFamily: FONT.heading,
        }).setOrigin(0, 0.5);

        const bestLabel = data.best ? `"${data.best.word}" (${data.best.word.length} letters)` : "No word found";
        this.add.text(MID_X - 180, yPos + 35, bestLabel, {
          color: isWinner ? HEX.gold : HEX.textMuted, fontSize: "12px", fontFamily: FONT.body,
        }).setOrigin(0, 0.5);

        this.add.text(MID_X + 180, yPos + 22,
          `${data.score} pts`, {
          color: isWinner ? HEX.goldBright : HEX.textMuted, fontSize: "14px", fontFamily: FONT.mono,
        }).setOrigin(1, 0.5);

        yPos += 75;
      }

      this.add.text(MID_X, H - 120, "PRESS ENTER TO PLAY AGAIN", {
        color: HEX.gold, fontSize: "14px", fontStyle: "bold", fontFamily: FONT.heading,
      }).setOrigin(0.5);
    }

    // Reparent everything created above into the HUD container so it clears cleanly each frame.
    L.add(this.children.list.slice(startLen));
  }
}
