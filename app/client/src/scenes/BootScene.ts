import Phaser from "phaser";
import { Connection } from "../net/connection.js";
import { GNOME_FRAME_COUNT, GNOME_FRAME_SIZE, GNOME_SHEETS } from "../assets.js";
import { preloadItemAssets } from "../items.js";
import { MID_X, MID_Y, COL, HEX, FONT } from "../theme.js";

/**
 * Loads assets + authenticates as a random guest, then transitions to Home.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super("boot");
  }

  preload(): void {
    this.load.image("logo", "/logo.png");
    // Dungeon environment art (AutoSprites)
    this.load.image("dungeon-frame", "/assets/dungeon/frame.png");
    this.load.image("dungeon-door", "/assets/dungeon/door.png");
    this.load.image("dungeon-plant", "/assets/dungeon/plant.png");
    this.load.image("dungeon-bones", "/assets/dungeon/bones.png");
    for (const sheet of GNOME_SHEETS) {
      this.load.spritesheet(sheet.key, sheet.path, {
        frameWidth: GNOME_FRAME_SIZE,
        frameHeight: GNOME_FRAME_SIZE,
        endFrame: GNOME_FRAME_COUNT - 1,
      });
    }
    // Item sprites (AutoSprites)
    preloadItemAssets(this);

    // Progress bar
    const barW = 320;
    const barH = 8;
    const barX = MID_X - barW / 2;
    const barY = MID_Y + 120;
    const bg = this.add.graphics();
    bg.fillStyle(COL.panelDark, 1);
    bg.fillRoundedRect(barX, barY, barW, barH, 4);
    const fill = this.add.graphics();
    this.load.on("progress", (v: number) => {
      fill.clear();
      fill.fillStyle(COL.gold, 1);
      fill.fillRoundedRect(barX, barY, barW * v, barH, 4);
    });
  }

  create(): void {
    this.cameras.main.setBackgroundColor(COL.bg);
    this.createGeneratedGnomeSheets();

    // Logo
    const logo = this.add.image(MID_X, MID_Y - 40, "logo").setOrigin(0.5);
    logo.setDisplaySize(320, 320);

    // Loading text
    const label = this.add.text(MID_X, MID_Y + 160, "ENTERING THE ARENA...", {
      color: HEX.textMuted, fontSize: "16px", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    const connection = new Connection();
    this.registry.set("connection", connection);

    connection
      .loginGuest()
      .then(() => {
        label.setText(connection.session?.player.displayName ?? "");
        label.setColor(HEX.gold);
        this.time.delayedCall(600, () => this.scene.start("home"));
      })
      .catch(() => {
        label.setText("CONNECTION FAILED — REFRESH TO RETRY");
        label.setColor(HEX.textWarn);
      });
  }

  private createGeneratedGnomeSheets(): void {
    for (const sheet of GNOME_SHEETS) {
      if (this.textures.exists(sheet.key)) continue;

      const texture = this.textures.createCanvas(
        sheet.key,
        GNOME_FRAME_SIZE * GNOME_FRAME_COUNT,
        GNOME_FRAME_SIZE,
      );
      if (!texture) continue;

      const ctx = texture.getContext();
      for (let frame = 0; frame < GNOME_FRAME_COUNT; frame++) {
        const x = frame * GNOME_FRAME_SIZE;
        this.drawGnomeFrame(ctx, x, frame, sheet.facing, sheet.moving);
        texture.add(String(frame), 0, x, 0, GNOME_FRAME_SIZE, GNOME_FRAME_SIZE);
      }
      texture.refresh();
    }
  }

  private drawGnomeFrame(
    ctx: CanvasRenderingContext2D,
    x: number,
    frame: number,
    facing: "up" | "right" | "down" | "left",
    moving: boolean,
  ): void {
    const phase = (frame / GNOME_FRAME_COUNT) * Math.PI * 2;
    const bob = moving ? Math.sin(phase) * 6 : Math.sin(phase) * 2;
    const step = moving ? Math.sin(phase) * 12 : 0;
    const cx = x + GNOME_FRAME_SIZE / 2;
    const cy = 132 + bob;
    const hatColor = facing === "up" ? "#3b9eff" : facing === "right" || facing === "left" ? "#ffb829" : "#e83b3b";

    ctx.save();
    ctx.clearRect(x, 0, GNOME_FRAME_SIZE, GNOME_FRAME_SIZE);
    ctx.translate(cx, cy);

    // Soft painted shadow.
    ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
    ctx.beginPath();
    ctx.ellipse(0, 70, 44, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    // Legs first so the body sits on top.
    ctx.strokeStyle = "#6d4331";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-16, 42);
    ctx.lineTo(-20 + step * 0.25, 63);
    ctx.moveTo(16, 42);
    ctx.lineTo(20 - step * 0.25, 63);
    ctx.stroke();

    // Coat/body.
    const body = ctx.createLinearGradient(0, -18, 0, 58);
    body.addColorStop(0, "#f3a72f");
    body.addColorStop(1, "#9c342b");
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-34, -6, 68, 68, 20);
    ctx.fill();

    // Arms swing in opposite phase.
    ctx.strokeStyle = "#d28a50";
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(-31, 8);
    ctx.lineTo(-48, 28 - step * 0.28);
    ctx.moveTo(31, 8);
    ctx.lineTo(48, 28 + step * 0.28);
    ctx.stroke();

    // Face/beard; up-facing shows mostly hat and beard edge.
    ctx.fillStyle = facing === "up" ? "#ded2bf" : "#f3c087";
    ctx.beginPath();
    ctx.ellipse(0, -20, 31, 28, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#e9e2d2";
    ctx.beginPath();
    ctx.moveTo(-29, -6);
    ctx.quadraticCurveTo(0, 40, 29, -6);
    ctx.quadraticCurveTo(4, 22, -29, -6);
    ctx.fill();

    if (facing !== "up") {
      ctx.fillStyle = "#231916";
      ctx.beginPath();
      ctx.arc(facing === "right" ? 9 : -10, -24, 3, 0, Math.PI * 2);
      ctx.arc(facing === "right" ? 24 : 10, -24, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tall soft-shaded gnome hat.
    const hat = ctx.createLinearGradient(-34, -78, 34, 0);
    hat.addColorStop(0, "#ffffff");
    hat.addColorStop(0.08, hatColor);
    hat.addColorStop(1, "#8f1f1f");
    ctx.fillStyle = hat;
    ctx.beginPath();
    ctx.moveTo(-38, -31);
    ctx.quadraticCurveTo(-6 + Math.sin(phase) * 4, -94, 24, -48);
    ctx.quadraticCurveTo(44, -12, 34, -1);
    ctx.quadraticCurveTo(0, 9, -38, -1);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-23, -37);
    ctx.quadraticCurveTo(-3, -70, 13, -53);
    ctx.stroke();

    ctx.restore();
  }
}
