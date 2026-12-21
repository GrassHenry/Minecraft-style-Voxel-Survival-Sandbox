import { Game } from '../game/Game';
import { BlockType } from '../world/BlockRegistry';
import * as THREE from 'three';
import { ZombieEntity, SkeletonEntity } from '../entities/Hostiles';

export interface DebugAPI {
  playerPosition: [number, number, number];
  playerVelocity: [number, number, number];
  playerHealth: number;
  lastDamageTaken: number;
  lastDamageSource: string;
  /** Full damage history for diagnostics (newest first, max 20 events). */
  damageHistory: () => readonly any[];
  grounded: boolean;
  isGliding: boolean;
  gliderEquipped: boolean;
  cameraMode: number;
  currentChunk: string;
  loadedChunkCount: number;
  selectedBlock: number;
  selectedHotbarSlot: number;
  inventoryContents: { id: number; count: number }[];
  getBlock: (x: number, y: number, z: number) => number;
  teleportPlayer: (x: number, y: number, z: number) => void;
  setPlayerLook: (yaw: number, pitch: number) => void;
  breakBlock: (x: number, y: number, z: number) => void;
  placeBlock: (x: number, y: number, z: number, blockId: number) => void;
  pause: () => void;
  resume: () => void;
  scene: any;
  renderer: any;
  camera: any;
  addItemToInventory: (itemId: number, count: number) => void;
  saveGame: () => void;
  loadGame: () => void;
  setBlock: (x: number, y: number, z: number, blockId: number) => void;
  spawnEntity: (type: string, x: number, y: number, z: number) => void;
  findNearestLava: (radius: number) => { x: number; y: number; z: number } | null;
}

export function createDebugAPI(game: Game): DebugAPI {
  const api: DebugAPI = {
    get playerPosition(): [number, number, number] {
      const p = game.player.state.position;
      return [p.x, p.y, p.z];
    },
    get playerVelocity(): [number, number, number] {
      const v = game.player.state.velocity;
      return [v.x, v.y, v.z];
    },
    get grounded(): boolean {
      return game.player.state.grounded;
    },
    get playerHealth(): number {
      return game.player.state.health;
    },
    get lastDamageTaken(): number {
      return game.collision.lastDamageTaken;
    },
    get lastDamageSource(): string {
      return game.collision.lastDamageSource;
    },
    damageHistory: () => game.collision.damageSystem.getDamageHistory(),
    get isGliding(): boolean {
      return game.player.state.isGliding;
    },
    get gliderEquipped(): boolean {
      return game.player.state.gliderEquipped;
    },
    get cameraMode(): number {
      return game.player.cameraMode;
    },
    get currentChunk(): string {
      const p = game.player.state.position;
      return game.chunkManager.getCurrentChunkKey(p.x, p.z);
    },
    get loadedChunkCount(): number {
      return game.chunkManager.getLoadedChunkCount();
    },
    get selectedBlock(): number {
      const sel = game.inventory.getSelected();
      return sel.isEmpty() ? 0 : sel.itemId;
    },
    get selectedHotbarSlot(): number {
      return game.inventory.selectedSlot;
    },
    get inventoryContents(): { id: number; count: number }[] {
      return game.inventory.serialize();
    },
    getBlock(x: number, y: number, z: number): number {
      return game.chunkManager.getBlock(x, y, z);
    },
    teleportPlayer(x: number, y: number, z: number): void {
      game.player.state.position.set(x, y, z);
      game.player.state.velocity.set(0, 0, 0);
    },
    setPlayerLook(yaw: number, pitch: number): void {
      game.player.state.yaw = yaw;
      game.player.state.pitch = pitch;
    },
    breakBlock(x: number, y: number, z: number): void {
      game.chunkManager.setBlock(x, y, z, BlockType.AIR);
    },
    placeBlock(x: number, y: number, z: number, blockId: number): void {
      game.chunkManager.setBlock(x, y, z, blockId);
    },
    pause(): void {
      game.pause();
    },
    resume(): void {
      game.resume();
    },
    get scene() { return game.scene; },
    get renderer() { return game.renderer; },
    get camera() { return game.camera; },

    addItemToInventory(itemId: number, count: number): void {
      game.inventory.addItem(itemId, count);
    },

    saveGame(): void {
      (game as any).saveGame();
    },

    loadGame(): void {
      (game as any).loadGame();
    },

    setBlock(x: number, y: number, z: number, blockId: number): void {
      game.chunkManager.setBlock(x, y, z, blockId);
    },

    spawnEntity(type: string, x: number, y: number, z: number): void {
      const pos = new THREE.Vector3(x, y, z);
      try {
        if (type === 'zombie') {
          const e = new ZombieEntity(game.chunkManager, pos);
          if (!e.mesh.parent) game.scene.add(e.mesh);
          (game as any).entities.push(e);
        } else if (type === 'skeleton') {
          const e = new SkeletonEntity(game.chunkManager, pos);
          if (!e.mesh.parent) game.scene.add(e.mesh);
          (game as any).entities.push(e);
        }
      } catch (err) {
        console.warn('Failed to spawn entity via debug API:', err);
      }
    },
    findNearestLava(radius: number): { x: number; y: number; z: number } | null {
      const px = Math.floor(game.player.state.position.x);
      const py = Math.floor(game.player.state.position.y);
      const pz = Math.floor(game.player.state.position.z);
      let closest: { x: number; y: number; z: number; dist: number } | null = null;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dz = -radius; dz <= radius; dz++) {
            const bx = px + dx, by = py + dy, bz = pz + dz;
            const block = game.chunkManager.getBlock(bx, by, bz);
            if (block === BlockType.LAVA) {
              const dist = dx * dx + dy * dy + dz * dz;
              if (closest === null || dist < closest.dist) {
                closest = { x: bx, y: by, z: bz, dist };
              }
            }
          }
        }
      }
      return closest ? { x: closest.x, y: closest.y, z: closest.z } : null;
    },
  };

  (window as any).__GAME_DEBUG__ = api;
  return api;
}
