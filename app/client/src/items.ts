import type { ItemType } from "@word-fighter/shared";

/** Texture keys for the three item types (loaded from PNG sprite assets). */
export const ITEM_TEXTURE_KEYS: Record<ItemType, string> = {
  PICKAXE: "item-pickaxe",
  STUN_BOMB: "item-stun-bomb",
  SPEED_BOOTS: "item-speed-boots",
};

/** Asset paths served from public/assets/items/. */
const ITEM_ASSET_PATHS: Record<ItemType, string> = {
  PICKAXE: "/assets/items/pickaxe.png",
  STUN_BOMB: "/assets/items/stun-bomb.png",
  SPEED_BOOTS: "/assets/items/speed-boots.png",
};

/**
 * Load item sprite images during preload().
 * Call from BootScene.preload().
 */
export function preloadItemAssets(scene: Phaser.Scene): void {
  for (const [type, key] of Object.entries(ITEM_TEXTURE_KEYS)) {
    const path = ITEM_ASSET_PATHS[type as ItemType];
    scene.load.image(key, path);
  }
}
