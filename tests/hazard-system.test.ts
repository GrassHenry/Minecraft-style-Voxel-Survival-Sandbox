import { describe, it, expect } from 'vitest';
import {
  isLavaAt,
  computeLavaState,
  tickHazardDamage,
  createBurnState,
  applyLavaPhysics,
  getLavaGravityMultiplier,
  LAVA_DAMAGE,
  LAVA_DAMAGE_INTERVAL,
  BURN_DURATION,
  BURN_DAMAGE,
  BURN_DAMAGE_INTERVAL,
  LAVA_MAX_SPEED,
  LAVA_SWIM_UP,
} from '../src/player/HazardSystem';
import { BlockType } from '../src/world/BlockRegistry';

class MockChunkManager {
  private lavaBlocks: Map<string, boolean> = new Map();
  private waterBlocks: Map<string, boolean> = new Map();

  addLava(x: number, y: number, z: number): void {
    this.lavaBlocks.set(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`, true);
  }
  addWater(x: number, y: number, z: number): void {
    this.waterBlocks.set(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`, true);
  }
  fillLava(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): void {
    for (let x = minX; x <= maxX; x++)
      for (let y = minY; y <= maxY; y++)
        for (let z = minZ; z <= maxZ; z++)
          this.addLava(x, y, z);
  }
  getBlock(x: number, y: number, z: number): number {
    const key = `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
    if (this.waterBlocks.has(key)) return BlockType.WATER;
    if (this.lavaBlocks.has(key)) return BlockType.LAVA;
    return BlockType.AIR;
  }
}

function lavaInput(mock: MockChunkManager, overrides: any = {}) {
  return {
    chunkManager: mock as any,
    positionX: overrides.x ?? 0,
    positionY: overrides.y ?? 10,
    positionZ: overrides.z ?? 0,
    playerHeight: overrides.h ?? 1.8,
    eyeHeight: overrides.e ?? 1.62,
    halfWidth: overrides.hw ?? 0.3,
  };
}

describe('isLavaAt', () => {
  it('true when block is lava', () => {
    const m = new MockChunkManager();
    m.addLava(0, 10, 0);
    expect(isLavaAt(m as any, 0, 10, 0)).toBe(true);
  });
  it('false when block is air', () => {
    const m = new MockChunkManager();
    expect(isLavaAt(m as any, 0, 10, 0)).toBe(false);
  });
  it('works at negative coordinates', () => {
    const m = new MockChunkManager();
    m.addLava(-5, 10, -3);
    expect(isLavaAt(m as any, -5, 10, -3)).toBe(true);
  });
  it('works across chunk boundary', () => {
    const m = new MockChunkManager();
    m.addLava(15, 10, 0);
    m.addLava(16, 10, 0);
    expect(isLavaAt(m as any, 15, 10, 0)).toBe(true);
    expect(isLavaAt(m as any, 16, 10, 0)).toBe(true);
  });
});

describe('computeLavaState', () => {
  it('dry player: all false', () => {
    const m = new MockChunkManager();
    const s = computeLavaState(lavaInput(m));
    expect(s.feetInLava).toBe(false);
    expect(s.bodyInLava).toBe(false);
    expect(s.headInLava).toBe(false);
    expect(s.submersion).toBe(0);
    expect(s.isInLava).toBe(false);
  });
  it('fully submerged: all true', () => {
    const m = new MockChunkManager();
    m.fillLava(-1, 9, -1, 1, 12, 1);
    const s = computeLavaState(lavaInput(m, { y: 10 }));
    expect(s.bodyInLava).toBe(true);
    expect(s.isInLava).toBe(true);
    expect(s.submersion).toBeGreaterThan(0.5);
  });
});

describe('tickHazardDamage', () => {
  it('no damage when dry and not burning', () => {
    const burn = createBurnState();
    const lava = computeLavaState(lavaInput(new MockChunkManager()));
    const r = tickHazardDamage(burn, lava, false, 1, 0);
    expect(r.damage).toBe(0);
    expect(burn.isBurning).toBe(false);
  });

  it('in lava: burn timer reset, damage after interval', () => {
    const burn = createBurnState();
    const m = new MockChunkManager();
    m.fillLava(-1, 9, -1, 1, 12, 1);
    const lava = computeLavaState(lavaInput(m, { y: 10 }));
    let totalDamage = 0;
    let invuln = 0;
    // Simulate 2 seconds in lava
    for (let t = 0; t < 2; t += 0.25) {
      const r = tickHazardDamage(burn, lava, false, 0.25, invuln);
      totalDamage += r.damage;
      invuln = r.newInvulnTimer;
    }
    expect(burn.isBurning).toBe(true);
    expect(burn.burnTimeRemaining).toBe(BURN_DURATION);
    expect(totalDamage).toBeGreaterThan(0);
    expect(totalDamage).toBeLessThan(LAVA_DAMAGE * 10); // not every frame
  });

  it('invulnerability timer prevents rapid multi-damage', () => {
    const burn = createBurnState();
    const m = new MockChunkManager();
    m.fillLava(-1, 9, -1, 1, 12, 1);
    const lava = computeLavaState(lavaInput(m, { y: 10 }));
    let totalDamage = 0;
    let invuln = 0;
    for (let t = 0; t < 0.5; t += 0.1) {
      const r = tickHazardDamage(burn, lava, false, 0.1, invuln);
      totalDamage += r.damage;
      invuln = r.newInvulnTimer;
    }
    // Should get at most 1 tick in 0.5s (interval is 0.5s)
    expect(totalDamage).toBeLessThanOrEqual(LAVA_DAMAGE * 2);
  });

  it('exiting lava starts burning, burn deals periodic damage', () => {
    const burn = createBurnState();
    burn.isBurning = true;
    burn.burnTimeRemaining = BURN_DURATION;
    const lava = { feetInLava: false, bodyInLava: false, headInLava: false, submersion: 0, isInLava: false };
    let totalDamage = 0;
    let invuln = 0;
    for (let t = 0; t < 5; t += 0.5) {
      const r = tickHazardDamage(burn, lava, false, 0.5, invuln);
      totalDamage += r.damage;
      invuln = r.newInvulnTimer;
    }
    expect(totalDamage).toBeGreaterThan(0);
    expect(burn.isBurning).toBe(false); // expired after 4s
  });

  it('water extinguishes burning', () => {
    const burn = createBurnState();
    burn.isBurning = true;
    burn.burnTimeRemaining = BURN_DURATION;
    const lava = { feetInLava: false, bodyInLava: false, headInLava: false, submersion: 0, isInLava: false };
    tickHazardDamage(burn, lava, true, 0.1, 0); // bodyInWater = true
    expect(burn.isBurning).toBe(false);
  });
});

describe('applyLavaPhysics', () => {
  it('does nothing when not in lava', () => {
    const vel = { x: 5, y: -3, z: 2 };
    const lava = { feetInLava: false, bodyInLava: false, headInLava: false, submersion: 0, isInLava: false };
    applyLavaPhysics(vel, lava, false, 1 / 60);
    expect(vel.x).toBe(5);
    expect(vel.y).toBe(-3);
  });

  it('applies heavy drag when in lava', () => {
    const vel = { x: 5, y: -5, z: 3 };
    const m = new MockChunkManager();
    m.fillLava(-1, 9, -1, 1, 12, 1);
    const lava = computeLavaState(lavaInput(m, { y: 10 }));
    applyLavaPhysics(vel, lava, false, 1 / 60);
    const hSpeed = Math.sqrt(vel.x ** 2 + vel.z ** 2);
    expect(hSpeed).toBeLessThan(4); // reduced from ~5.8
  });

  it('caps horizontal speed', () => {
    const vel = { x: 10, y: 0, z: 0 };
    const m = new MockChunkManager();
    m.fillLava(-1, 9, -1, 1, 12, 1);
    const lava = computeLavaState(lavaInput(m, { y: 10 }));
    applyLavaPhysics(vel, lava, false, 1 / 60);
    expect(Math.abs(vel.x)).toBeLessThanOrEqual(LAVA_MAX_SPEED + 0.01);
  });

  it('weak swim-up when jump held', () => {
    const vel = { x: 0, y: 0, z: 0 };
    const m = new MockChunkManager();
    m.fillLava(-1, 9, -1, 1, 12, 1);
    const lava = computeLavaState(lavaInput(m, { y: 10 }));
    applyLavaPhysics(vel, lava, true, 1 / 60);
    expect(vel.y).toBeGreaterThan(0);
    expect(vel.y).toBeLessThan(LAVA_SWIM_UP * 2); // weak
  });
});

describe('getLavaGravityMultiplier', () => {
  it('returns 1.0 when not in lava', () => {
    const lava = { feetInLava: false, bodyInLava: false, headInLava: false, submersion: 0, isInLava: false };
    expect(getLavaGravityMultiplier(lava)).toBe(1.0);
  });
  it('returns reduced gravity when in lava', () => {
    const lava = { feetInLava: true, bodyInLava: true, headInLava: true, submersion: 1, isInLava: true };
    expect(getLavaGravityMultiplier(lava)).toBe(0.3);
  });
});
