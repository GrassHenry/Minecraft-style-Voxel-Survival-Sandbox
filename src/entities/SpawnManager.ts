import * as THREE from 'three';
import { ChunkManager } from '../world/ChunkManager';
import { Entity } from './Entity';
import { PassiveMob } from './PassiveMob';
import { HostileMob } from './HostileMob';
import { isSolid } from '../world/BlockRegistry';
import { BlockType } from '../world/BlockRegistry';

export interface SpawnRule {
  /** Type identifier for the entity */
  entityType: string;
  /** Factory: create an entity at given position */
  factory: (chunkManager: ChunkManager, pos: THREE.Vector3) => Entity;
  /** Spawn weight (higher = more common) */
  weight: number;
  /** Minimum distance from player to spawn */
  minDistance: number;
  /** Maximum distance from player to spawn */
  maxDistance: number;
  /** Minimum Y level */
  minY: number;
  /** Maximum Y level */
  maxY: number;
  /** Spawn mode: 'land' (solid ground), 'water' (submerged), 'any' */
  spawnMode: 'land' | 'water' | 'any';
  /** Light level requirement (0-1, 0=dark). -1 means no requirement */
  minLightLevel: number;
  /** Maximum group size */
  maxGroupSize: number;
  /** If true, entity is hostile and should follow hostile spawn rules */
  isHostile?: boolean;
}

export class SpawnManager {
  private chunkManager: ChunkManager;
  private rules: SpawnRule[] = [];
  private spawnTimer: number = 0;
  private spawnInterval: number = 8;
  public maxEntities: number = 32;

  constructor(chunkManager: ChunkManager) {
    this.chunkManager = chunkManager;
  }

  addRule(rule: SpawnRule): void {
    this.rules.push(rule);
  }

  /** Set up default spawn rules for existing mob types */
  setupDefaultRules(): void {
    // Passive mob
    this.addRule({
      entityType: 'passive',
      factory: (cm, pos) => new PassiveMob(cm, pos),
      weight: 3,
      minDistance: 15,
      maxDistance: 35,
      minY: 10,
      maxY: 128,
      spawnMode: 'land',
      minLightLevel: 0.3,
      maxGroupSize: 3,
    });

    // Hostile mob
    this.addRule({
      entityType: 'hostile',
      factory: (cm, pos) => new HostileMob(cm, pos),
      weight: 3,
      minDistance: 12,
      maxDistance: 30,
      minY: 5,
      maxY: 128,
      spawnMode: 'land',
      minLightLevel: -1, // no requirement for now
      maxGroupSize: 2,
    });
  }

  /** Pick a random spawn rule weighted by rule.weight */
  private pickRule(): SpawnRule | null {
    if (this.rules.length === 0) return null;
    const totalWeight = this.rules.reduce((s, r) => s + r.weight, 0);
    let r = Math.random() * totalWeight;
    for (const rule of this.rules) {
      r -= rule.weight;
      if (r <= 0) return rule;
    }
    return this.rules[0];
  }

  /** Find a valid spawn position near the player */
  private findSpawnPosition(playerPos: THREE.Vector3, rule: SpawnRule): THREE.Vector3 | null {
    const maxAttempts = 20;
    for (let i = 0; i < maxAttempts; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = rule.minDistance + Math.random() * (rule.maxDistance - rule.minDistance);
      const x = playerPos.x + Math.cos(angle) * dist;
      const z = playerPos.z + Math.sin(angle) * dist;

      // Find ground Y
      const groundY = this.chunkManager.getSurfaceHeight(Math.floor(x), Math.floor(z));

      if (rule.spawnMode === 'water') {
        // Aquatic spawn: find water body
        if (groundY < rule.minY || groundY > rule.maxY) continue;
        const bodyBlock = this.chunkManager.getBlock(Math.floor(x), Math.floor(groundY), Math.floor(z));
        if (bodyBlock !== BlockType.WATER) continue;
        const aboveBlock = this.chunkManager.getBlock(Math.floor(x), Math.floor(groundY + 1), Math.floor(z));
        if (aboveBlock !== BlockType.WATER) continue; // need water column
        return new THREE.Vector3(x, groundY + 0.5, z);
      }

      // Land spawn
      if (groundY < rule.minY || groundY > rule.maxY) continue;

      // Check the spawn position is valid
      const feetBlock = this.chunkManager.getBlock(Math.floor(x), Math.floor(groundY), Math.floor(z));
      const headBlock = this.chunkManager.getBlock(Math.floor(x), Math.floor(groundY + 1), Math.floor(z));
      const groundBlock = this.chunkManager.getBlock(Math.floor(x), Math.floor(groundY - 1), Math.floor(z));

      // Ground must be solid, spawn positions must be air
      if (!isSolid(groundBlock)) continue;
      if (isSolid(feetBlock) || isSolid(headBlock)) continue;

      // No spawning in water or lava
      if (feetBlock === BlockType.WATER || feetBlock === BlockType.LAVA) continue;
      if (headBlock === BlockType.WATER || headBlock === BlockType.LAVA) continue;

      // No spawning inside the player
      const dx = x - playerPos.x;
      const dz = z - playerPos.z;
      if (Math.sqrt(dx * dx + dz * dz) < 3) continue;

      return new THREE.Vector3(x, groundY + 0.1, z);
    }
    return null;
  }

  /** Main spawn tick — call from Game.update() */
  tick(dt: number, playerPos: THREE.Vector3, entities: Entity[], onSpawn: (e: Entity) => void): void {
    this.spawnTimer += dt;

    // Despawn far entities
    for (const entity of entities) {
      if (entity.state.dead) continue;
      if (entity.distanceTo(playerPos) > 50) {
        // Mark as dead for cleanup
        entity.state.dead = true;
        entity.mesh.visible = false;
      }
    }

    // Count active (non-dead) entities
    const aliveCount = entities.filter(e => !e.state.dead).length;
    if (aliveCount >= this.maxEntities) return;

    // Spawn timer
    if (this.spawnTimer < this.spawnInterval) return;
    this.spawnTimer = 0;

    const rule = this.pickRule();
    if (!rule) return;

    // Nighttime gate: hostile mobs mainly spawn at night (timeOfDay < 0.25 or > 0.75)
    // This is approximate — caller should pass timeOfDay (for now, always allow)
    // Hostile spawn validation deferred to Game.updateEntities caller

    // Try to spawn a small group
    const groupSize = 1 + Math.floor(Math.random() * rule.maxGroupSize);
    for (let g = 0; g < groupSize; g++) {
      if (aliveCount + g >= this.maxEntities) break;
      const pos = this.findSpawnPosition(playerPos, rule);
      if (pos) {
        const entity = rule.factory(this.chunkManager, pos);
        onSpawn(entity);
      }
    }
  }
}
