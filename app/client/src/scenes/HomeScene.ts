import Phaser from "phaser";
import type { Connection } from "../net/connection.js";
import { W, H, MID_X, MID_Y, COL, HEX, FONT } from "../theme.js";

/**
 * Home screen: logo, fighter identity, three action buttons, code entry.
 * Dungeon fighter aesthetic — dark panels, gold accents, vibrant buttons.
 */
export class HomeScene extends Phaser.Scene {
  private connection!: Connection;
  private codeChars: string[] = [];
  private codeDisplay!: Phaser.GameObjects.Text;
  private errorText!: Phaser.GameObjects.Text;
  private busy = false;

  constructor() {
    super("home");
  }

  create(): void {
    this.connection = this.registry.get("connection") as Connection;
    this.codeChars = [];
    this.busy = false;
    this.cameras.main.setBackgroundColor(COL.bg);

    const g = this.add.graphics();

    // Atmospheric background — dark gradient panels
    g.fillStyle(COL.panelDark, 0.6);
    g.fillRoundedRect(MID_X - 260, 30, 520, H - 60, 16);
    g.lineStyle(2, COL.panelBorder, 0.4);
    g.strokeRoundedRect(MID_X - 260, 30, 520, H - 60, 16);

    // Decorative edge glow lines
    g.lineStyle(2, COL.gold, 0.15);
    g.lineBetween(MID_X - 200, 220, MID_X + 200, 220);
    g.lineBetween(MID_X - 140, 520, MID_X + 140, 520);

    // Logo
    const logo = this.add.image(MID_X, 120, "logo").setOrigin(0.5);
    logo.setDisplaySize(200, 200);

    // Fighter name badge
    const name = this.connection.session?.player.displayName ?? "Fighter";
    g.fillStyle(COL.blueDeep, 0.6);
    g.fillRoundedRect(MID_X - 120, 228, 240, 36, 18);
    g.lineStyle(1, COL.blue, 0.5);
    g.strokeRoundedRect(MID_X - 120, 228, 240, 36, 18);

    this.add.text(MID_X, 232, "⚔", { fontSize: "14px" }).setOrigin(0.5, 0);
    this.add.text(MID_X, 246, name, {
      color: HEX.blueLight, fontSize: "16px", fontStyle: "bold", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    // Action buttons
    this.makeButton(MID_X, 310, "⚔  CREATE LOBBY", COL.gold, "#0a0e17", () => this.doCreate());
    this.makeButton(MID_X, 370, "🗡  PLAY SOLO", COL.orange, "#0a0e17", () => this.doSolo());

    // Divider
    this.add.text(MID_X, 420, "— OR JOIN A FIGHT —", {
      color: HEX.textMuted, fontSize: "12px", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    // Code entry panel
    g.fillStyle(COL.stone, 0.8);
    g.fillRoundedRect(MID_X - 160, 445, 320, 70, 10);
    g.lineStyle(1, COL.panelBorder, 0.6);
    g.strokeRoundedRect(MID_X - 160, 445, 320, 70, 10);

    this.add.text(MID_X, 452, "ENTER LOBBY CODE", {
      color: HEX.textMuted, fontSize: "10px", fontFamily: FONT.heading, letterSpacing: 2,
    }).setOrigin(0.5, 0);

    this.codeDisplay = this.add.text(MID_X, 488, "_ _ _ _ _ _", {
      color: HEX.goldBright, fontSize: "28px", fontStyle: "bold", fontFamily: FONT.mono, letterSpacing: 6,
    }).setOrigin(0.5);

    // Join button
    this.makeButton(MID_X, 545, "JOIN FIGHT", COL.blue, "#eaf5ff", () => this.doJoin(), 180);

    // Error text
    this.errorText = this.add.text(MID_X, 590, "", {
      color: HEX.textWarn, fontSize: "13px", fontFamily: FONT.body, wordWrap: { width: 400 },
    }).setOrigin(0.5);

    // Controls hint
    this.add.text(MID_X, H - 40, "TYPE CODE  ·  BACKSPACE TO CLEAR  ·  ENTER TO JOIN", {
      color: HEX.textMuted, fontSize: "10px", fontFamily: FONT.mono,
    }).setOrigin(0.5).setAlpha(0.5);

    this.input.keyboard?.on("keydown", (e: KeyboardEvent) => this.onKey(e));
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === "Backspace") {
      this.codeChars.pop();
      this.updateCodeDisplay();
      return;
    }
    if (e.key === "Enter" && this.codeChars.length === 6) {
      this.doJoin();
      return;
    }
    const ch = e.key.toUpperCase();
    if (/^[A-Z0-9]$/.test(ch) && this.codeChars.length < 6) {
      this.codeChars.push(ch);
      this.updateCodeDisplay();
    }
  }

  private updateCodeDisplay(): void {
    const filled = this.codeChars.join(" ");
    const remaining = " _".repeat(6 - this.codeChars.length);
    this.codeDisplay.setText((filled + remaining).trim());
  }

  private makeButton(
    x: number, y: number, label: string,
    bgColor: number, textColor: string,
    onClick: () => void, width = 260,
  ): void {
    const g = this.add.graphics();
    const bx = x - width / 2;
    const by = y - 18;
    const bh = 38;
    g.fillStyle(bgColor, 1);
    g.fillRoundedRect(bx, by, width, bh, 8);

    const text = this.add.text(x, y, label, {
      color: textColor, fontSize: "15px", fontStyle: "bold", fontFamily: FONT.heading,
    }).setOrigin(0.5);

    const hitArea = this.add.zone(x, y, width, bh).setInteractive({ useHandCursor: true });
    hitArea.on("pointerover", () => { g.setAlpha(0.85); text.setAlpha(0.85); });
    hitArea.on("pointerout", () => { g.setAlpha(1); text.setAlpha(1); });
    hitArea.on("pointerdown", onClick);
  }

  private async doCreate(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.errorText.setText("");
    try {
      const lobby = await this.connection.createLobby();
      this.scene.start("lobby", { lobbyId: lobby.id });
    } catch (err) {
      this.errorText.setText(err instanceof Error ? err.message : "Failed to create lobby");
      this.busy = false;
    }
  }

  private async doSolo(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.errorText.setText("");
    try {
      const lobby = await this.connection.createSolo();
      if (lobby.matchId) {
        await this.connection.connectToMatch(lobby.matchId);
        this.scene.start("game");
      }
    } catch (err) {
      this.errorText.setText(err instanceof Error ? err.message : "Failed to start solo");
      this.busy = false;
    }
  }

  private async doJoin(): Promise<void> {
    if (this.busy || this.codeChars.length !== 6) return;
    this.busy = true;
    this.errorText.setText("");
    try {
      const code = this.codeChars.join("");
      const lobby = await this.connection.joinLobby(code);
      this.scene.start("lobby", { lobbyId: lobby.id });
    } catch (err) {
      this.errorText.setText(err instanceof Error ? err.message : "Failed to join lobby");
      this.busy = false;
    }
  }
}
