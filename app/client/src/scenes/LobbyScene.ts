import Phaser from "phaser";
import type { Connection, Lobby } from "../net/connection.js";
import { BLUE_GNOME_IDLE_ANIM, BLUE_GNOME_IDLE_KEY, GNOME_FRAME_COUNT, GNOME_SHEETS } from "../assets.js";
import { W, H, MID_X, MID_Y, COL, HEX, FONT } from "../theme.js";

const POLL_MS = 800;
const GNOME_IDLE_LOOP_FRAMES = 30;

/**
 * Waiting room: VS screen with lobby code, player cards, ready toggle.
 * Dungeon arena aesthetic.
 */
export class LobbyScene extends Phaser.Scene {
  private connection!: Connection;
  private lobbyId!: string;
  private lobby: Lobby | null = null;
  private pollTimer: Phaser.Time.TimerEvent | null = null;

  private statusText!: Phaser.GameObjects.Text;
  private codeText!: Phaser.GameObjects.Text;
  private slot1Name!: Phaser.GameObjects.Text;
  private slot1Status!: Phaser.GameObjects.Text;
  private slot2Name!: Phaser.GameObjects.Text;
  private slot2Status!: Phaser.GameObjects.Text;
  private readyBtnBg!: Phaser.GameObjects.Graphics;
  private readyBtnText!: Phaser.GameObjects.Text;
  private leaveBtn!: Phaser.GameObjects.Text;
  private errorText!: Phaser.GameObjects.Text;
  private vsText!: Phaser.GameObjects.Text;
  private gnome1: Phaser.GameObjects.Sprite | Phaser.GameObjects.Container | null = null;
  private gnome2: Phaser.GameObjects.Sprite | Phaser.GameObjects.Container | null = null;
  private busy = false;

  constructor() {
    super("lobby");
  }

  init(data: { lobbyId: string }): void {
    this.lobbyId = data.lobbyId;
    this.lobby = null;
    this.busy = false;
  }

  create(): void {
    this.connection = this.registry.get("connection") as Connection;
    this.cameras.main.setBackgroundColor(COL.bg);
    this.createGnomeAnimations();

    const g = this.add.graphics();

    // Main panel
    g.fillStyle(COL.panelDark, 0.6);
    g.fillRoundedRect(MID_X - 360, 30, 720, H - 60, 16);
    g.lineStyle(2, COL.panelBorder, 0.4);
    g.strokeRoundedRect(MID_X - 360, 30, 720, H - 60, 16);

    // Title
    this.add.text(MID_X, 65, "⚔  ARENA LOBBY  ⚔", {
      color: HEX.gold, fontSize: "28px", fontStyle: "bold", fontFamily: FONT.title,
    }).setOrigin(0.5);

    // Code label
    this.add.text(MID_X, 105, "SHARE THIS CODE TO INVITE", {
      color: HEX.textMuted, fontSize: "11px", fontFamily: FONT.heading, letterSpacing: 2,
    }).setOrigin(0.5);

    // Code display with border
    g.fillStyle(COL.stone, 0.9);
    g.fillRoundedRect(MID_X - 140, 120, 280, 60, 10);
    g.lineStyle(2, COL.gold, 0.6);
    g.strokeRoundedRect(MID_X - 140, 120, 280, 60, 10);

    this.codeText = this.add.text(MID_X, 150, "------", {
      color: HEX.goldBright, fontSize: "36px", fontStyle: "bold", fontFamily: FONT.mono, letterSpacing: 12,
    }).setOrigin(0.5);

    // Player cards — left side (blue)
    const cardY = 240;
    const cardW = 220;
    const cardH = 180;
    const leftX = MID_X - 180;
    const rightX = MID_X + 180;
    this.drawSessionRoom(g, leftX, rightX, cardY, cardW, cardH);

    // P1 card
    g.fillStyle(COL.blueDeep, 0.5);
    g.fillRoundedRect(leftX - cardW / 2, cardY - 20, cardW, cardH, 12);
    g.lineStyle(2, COL.blue, 0.4);
    g.strokeRoundedRect(leftX - cardW / 2, cardY - 20, cardW, cardH, 12);

    // P1 avatar circle
    g.fillStyle(COL.playerBlue, 0.3);
    g.fillCircle(leftX, cardY + 40, 36);
    g.lineStyle(2, COL.blue, 0.6);
    g.strokeCircle(leftX, cardY + 40, 36);
    this.gnome1 = this.addGnomeAvatar(leftX, cardY + 40, COL.playerBlue, false, BLUE_GNOME_IDLE_KEY, BLUE_GNOME_IDLE_ANIM);

    this.slot1Name = this.add.text(leftX, cardY + 90, "Waiting...", {
      color: HEX.blueLight, fontSize: "16px", fontStyle: "bold", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    this.slot1Status = this.add.text(leftX, cardY + 115, "", {
      color: HEX.textMuted, fontSize: "12px", fontFamily: FONT.body,
    }).setOrigin(0.5);

    // VS
    this.vsText = this.add.text(MID_X, cardY + 55, "VS", {
      color: HEX.gold, fontSize: "36px", fontStyle: "bold", fontFamily: FONT.title,
    }).setOrigin(0.5);

    // P2 card
    g.fillStyle(0x5a1a1a, 0.5);
    g.fillRoundedRect(rightX - cardW / 2, cardY - 20, cardW, cardH, 12);
    g.lineStyle(2, COL.red, 0.4);
    g.strokeRoundedRect(rightX - cardW / 2, cardY - 20, cardW, cardH, 12);

    // P2 avatar circle
    g.fillStyle(COL.playerRed, 0.3);
    g.fillCircle(rightX, cardY + 40, 36);
    g.lineStyle(2, COL.red, 0.6);
    g.strokeCircle(rightX, cardY + 40, 36);
    this.gnome2 = this.addGnomeAvatar(rightX, cardY + 40, COL.playerRed, true);

    this.slot2Name = this.add.text(rightX, cardY + 90, "Waiting...", {
      color: "#ff8888", fontSize: "16px", fontStyle: "bold", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    this.slot2Status = this.add.text(rightX, cardY + 115, "", {
      color: HEX.textMuted, fontSize: "12px", fontFamily: FONT.body,
    }).setOrigin(0.5);

    // Status
    this.statusText = this.add.text(MID_X, 480, "", {
      color: HEX.textMuted, fontSize: "14px", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    // Ready button
    const btnW = 220;
    const btnH = 44;
    this.readyBtnBg = this.add.graphics();
    this.readyBtnBg.fillStyle(COL.gold, 1);
    this.readyBtnBg.fillRoundedRect(MID_X - btnW / 2, 520, btnW, btnH, 8);

    this.readyBtnText = this.add.text(MID_X, 542, "⚔  READY UP", {
      color: "#0a0e17", fontSize: "16px", fontStyle: "bold", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    const readyZone = this.add.zone(MID_X, 542, btnW, btnH).setInteractive({ useHandCursor: true });
    readyZone.on("pointerover", () => { this.readyBtnBg.setAlpha(0.85); });
    readyZone.on("pointerout", () => { this.readyBtnBg.setAlpha(1); });
    readyZone.on("pointerdown", () => this.doReady());

    // Leave
    this.leaveBtn = this.add.text(MID_X, 600, "← LEAVE LOBBY", {
      color: HEX.textMuted, fontSize: "13px", fontFamily: FONT.heading,
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    this.leaveBtn.on("pointerover", () => this.leaveBtn.setColor(HEX.red));
    this.leaveBtn.on("pointerout", () => this.leaveBtn.setColor(HEX.textMuted));
    this.leaveBtn.on("pointerdown", () => this.doLeave());

    // Error
    this.errorText = this.add.text(MID_X, 640, "", {
      color: HEX.textWarn, fontSize: "12px", fontFamily: FONT.body, wordWrap: { width: 500 },
    }).setOrigin(0.5);

    this.pollTimer = this.time.addEvent({ delay: POLL_MS, callback: () => this.poll(), loop: true });
    this.poll();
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

  private drawSessionRoom(
    g: Phaser.GameObjects.Graphics,
    leftX: number,
    rightX: number,
    cardY: number,
    cardW: number,
    cardH: number,
  ): void {
    const roomX = leftX - cardW / 2 - 18;
    const roomY = cardY - 42;
    const roomW = rightX - leftX + cardW + 36;
    const roomH = cardH + 44;

    g.fillStyle(COL.stone, 0.6);
    g.fillRoundedRect(roomX, roomY, roomW, roomH, 14);
    g.lineStyle(2, COL.gold, 0.16);
    g.strokeRoundedRect(roomX, roomY, roomW, roomH, 14);

    g.lineStyle(1, COL.panelBorder, 0.22);
    for (let x = roomX + 24; x < roomX + roomW; x += 38) {
      g.lineBetween(x, roomY + 12, x - 20, roomY + roomH - 12);
    }
    for (let y = roomY + 26; y < roomY + roomH; y += 34) {
      g.lineBetween(roomX + 14, y, roomX + roomW - 14, y);
    }

    this.addTorch(roomX + 38, roomY + 42);
    this.addTorch(roomX + roomW - 38, roomY + 42);
  }

  private addTorch(x: number, y: number): void {
    const flame = this.add.circle(x, y, 8, COL.orange, 0.95);
    this.add.circle(x, y + 9, 4, COL.gold, 0.8);
    this.tweens.add({
      targets: flame,
      scaleX: 0.75,
      scaleY: 1.3,
      alpha: 0.65,
      duration: 420,
      yoyo: true,
      repeat: -1,
      ease: "Sine.inOut",
    });
  }

  private addGnomeAvatar(
    x: number,
    y: number,
    color: number,
    mirror: boolean,
    textureKey = "gnome-idle-down",
    animKey = "gnome-idle-down",
  ): Phaser.GameObjects.Sprite | Phaser.GameObjects.Container {
    if (this.textures.exists(textureKey) && this.anims.exists(animKey)) {
      const sprite = this.add.sprite(x, y + 4, textureKey, 0);
      sprite.setDisplaySize(118, 118);
      sprite.setFlipX(mirror);
      sprite.play(animKey);
      this.tweens.add({
        targets: sprite,
        y: y - 2,
        duration: 900,
        yoyo: true,
        repeat: -1,
        ease: "Sine.inOut",
      });
      return sprite;
    }

    const fallback = this.add.container(x, y);
    const shadow = this.add.ellipse(0, 26, 46, 12, 0x000000, 0.25);
    const hat = this.add.triangle(0, -24, -18, 8, 0, -34, 18, 8, color, 0.9);
    const face = this.add.circle(0, 0, 16, 0xf1c27d, 1);
    const body = this.add.circle(0, 20, 18, color, 0.95);
    fallback.add([shadow, body, face, hat]);
    this.tweens.add({ targets: fallback, y: y - 5, duration: 780, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    return fallback;
  }

  private async poll(): Promise<void> {
    try {
      this.lobby = await this.connection.fetchLobby(this.lobbyId);
      this.refresh();
      if (this.lobby.matchId && this.connection.status !== "connected" && this.connection.status !== "connecting") {
        await this.connection.connectToMatch(this.lobby.matchId);
        this.scene.start("game");
      }
    } catch {
      // Silently retry on next poll
    }
  }

  private refresh(): void {
    const lobby = this.lobby;
    if (!lobby) return;

    this.codeText.setText(lobby.code);

    const p1 = lobby.players[0];
    const p2 = lobby.players[1];
    this.slot1Name.setText(p1 ? p1.displayName : "Waiting...");
    this.slot1Status.setText(p1 ? (p1.ready ? "⚔ READY" : "NOT READY") : "");
    this.slot1Status.setColor(p1?.ready ? HEX.gold : HEX.textMuted);

    this.slot2Name.setText(p2 ? p2.displayName : "Waiting...");
    this.slot2Status.setText(p2 ? (p2.ready ? "⚔ READY" : "NOT READY") : "");
    this.slot2Status.setColor(p2?.ready ? HEX.gold : HEX.textMuted);

    const me = lobby.players.find((p) => p.id === this.connection.session?.player.id);
    const canReady = lobby.players.length >= 2;
    this.readyBtnText.setText(me?.ready ? "✕  CANCEL READY" : "⚔  READY UP");
    this.readyBtnBg.setAlpha(canReady ? 1 : 0.3);

    this.statusText.setText(
      lobby.players.length < 2 ? "⏳ Waiting for opponent..."
      : lobby.state === "STARTED" ? "🔥 Starting match..."
      : "Both fighters must ready up!",
    );
  }

  private async doReady(): Promise<void> {
    if (this.busy || !this.lobby || this.lobby.players.length < 2) return;
    this.busy = true;
    this.errorText.setText("");
    try {
      const me = this.lobby.players.find((p) => p.id === this.connection.session?.player.id);
      this.lobby = await this.connection.readyUp(this.lobbyId, !me?.ready);
      this.refresh();
      if (this.lobby.matchId) {
        await this.connection.connectToMatch(this.lobby.matchId);
        this.scene.start("game");
      }
    } catch (err) {
      this.errorText.setText(err instanceof Error ? err.message : "Ready failed");
    }
    this.busy = false;
  }

  private async doLeave(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.connection.leaveLobby(this.lobbyId);
    } catch { /* ignore */ }
    this.scene.start("home");
  }

  shutdown(): void {
    this.pollTimer?.destroy();
    this.pollTimer = null;
  }
}
