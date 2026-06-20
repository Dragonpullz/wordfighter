export const GNOME_FRAME_SIZE = 256;
export const GNOME_FRAME_COUNT = 32;
export const BLUE_GNOME_IDLE_KEY = "gnome-idle-down-blue";
export const BLUE_GNOME_IDLE_ANIM = "gnome-idle-down-blue";

export const GNOME_SHEETS = [
  { key: "gnome-idle-down", path: "/assets/gnome/idle-down.png", anim: "gnome-idle-down", facing: "down", moving: false },
  { key: "gnome-idle-down-blue", path: "/assets/gnome/idle-down-blue.png", anim: "gnome-idle-down-blue", facing: "down", moving: false },
  { key: "gnome-walk-up", path: "/assets/gnome/walk-up.png", anim: "gnome-walk-up", facing: "up", moving: true },
  { key: "gnome-walk-right", path: "/assets/gnome/walk-right.png", anim: "gnome-walk-right", facing: "right", moving: true },
  { key: "gnome-walk-down", path: "/assets/gnome/walk-down.png", anim: "gnome-walk-down", facing: "down", moving: true },
  { key: "gnome-walk-northeast", path: "/assets/gnome/walk-northeast.png", anim: "gnome-walk-northeast", facing: "up", moving: true },
  { key: "gnome-walk-southeast", path: "/assets/gnome/walk-southeast.png", anim: "gnome-walk-southeast", facing: "down", moving: true },
  // Red gnome (player 1) — real (non-mirrored) west-facing walk set (AutoSprites custom)
  { key: "gnome-walk-left", path: "/assets/gnome/walk-left.png", anim: "gnome-walk-left", facing: "left", moving: true },
  { key: "gnome-walk-northwest", path: "/assets/gnome/walk-northwest.png", anim: "gnome-walk-northwest", facing: "up", moving: true },
  { key: "gnome-walk-southwest", path: "/assets/gnome/walk-southwest.png", anim: "gnome-walk-southwest", facing: "down", moving: true },
  // Blue gnome (player 0) — weaponless 8-direction walk set (AutoSprites)
  { key: "gnome-walk-up-blue", path: "/assets/gnome/walk-up-blue.png", anim: "gnome-walk-up-blue", facing: "up", moving: true },
  { key: "gnome-walk-right-blue", path: "/assets/gnome/walk-right-blue.png", anim: "gnome-walk-right-blue", facing: "right", moving: true },
  { key: "gnome-walk-down-blue", path: "/assets/gnome/walk-down-blue.png", anim: "gnome-walk-down-blue", facing: "down", moving: true },
  { key: "gnome-walk-northeast-blue", path: "/assets/gnome/walk-northeast-blue.png", anim: "gnome-walk-northeast-blue", facing: "up", moving: true },
  { key: "gnome-walk-southeast-blue", path: "/assets/gnome/walk-southeast-blue.png", anim: "gnome-walk-southeast-blue", facing: "down", moving: true },
  // Blue gnome — real (non-mirrored) west-facing walk set
  { key: "gnome-walk-left-blue", path: "/assets/gnome/walk-left-blue.png", anim: "gnome-walk-left-blue", facing: "left", moving: true },
  { key: "gnome-walk-northwest-blue", path: "/assets/gnome/walk-northwest-blue.png", anim: "gnome-walk-northwest-blue", facing: "up", moving: true },
  { key: "gnome-walk-southwest-blue", path: "/assets/gnome/walk-southwest-blue.png", anim: "gnome-walk-southwest-blue", facing: "down", moving: true },
] as const;