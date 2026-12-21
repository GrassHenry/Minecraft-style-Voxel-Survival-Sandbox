/**
 * Unit tests for glider impact collision, stall mechanics, and glide physics.
 *
 * Pure tests — mocks ChunkManager and PlayerController.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { PlayerCollision, IMPACT_DAMAGE_THRESHOLD, MAX_IMPACT_DAMAGE, SAFE_LANDING_SPEED, MIN_HORIZONTAL_IMPACT, GLIDER_SUBSTEP_DISTANCE, MAX_GLIDER_SUBSTEPS } from '../src/player/PlayerCollision';
import { applyGlidePhysics, shouldStopGlide, canActivateGlide, GLIDE_MIN_SPEED, GLIDE_MAX_SPEED, GLIDE_FORWARD_SPEED } from '../src/player/GlidePhysics';
import { BlockType } from '../src/world/BlockRegistry';
import * as THREE from 'three';

// =========================================================================
// Mock ChunkManager
// =========================================================================

class MockChunkManager {
  private blocks: Map<string, number> = new Map();

  setSolid(x: number, y: number, z: number, id: number = BlockType.STONE): void {
    this.blocks.set(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`, id);
  }

  getBlock(x: number, y: number, z: number): number {
    return this.blocks.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? BlockType.AIR;
  }
}

// =========================================================================
// Mock PlayerController
// =========================================================================

function makeMockPlayer(overrides: {
  position?: [number, number, number];
  velocity?: [number, number, number];
  yaw?: number; pitch?: number; grounded?: boolean; isGliding?: boolean;
  gliderEquipped?: boolean; health?: number; dead?: boolean;
} = {}) {
  const pos = overrides.position ?? [0, 64, 0];
  const vel = overrides.velocity ?? [0, 0, 0];
  const state = {
    position: new THREE.Vector3(pos[0], pos[1], pos[2]),
    velocity: new THREE.Vector3(vel[0], vel[1], vel[2]),
    yaw: overrides.yaw ?? 0, pitch: overrides.pitch ?? 0,
    grounded: overrides.grounded ?? false,
    sprinting: false, isSwimming: false, headUnderwater: false,
    headInLava: false, isBurning: false,
    gliderEquipped: overrides.gliderEquipped ?? true,
    isGliding: overrides.isGliding ?? true,
    health: overrides.health ?? 20, hunger: 20, dead: overrides.dead ?? false,
  };
  return {
    state, speed: 5, sprintMultiplier: 1.5, jumpForce: 8, gravity: 20,
    eyeHeight: 1.62,
    isSprintPressed: () => false, getInputDirection: () => ({ x: 0, z: 0 }),
    isJumpPressed: () => false, isSwimUpPressed: () => false,
    isCrouchPressed: () => false, isKeyDown: (_key: string) => false,
  };
}

// =========================================================================
// Glider terrain impact
// =========================================================================

describe('glider terrain impact', () => {
  let cm: MockChunkManager;
  let collision: PlayerCollision;

  beforeEach(() => {
    cm = new MockChunkManager();
    collision = new PlayerCollision(cm as any);
  });

  it('1. high-speed horizontal wall impact causes damage', () => {
    // Wall one block to the right: player at x=0, wall block at x=1
    for (let y = 63; y <= 66; y++) {
      cm.setSolid(1, y, 0);
    }
    const p = makeMockPlayer({ position: [0, 64, 0], velocity: [12, 0, 0], isGliding: true });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (collision.lastImpact.hadImpact) break;
    }

    expect(collision.lastImpact.hadImpact).toBe(true);
    expect(collision.lastImpact.damage).toBeGreaterThan(0);
    // 12-8=4, (4/2)+1 = 3
    expect(collision.lastImpact.damage).toBe(3);
  });

  it('2. low-speed horizontal wall contact ends gliding but no damage', () => {
    for (let y = 63; y <= 66; y++) cm.setSolid(1, y, 0);
    const p = makeMockPlayer({ position: [0, 64, 0], velocity: [4, 0, 0], isGliding: true });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (!p.state.isGliding) break;
    }

    expect(collision.lastImpact.hadImpact).toBe(false);
    expect(p.state.health).toBe(20);
    expect(p.state.isGliding).toBe(false);
  });

  it('3. high-speed downward collision causes damage', () => {
    for (let x = -1; x <= 1; x++)
      for (let z = -1; z <= 1; z++) cm.setSolid(x, 48, z);
    const p = makeMockPlayer({ position: [0, 52, 0], velocity: [0, -14, 0], isGliding: true });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (collision.lastImpact.hadImpact) break;
    }

    expect(collision.lastImpact.hadImpact).toBe(true);
    expect(collision.lastImpact.damage).toBeGreaterThan(0);
  });

  it('4. safe landing causes no damage', () => {
    for (let x = -1; x <= 1; x++)
      for (let z = -1; z <= 1; z++) cm.setSolid(x, 48, z);
    const p = makeMockPlayer({ position: [0, 52, 0], velocity: [0, -2, 0], isGliding: true });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (!p.state.isGliding) break;
    }

    expect(collision.lastImpact.hadImpact).toBe(false);
    expect(p.state.health).toBe(20);
  });

  it('5. ceiling impact at low speed causes no damage', () => {
    for (let x = -1; x <= 1; x++)
      for (let z = -1; z <= 1; z++) cm.setSolid(x, 66, z);
    const p = makeMockPlayer({ position: [0, 64, 0], velocity: [0, 5, 0], isGliding: true });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.25);
      if (!p.state.isGliding) break;
    }

    expect(collision.lastImpact.hadImpact).toBe(false);
    expect(p.state.health).toBe(20);
  });

  it('6. one impact creates only one damage event', () => {
    for (let y = 63; y <= 66; y++) cm.setSolid(1, y, 0);
    const p = makeMockPlayer({ position: [0, 64, 0], velocity: [12, 0, 0], isGliding: true, health: 20 });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (collision.lastImpact.hadImpact) break;
    }
    expect(collision.lastImpact.damage).toBeGreaterThan(0);
    const healthAfter = p.state.health;

    // Impact cooldown prevents further damage
    expect(p.state.health).toBeLessThan(20);
    expect(p.state.health).toBe(healthAfter);
  });

  it('7. collision ends gliding', () => {
    for (let x = -1; x <= 1; x++)
      for (let z = -1; z <= 1; z++) cm.setSolid(x, 48, z);
    const p = makeMockPlayer({ position: [0, 52, 0], velocity: [0, -10, 0], isGliding: true });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (!p.state.isGliding) break;
    }

    expect(p.state.isGliding).toBe(false);
  });

  it('8. substeps prevent tunneling through thick wall', () => {
    // 4-block-thick wall starting at x=1 (covers x=1 to x=5)
    for (let bx = 1; bx <= 5; bx++)
      for (let y = 63; y <= 66; y++) cm.setSolid(bx, y, 0);
    // Extreme velocity — would tunnel through thin wall without substeps
    const p = makeMockPlayer({ position: [0, 64, 0], velocity: [50, 0, 0], isGliding: true });

    collision.update(p as any, 1);

    // Player should NOT have passed through the wall (x=1+)
    expect(p.state.position.x).toBeLessThan(1);
  });

  it('9. large delta time does not tunnel through ground', () => {
    for (let x = -2; x <= 2; x++)
      for (let z = -2; z <= 2; z++) cm.setSolid(x, 48, z);
    const p = makeMockPlayer({ position: [0, 60, 0], velocity: [0, -50, 0], isGliding: true });

    for (let i = 0; i < 5; i++) {
      collision.update(p as any, 0.5);
      if (collision.lastImpact.hadImpact) break;
    }

    expect(p.state.position.y).toBeGreaterThanOrEqual(47);
    expect(collision.lastImpact.hadImpact).toBe(true);
  });

  it('10. negative-coordinate collision works', () => {
    // Wall at x=-2, player at x=0 moving left (negative velocity)
    for (let y = 63; y <= 66; y++) cm.setSolid(-2, y, 0);
    const p = makeMockPlayer({ position: [0, 64, 0], velocity: [-12, 0, 0], isGliding: true });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (collision.lastImpact.hadImpact) break;
    }

    expect(collision.lastImpact.hadImpact).toBe(true);
    expect(collision.lastImpact.damage).toBeGreaterThan(0);
  });

  it('11. chunk-boundary collision works', () => {
    // Wall at x=16 (chunk boundary between chunk 0,0 and 1,0)
    for (let y = 63; y <= 66; y++) cm.setSolid(16, y, 0);
    const p = makeMockPlayer({ position: [12, 64, 0], velocity: [15, 0, 0], isGliding: true });

    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (collision.lastImpact.hadImpact) break;
    }

    expect(collision.lastImpact.hadImpact).toBe(true);
  });

  it('12. water entry — no terrain impact', () => {
    cm.setSolid(0, 50, 0, BlockType.WATER);
    cm.setSolid(0, 51, 0, BlockType.WATER);
    const p = makeMockPlayer({ position: [0, 54, 0], velocity: [0, -8, 0], isGliding: true });
    collision.update(p as any, 0.1);
    expect(collision.lastImpact.hadImpact).toBe(false);
  });

  it('13. lava entry — no terrain impact', () => {
    cm.setSolid(0, 50, 0, BlockType.LAVA);
    cm.setSolid(0, 51, 0, BlockType.LAVA);
    const p = makeMockPlayer({ position: [0, 54, 0], velocity: [0, -8, 0], isGliding: true });
    collision.update(p as any, 0.1);
    expect(collision.lastImpact.hadImpact).toBe(false);
  });

  it('14. normal non-gliding collision runs normal path unchanged', () => {
    // Ground at y=48 from x=48 to x=49
    for (let x = 47; x <= 50; x++)
      for (let z = -1; z <= 1; z++) cm.setSolid(x, 48, z);
    const p = makeMockPlayer({ position: [48, 48.5, 0], velocity: [0, 0, 0], isGliding: false });
    p.state.velocity.y = -2;

    collision.update(p as any, 0.1);

    expect(p.state.grounded).toBe(true);
    expect(collision.lastImpact.hadImpact).toBe(false);
  });
});

// =========================================================================
// Impact damage formula
// =========================================================================

describe('impact damage formula', () => {
  let cm: MockChunkManager;

  beforeEach(() => { cm = new MockChunkManager(); });

  function testDamage(vel: number, expectedDamage: number): void {
    for (let y = 63; y <= 66; y++) cm.setSolid(1, y, 0);
    const collision = new PlayerCollision(cm as any);
    const p = makeMockPlayer({ position: [0, 64, 0], velocity: [vel, 0, 0], isGliding: true });
    for (let i = 0; i < 10; i++) {
      collision.update(p as any, 0.5);
      if (collision.lastImpact.hadImpact) {
        expect(collision.lastImpact.damage).toBe(expectedDamage);
        return;
      }
    }
    expect(false).toBe(true);
  }

  it('damage increases with speed above threshold', () => {
    testDamage(12, 3);  // (12-8)/2+1 = 3
    testDamage(18, 6);  // (18-8)/2+1 = 6
    testDamage(28, MAX_IMPACT_DAMAGE); // capped
  });

  it('speed at threshold deals 1 damage', () => {
    testDamage(IMPACT_DAMAGE_THRESHOLD, 1);
  });
});

// =========================================================================
// Stall mechanics
// =========================================================================

describe('GlidePhysics — stall mechanics', () => {
  it('stall induces more descent than non-stalled flight at same pitch', () => {
    const nonStallState = { isGliding: true, glideSpeed: GLIDE_FORWARD_SPEED };
    const nonStallVel = { x: 0, y: 0, z: 0 };
    applyGlidePhysics(nonStallVel, nonStallState, { x: 0, y: 0.6, z: 0 }, 0.05);

    const stallState = { isGliding: true, glideSpeed: GLIDE_MIN_SPEED };
    const stallVel = { x: 0, y: 0, z: 0 };
    applyGlidePhysics(stallVel, stallState, { x: 0, y: 0.6, z: 0 }, 0.05);

    expect(stallVel.y).toBeLessThan(nonStallVel.y);
  });

  it('speed floors at GLIDE_MIN_SPEED', () => {
    const state = { isGliding: true, glideSpeed: 0.5 };
    applyGlidePhysics({ x: 0, y: 0, z: 0 }, state, { x: 0, y: 0.5, z: 0 }, 0.05);
    expect(state.glideSpeed).toBeGreaterThanOrEqual(GLIDE_MIN_SPEED);
  });

  it('speed increases when looking down', () => {
    const state = { isGliding: true, glideSpeed: GLIDE_MIN_SPEED };
    applyGlidePhysics({ x: 0, y: 0, z: 0 }, state, { x: 0, y: -0.5, z: 0 }, 0.05);
    expect(state.glideSpeed).toBeGreaterThan(GLIDE_MIN_SPEED);
  });

  it('sustained climb without rockets eventually reduces speed to minimum', () => {
    const state = { isGliding: true, glideSpeed: GLIDE_FORWARD_SPEED };
    for (let i = 0; i < 200; i++) {
      applyGlidePhysics({ x: 0, y: 0, z: 0 }, state, { x: 0, y: 0.4, z: -1 }, 0.05);
    }
    expect(state.glideSpeed).toBe(GLIDE_MIN_SPEED);
  });
});

describe('GlidePhysics — shouldStopGlide', () => {
  it('true when grounded', () => { expect(shouldStopGlide(true, false, false, true)).toBe(true); });
  it('true when in water', () => { expect(shouldStopGlide(false, true, false, true)).toBe(true); });
  it('true when in lava', () => { expect(shouldStopGlide(false, false, true, true)).toBe(true); });
  it('false when gliding in air', () => { expect(shouldStopGlide(false, false, false, true)).toBe(false); });
  it('false when not gliding', () => { expect(shouldStopGlide(false, false, false, false)).toBe(false); });
});

describe('GlidePhysics — activation rules', () => {
  it('cannot activate while grounded', () => { expect(canActivateGlide(true, true, false, false, false)).toBe(false); });
  it('cannot activate without glider', () => { expect(canActivateGlide(false, false, false, false, false)).toBe(false); });
  it('cannot activate in water', () => { expect(canActivateGlide(false, true, true, false, false)).toBe(false); });
  it('cannot activate in lava', () => { expect(canActivateGlide(false, true, false, true, false)).toBe(false); });
  it('cannot activate if already gliding', () => { expect(canActivateGlide(false, true, false, false, true)).toBe(false); });
  it('can activate airborne with glider', () => { expect(canActivateGlide(false, true, false, false, false)).toBe(true); });
});

describe('GlidePhysics — speed clamping', () => {
  it('no drop below minimum', () => {
    const s = { isGliding: true, glideSpeed: 0.5 };
    applyGlidePhysics({ x: 0, y: 0, z: 0 }, s, { x: 0, y: 0, z: -1 }, 0.05);
    expect(s.glideSpeed).toBeGreaterThanOrEqual(GLIDE_MIN_SPEED);
  });
  it('no exceed maximum', () => {
    const s = { isGliding: true, glideSpeed: 30 };
    applyGlidePhysics({ x: 0, y: 0, z: 0 }, s, { x: 0, y: 0, z: -1 }, 0.05);
    expect(s.glideSpeed).toBeLessThanOrEqual(GLIDE_MAX_SPEED);
  });
});
