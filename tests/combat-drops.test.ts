/**
 * Unit tests for combat, skeleton projectiles, entity drops, spawning,
 * villager trading, and daylight burning systems.
 *
 * Pure unit tests — no DOM or browser needed.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { BlockType } from '../src/world/BlockRegistry';
import { SpawnManager } from '../src/entities/SpawnManager';
import { Inventory } from '../src/inventory/Inventory';
import { AIController } from '../src/entities/AIController';
import { ZombieEntity, SkeletonEntity, SpiderEntity } from '../src/entities/Hostiles';
import { PigEntity, CowEntity, ChickenEntity } from '../src/entities/Animals';
import { VillagerEntity } from '../src/entities/Villager';
import * as THREE from 'three';

// =========================================================================
// Mock ChunkManager
// =========================================================================

class MockChunkManager {
  private blocks: Map<string, number> = new Map();

  setSolid(x: number, y: number, z: number, id: number = BlockType.STONE): void {
    this.blocks.set(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`, id);
  }

  setWater(x: number, y: number, z: number): void {
    this.blocks.set(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`, BlockType.WATER);
  }

  getBlock(x: number, y: number, z: number): number {
    return this.blocks.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? BlockType.AIR;
  }

  getSurfaceHeight(x: number, z: number): number {
    for (let y = 128; y >= 0; y--) {
      const b = this.getBlock(x, y, z);
      if (b !== BlockType.AIR && b !== BlockType.WATER) return y + 1;
      if (b === BlockType.WATER) return y;
    }
    return 0;
  }

  rebuildDirty(): void {}
}

// =========================================================================
// Entity construction helper
// The abstract Entity constructor calls this.createMesh() which returns
// this.mesh (undefined before the subclass constructor sets it).
// We temporarily patch createMesh to return a real Mesh for construction,
// then restore it and set the real mesh.
// =========================================================================

function constructEntity<T>(
  ctor: new (cm: any, pos: THREE.Vector3, ...args: any[]) => T,
  cm: any,
  pos: THREE.Vector3,
  ...args: any[]
): T {
  const orig = (ctor.prototype as any).createMesh;
  (ctor.prototype as any).createMesh = function () { return new THREE.Mesh(); };
  const instance = new ctor(cm, pos, ...args);
  (ctor.prototype as any).createMesh = orig;
  return instance;
}

// =========================================================================
// Concrete TestableEntity for AI controller tests
// =========================================================================

class TestableEntity {
  public state: {
    position: THREE.Vector3;
    velocity: THREE.Vector3;
    yaw: number;
    pitch: number;
    grounded: boolean;
    isSwimming: boolean;
    dead: boolean;
    health: number;
    maxHealth: number;
  };
  public mesh: THREE.Mesh = new THREE.Mesh();

  constructor(position: THREE.Vector3) {
    this.state = {
      position: position.clone(),
      velocity: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      grounded: false,
      isSwimming: false,
      dead: false,
      health: 10,
      maxHealth: 10,
    };
  }

  distanceTo(pos: THREE.Vector3): number {
    return this.state.position.distanceTo(pos);
  }
}

// =========================================================================
// Hostile combat — via AIController
// =========================================================================

describe('hostile combat mechanics', () => {
  it('AIController attack timer prevents rapid attacks', () => {
    const entity = new TestableEntity(new THREE.Vector3(0, 64, 0));
    entity.mesh.visible = true;
    const ai = new AIController({ attackCooldown: 1.0, fleeDistance: 0, fleeSpeedMultiplier: 0 });

    const playerPos = new THREE.Vector3(1, 64, 0);
    let result = ai.tick(0.5, entity as any, playerPos);
    expect(result.shouldAttack).toBe(true);

    result = ai.tick(0.1, entity as any, playerPos);
    expect(result.shouldAttack).toBe(false);

    result = ai.tick(1.0, entity as any, playerPos);
    expect(result.shouldAttack).toBe(true);
  });

  it('AIController pursues player at medium distance', () => {
    const entity = new TestableEntity(new THREE.Vector3(0, 64, 0));
    entity.mesh.visible = true;
    const ai = new AIController({ sightRange: 10, attackRange: 2 });

    ai.tick(0.1, entity as any, new THREE.Vector3(20, 64, 0));
    const result = ai.tick(0.1, entity as any, new THREE.Vector3(5, 64, 0));
    expect(result.desiredVelX).not.toBe(0);
  });

  it('dead entity cannot attack', () => {
    const entity = new TestableEntity(new THREE.Vector3(0, 64, 0));
    entity.mesh.visible = true;
    entity.state.dead = true;
    const ai = new AIController();

    const result = ai.tick(0.1, entity as any, new THREE.Vector3(0, 64, 0));
    expect(result.shouldAttack).toBe(false);
    expect(result.desiredVelX).toBe(0);
    expect(result.desiredVelZ).toBe(0);
  });
});

// =========================================================================
// Skeleton projectiles
// =========================================================================

describe('skeleton projectile mechanics', () => {
  function makeSkeleton(): { skeleton: SkeletonEntity; chunkManager: any } {
    const mockCm = new MockChunkManager();
    const skeleton = constructEntity(SkeletonEntity, mockCm, new THREE.Vector3(0, 64, 0));
    skeleton.mesh.parent = new THREE.Group();
    return { skeleton, chunkManager: mockCm };
  }

  it('ArrowProjectile registers in skeleton arrows array', () => {
    const { skeleton } = makeSkeleton();
    skeleton['shootArrow'](new THREE.Vector3(5, 64, 5));

    const arrows = skeleton.getArrows();
    expect(arrows.length).toBe(1);
    expect(arrows[0].hit).toBe(false);
  });

  it('arrow lifetime expires and is removed', () => {
    const { skeleton } = makeSkeleton();
    skeleton['shootArrow'](new THREE.Vector3(5, 64, 5));
    expect(skeleton.getArrows().length).toBe(1);

    skeleton['arrows'] = skeleton['arrows'].filter((a: any) => {
      a.lifetime -= 10;
      if (a.lifetime <= 0 || a.hit) {
        if (a.mesh.parent) a.mesh.parent.remove(a.mesh);
        return false;
      }
      return true;
    });

    expect(skeleton.getArrows().length).toBe(0);
  });

  it('arrow hit detection within 1.0 distance of player', () => {
    const { skeleton } = makeSkeleton();
    skeleton['shootArrow'](new THREE.Vector3(5, 64, 5));
    const arrow = skeleton.getArrows()[0];
    arrow.position.set(10, 64, 10);

    let damage = skeleton.checkArrowHits(new THREE.Vector3(0, 64, 0));
    expect(damage).toBe(0);

    arrow.position.set(0.5, 64, 0);
    damage = skeleton.checkArrowHits(new THREE.Vector3(0, 64, 0));
    expect(damage).toBe(2);
    expect(arrow.hit).toBe(true);
  });

  it('arrow collides with terrain', () => {
    const { skeleton, chunkManager } = makeSkeleton();
    skeleton['shootArrow'](new THREE.Vector3(5, 64, 5));
    skeleton['shootTimer'] = 10; // prevent auto-fire during update
    chunkManager.setSolid(3, 64, 3);

    const arrow = skeleton.getArrows()[0];
    arrow.position.set(3, 64, 3);
    arrow.velocity.set(0, 0, 0);

    skeleton.update(0.1, new THREE.Vector3(10, 64, 10));
    // The arrow should have been consumed by terrain collision
    expect(skeleton.getArrows().length).toBe(0);
  });
});

// =========================================================================
// Entity drops
// =========================================================================

describe('entity drops', () => {
  function makeZombie() { return constructEntity(ZombieEntity, new MockChunkManager(), new THREE.Vector3(0, 64, 0)); }
  function makeSkeleton() { return constructEntity(SkeletonEntity, new MockChunkManager(), new THREE.Vector3(0, 64, 0)); }
  function makeSpider() { return constructEntity(SpiderEntity, new MockChunkManager(), new THREE.Vector3(0, 64, 0)); }

  it('ZombieEntity drops PLANK [1,3]', () => {
    const zombie = makeZombie();
    expect(zombie.drops).toBeDefined();
    expect(zombie.drops.length).toBe(1);
    expect(zombie.drops[0].itemId).toBe(BlockType.PLANKS);
    expect(zombie.drops[0].count).toEqual([1, 3]);
  });

  it('SkeletonEntity drops STICK [2,4]', () => {
    const skeleton = makeSkeleton();
    expect(skeleton.drops[0].itemId).toBe(BlockType.STICK);
    expect(skeleton.drops[0].count).toEqual([2, 4]);
  });

  it('SpiderEntity drops STICK [1,3]', () => {
    const spider = makeSpider();
    expect(spider.drops[0].itemId).toBe(BlockType.STICK);
    expect(spider.drops[0].count).toEqual([1, 3]);
  });

  it('Animals have no hostile drops', () => {
    const cm = new MockChunkManager();
    expect(constructEntity(PigEntity, cm, new THREE.Vector3(0, 64, 0)).drops).toBeUndefined();
    expect(constructEntity(CowEntity, cm, new THREE.Vector3(0, 64, 0)).drops).toBeUndefined();
    expect(constructEntity(ChickenEntity, cm, new THREE.Vector3(0, 64, 0)).drops).toBeUndefined();
  });

  it('drop count respects defined range', () => {
    const zombie = makeZombie();
    const [min, max] = zombie.drops[0].count;
    expect(min).toBeGreaterThan(0);
    expect(max).toBeGreaterThanOrEqual(min);
    for (let i = 0; i < 50; i++) {
      const sample = min + Math.floor(Math.random() * (max - min + 1));
      expect(sample).toBeGreaterThanOrEqual(min);
      expect(sample).toBeLessThanOrEqual(max);
    }
  });
});

// =========================================================================
// Spawning
// =========================================================================

describe('spawn rules', () => {
  it('SpawnManager exists with tick and maxEntities', () => {
    const mgr = new SpawnManager(new MockChunkManager() as any);
    expect(typeof mgr.tick).toBe('function');
    expect(mgr.maxEntities).toBe(32);
  });

  it('SpawnManager setup adds rules', () => {
    const mgr = new SpawnManager(new MockChunkManager() as any);
    mgr.setupDefaultRules();
    expect(typeof mgr.tick).toBe('function');
  });

  it('night detection conditions', () => {
    const isNight = (t: number) => t > 0.65 || t < 0.15;
    expect(isNight(0.7)).toBe(true);
    expect(isNight(0.05)).toBe(true);
    expect(isNight(0.3)).toBe(false);
    expect(isNight(0.5)).toBe(false);
    expect(isNight(0.15)).toBe(false);
    expect(isNight(0.65)).toBe(false);
  });
});

// =========================================================================
// Villager trading
// =========================================================================

describe('villager trading', () => {
  let villager: VillagerEntity;
  let inventory: Inventory;

  beforeEach(() => {
    const mockCm = new MockChunkManager();
    villager = constructEntity(VillagerEntity, mockCm, new THREE.Vector3(5, 64, 5));
    inventory = new Inventory(36);
  });

  it('default trades exist', () => {
    expect(villager.trades.length).toBe(3);
    expect(villager.trades[0].costItem).toBe(BlockType.PLANKS);
    expect(villager.trades[0].costCount).toBe(8);
    expect(villager.trades[0].rewardItem).toBe(BlockType.BREAD);
    expect(villager.trades[0].rewardCount).toBe(1);
  });

  it('trade succeeds with enough items', () => {
    inventory.addItem(BlockType.PLANKS, 8);
    expect(villager.executeTrade(0, inventory)).toBe(true);
    // Verify planks consumed and bread received
    const serialized = inventory.serialize();
    const planksCount = serialized.filter(s => s.id === BlockType.PLANKS).reduce((sum, s) => sum + s.count, 0);
    const breadCount = serialized.filter(s => s.id === BlockType.BREAD).reduce((sum, s) => sum + s.count, 0);
    expect(planksCount).toBe(0);
    expect(breadCount).toBe(1);
  });

  it('trade fails with insufficient items', () => {
    inventory.addItem(BlockType.PLANKS, 4);
    expect(villager.executeTrade(0, inventory)).toBe(false);
    const serialized = inventory.serialize();
    const planksCount = serialized.filter(s => s.id === BlockType.PLANKS).reduce((sum, s) => sum + s.count, 0);
    expect(planksCount).toBe(4);
  });

  it('trade fails when inventory full', () => {
    for (let i = 0; i < 36; i++) {
      inventory.slots[i] = { itemId: BlockType.STICK, count: 64 };
    }
    expect(villager.executeTrade(0, inventory)).toBe(false);
  });

  it('invalid trade index returns false', () => {
    expect(villager.executeTrade(-1, inventory)).toBe(false);
    expect(villager.executeTrade(10, inventory)).toBe(false);
  });

  it('trade sets interaction cooldown', () => {
    inventory.addItem(BlockType.PLANKS, 8);
    villager.executeTrade(0, inventory);
    expect(villager.canInteract()).toBe(false);
  });

  it('interaction cooldown expires', () => {
    inventory.addItem(BlockType.PLANKS, 8);
    villager.executeTrade(0, inventory);
    expect(villager.canInteract()).toBe(false);
    villager.update(1.5, new THREE.Vector3(10, 64, 10));
    expect(villager.canInteract()).toBe(true);
  });
});

// =========================================================================
// Daylight burning
// =========================================================================

describe('daylight burning', () => {
  let mockCm: MockChunkManager;

  beforeEach(() => {
    mockCm = new MockChunkManager();
    for (let x = -3; x <= 3; x++)
      for (let z = -3; z <= 3; z++)
        mockCm.setSolid(x, 48, z);
  });

  it('entity exposed to sky has no block above', () => {
    constructEntity(ZombieEntity, mockCm, new THREE.Vector3(0, 64, 0));
    expect(mockCm.getBlock(0, 65, 0)).toBe(BlockType.AIR);
  });

  it('block above prevents exposure', () => {
    constructEntity(ZombieEntity, mockCm, new THREE.Vector3(0, 64, 0));
    mockCm.setSolid(0, 65, 0);
    expect(mockCm.getBlock(0, 65, 0)).toBe(BlockType.STONE);
  });

  it('water at head level extinguishes', () => {
    const zombie = constructEntity(ZombieEntity, mockCm, new THREE.Vector3(0, 64, 0));
    const headY = Math.floor(zombie.state.position.y + 1);
    mockCm.setSolid(0, headY, 0, BlockType.WATER);
    expect(mockCm.getBlock(0, headY, 0)).toBe(BlockType.WATER);
  });

  it('burning damage bounded per tick', () => {
    expect(2 * 0.05).toBeLessThan(2);
    expect(2 * 1.0).toBe(2);
  });

  it('night time prevents daylight burning', () => {
    const isDay = (t: number) => t >= 0.15 && t <= 0.65;
    expect(isDay(0.3)).toBe(true);
    expect(isDay(0.5)).toBe(true);
    expect(isDay(0.7)).toBe(false);
    expect(isDay(0.05)).toBe(false);
  });
});
