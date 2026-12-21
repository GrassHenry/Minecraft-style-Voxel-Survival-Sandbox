/**
 * Hazard system: lava detection, burning, and fire damage.
 *
 * All functions are pure — they take game state as arguments and return
 * computed results without side effects. Fully testable without a browser.
 */

import { BlockType } from '../world/BlockRegistry';
import type { ChunkManager } from '../world/ChunkManager';
import { CHUNK_SIZE_Y } from '../world/Chunk';

// =========================================================================
// Constants
// =========================================================================

/** Damage taken per lava damage interval */
export const LAVA_DAMAGE = 4;

/** Seconds between lava damage ticks while body is in lava */
export const LAVA_DAMAGE_INTERVAL = 0.5;

/** Seconds of invulnerability after taking lava damage */
export const LAVA_INVULN_TIME = 1.0;

/** Seconds the burn status lasts after leaving lava */
export const BURN_DURATION = 4.0;

/** Damage taken per burn damage interval */
export const BURN_DAMAGE = 1;

/** Seconds between burn damage ticks */
export const BURN_DAMAGE_INTERVAL = 1.0;

/** Gravity multiplier applied while body is in lava (still sinks) */
export const LAVA_GRAVITY = 0.3;

/** Per-second horizontal velocity retention in lava */
export const LAVA_HORIZONTAL_DRAG = 0.40;

/** Per-second vertical velocity retention in lava */
export const LAVA_VERTICAL_DRAG = 0.50;

/** Maximum horizontal speed in lava (m/s) */
export const LAVA_MAX_SPEED = 0.8;

/** Maximum vertical speed in lava (m/s) */
export const LAVA_MAX_VERTICAL_SPEED = 1.0;

/** Weak upward velocity from holding jump in lava */
export const LAVA_SWIM_UP = 1.2;

// =========================================================================
// Lava detection
// =========================================================================

export function isLavaAt(chunkManager: ChunkManager, x: number, y: number, z: number): boolean {
  if (y < 0 || y >= CHUNK_SIZE_Y) return false;
  return chunkManager.getBlock(
    Math.floor(x),
    Math.floor(y),
    Math.floor(z)
  ) === BlockType.LAVA;
}

function sampleLavaLevel(
  chunkManager: ChunkManager,
  centerX: number,
  y: number,
  centerZ: number,
  halfWidth: number
): number {
  let lavaCount = 0;
  const step = halfWidth * 0.7;
  for (let dx = -step; dx <= step; dx += step) {
    for (let dz = -step; dz <= step; dz += step) {
      if (isLavaAt(chunkManager, centerX + dx, y, centerZ + dz)) {
        lavaCount++;
      }
    }
  }
  return lavaCount;
}

// =========================================================================
// Lava state
// =========================================================================

export interface LavaState {
  feetInLava: boolean;
  bodyInLava: boolean;
  headInLava: boolean;
  submersion: number;
  isInLava: boolean; // body-level contact
}

export interface LavaDetectionInput {
  chunkManager: ChunkManager;
  positionX: number;
  positionY: number;
  positionZ: number;
  playerHeight: number;
  eyeHeight: number;
  halfWidth: number;
}

export function computeLavaState(input: LavaDetectionInput): LavaState {
  const { chunkManager, positionX, positionY, positionZ, playerHeight, eyeHeight, halfWidth } = input;

  const feetY = positionY + 0.05;
  const bodyY = positionY + playerHeight * 0.5;
  const headY = positionY + eyeHeight;

  const feetSamples = sampleLavaLevel(chunkManager, positionX, feetY, positionZ, halfWidth);
  const bodySamples = sampleLavaLevel(chunkManager, positionX, bodyY, positionZ, halfWidth);
  const headSamples = sampleLavaLevel(chunkManager, positionX, headY, positionZ, halfWidth);

  const THRESHOLD = 2;

  const feetInLava = feetSamples >= THRESHOLD;
  const bodyInLava = bodySamples >= THRESHOLD;
  const headInLava = headSamples >= THRESHOLD;

  const submersion =
    ((feetInLava ? 0.33 : 0) + (bodyInLava ? 0.34 : 0) + (headInLava ? 0.33 : 0));

  return { feetInLava, bodyInLava, headInLava, submersion, isInLava: bodyInLava };
}

// =========================================================================
// Burn state
// =========================================================================

export interface BurnState {
  isBurning: boolean;
  burnTimeRemaining: number;
  burnDamageTimer: number;
}

export function createBurnState(): BurnState {
  return { isBurning: false, burnTimeRemaining: 0, burnDamageTimer: 0 };
}

/**
 * Tick the burn state each frame.
 *
 * Called every frame regardless of whether the player is currently in lava.
 *
 * - While bodyInLava: reset burn timer, apply lava damage on interval
 * - While !bodyInLava && isBurning: count down burn duration, apply burn damage on interval
 * - If entering water: extinguish immediately
 * - If burn timer expires: stop burning
 *
 * Returns total damage to apply this frame. Caller applies to player health.
 */
export function tickHazardDamage(
  burnState: BurnState,
  lavaState: LavaState,
  bodyInWater: boolean,
  dt: number,
  invulnTimer: number
): { damage: number; newInvulnTimer: number } {
  let damage = 0;
  let newInvuln = Math.max(0, invulnTimer - dt);

  if (lavaState.bodyInLava) {
    // In lava: burn timer stays full, lava damage ticks
    burnState.isBurning = true;
    burnState.burnTimeRemaining = BURN_DURATION;

    burnState.burnDamageTimer += dt;
    if (burnState.burnDamageTimer >= LAVA_DAMAGE_INTERVAL) {
      burnState.burnDamageTimer -= LAVA_DAMAGE_INTERVAL;
      if (newInvuln <= 0) {
        damage += LAVA_DAMAGE;
        newInvuln = LAVA_INVULN_TIME;
      }
    }
  } else if (burnState.isBurning) {
    // Water extinguishes fire
    if (bodyInWater) {
      burnState.isBurning = false;
      burnState.burnTimeRemaining = 0;
      burnState.burnDamageTimer = 0;
    } else {
      // Burning tick
      burnState.burnTimeRemaining -= dt;
      if (burnState.burnTimeRemaining <= 0) {
        burnState.isBurning = false;
        burnState.burnTimeRemaining = 0;
      }

      burnState.burnDamageTimer += dt;
      if (burnState.burnDamageTimer >= BURN_DAMAGE_INTERVAL) {
        burnState.burnDamageTimer -= BURN_DAMAGE_INTERVAL;
        if (newInvuln <= 0) {
          damage += BURN_DAMAGE;
          newInvuln = LAVA_INVULN_TIME * 0.5; // shorter invuln for burn
        }
      }
    }
  }

  return { damage, newInvulnTimer: newInvuln };
}

// =========================================================================
// Lava physics
// =========================================================================

export function applyLavaPhysics(
  vel: { x: number; y: number; z: number },
  lavaState: LavaState,
  jumpHeld: boolean,
  dt: number
): void {
  if (!lavaState.bodyInLava) return;

  const safeDt = Math.min(dt, 0.1);

  // Horizontal drag
  const hDragFactor = Math.pow(1 - LAVA_HORIZONTAL_DRAG, safeDt);
  const hDrag = safeDt < 1 / 120 ? 1 - LAVA_HORIZONTAL_DRAG * safeDt : hDragFactor;
  vel.x *= hDrag;
  vel.z *= hDrag;

  // Cap horizontal speed
  const hSpeed = Math.sqrt(vel.x * vel.x + vel.z * vel.z);
  if (hSpeed > LAVA_MAX_SPEED) {
    const s = LAVA_MAX_SPEED / hSpeed;
    vel.x *= s;
    vel.z *= s;
  }

  // Vertical drag
  const vDragFactor = Math.pow(1 - LAVA_VERTICAL_DRAG, safeDt);
  const vDrag = safeDt < 1 / 120 ? 1 - LAVA_VERTICAL_DRAG * safeDt : vDragFactor;
  vel.y *= vDrag;

  // Very weak swim-up
  if (jumpHeld && lavaState.bodyInLava) {
    vel.y += LAVA_SWIM_UP * safeDt;
  }

  // Cap vertical speed
  if (vel.y > LAVA_MAX_VERTICAL_SPEED) vel.y = LAVA_MAX_VERTICAL_SPEED;
  if (vel.y < -LAVA_MAX_VERTICAL_SPEED * 2) vel.y = -LAVA_MAX_VERTICAL_SPEED * 2;
}

/**
 * Effective gravity multiplier in lava.
 * Returns a multiplier applied to default gravity.
 */
export function getLavaGravityMultiplier(lavaState: LavaState): number {
  return lavaState.bodyInLava ? LAVA_GRAVITY : 1.0;
}
