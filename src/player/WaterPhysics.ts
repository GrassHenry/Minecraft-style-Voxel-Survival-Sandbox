/**
 * Water physics: detection, state computation, and swim movement.
 *
 * All functions are pure — they take game state as arguments and return
 * computed results without side effects. This makes them fully testable
 * without a browser or Three.js scene.
 */

import { BlockType } from '../world/BlockRegistry';
import type { ChunkManager } from '../world/ChunkManager';
import { CHUNK_SIZE_Y } from '../world/Chunk';

// =========================================================================
// Physics constants
// =========================================================================

/** Gravity (m/s²) applied while the player is fully swimming */
export const WATER_GRAVITY = 4.0;

/** Upward acceleration (m/s²) applied each frame while body is submerged */
export const WATER_BUOYANCY = 2.0;

/** Per-second horizontal velocity retention (1 = no drag, 0 = instant stop).
 *  0.7 means 30% of horizontal speed is shed each second. */
export const WATER_HORIZONTAL_DRAG = 0.70;

/** Per-second vertical velocity retention while submerged. */
export const WATER_VERTICAL_DRAG = 0.80;

/** Swim acceleration (m/s²) applied when input is held */
export const SWIM_ACCELERATION = 15.0;

/** Maximum horizontal speed (m/s) while swimming */
export const SWIM_MAX_SPEED = 3.0;

/** Upward velocity (m/s) applied each frame the jump key is held */
export const SWIM_UP_VELOCITY = 5.0;

/** Downward velocity (m/s) applied each frame the crouch key is held */
export const SWIM_DOWN_VELOCITY = 3.0;

/** Maximum upward/downward swim speed (m/s) — prevents infinite vertical acceleration */
export const SWIM_MAX_VERTICAL_SPEED = 4.0;

/** How much of the player's height must be submerged to consider them swimming.
 *  Below this threshold the player is wading, not swimming. */
export const SWIM_SUBMERSION_THRESHOLD = 0.4;

/** Hysteresis margin: submersion must drop below (threshold - margin) before
 *  leaving swim state. Prevents rapid toggling at the water surface. */
export const SWIM_HYSTERESIS_MARGIN = 0.15;

/** Wading: speed multiplier when feet are in water but body is not submerged.
 *  Slight slowdown walking through shallow water. */
export const WADE_SPEED_MULTIPLIER = 0.75;

/** Cooldown between water-exit assist impulses */
export const WATER_EXIT_ASSIST_COOLDOWN = 0.5;

// =========================================================================
// Water detection
// =========================================================================

/**
 * Check if a specific world coordinate contains water.
 */
export function isWaterAt(chunkManager: ChunkManager, x: number, y: number, z: number): boolean {
  if (y < 0 || y >= CHUNK_SIZE_Y) return false;
  return chunkManager.getBlock(
    Math.floor(x),
    Math.floor(y),
    Math.floor(z)
  ) === BlockType.WATER;
}

/**
 * Sample a 3×3 grid at a given Y level to detect water.
 * Uses positions at center, ±halfWidth in X and Z.
 * Returns the count of water samples (0-9).
 */
function sampleWaterLevel(
  chunkManager: ChunkManager,
  centerX: number,
  y: number,
  centerZ: number,
  halfWidth: number
): number {
  let waterCount = 0;
  const step = halfWidth * 0.7;
  for (let dx = -step; dx <= step; dx += step) {
    for (let dz = -step; dz <= step; dz += step) {
      if (isWaterAt(chunkManager, centerX + dx, y, centerZ + dz)) {
        waterCount++;
      }
    }
  }
  return waterCount;
}

// =========================================================================
// Water state
// =========================================================================

export interface WaterState {
  /** At least one foot-level sample is water */
  feetInWater: boolean;
  /** Body-midpoint samples are water (torso submerged) */
  bodyInWater: boolean;
  /** Head/camera-level sample is water */
  headUnderwater: boolean;
  /** Fraction of sampled levels that are in water (0 to 1) */
  submersion: number;
  /** Player should use full swim physics (hysteresis-filtered, excludes grounded) */
  isSwimming: boolean;
  /**
   * Player may use aquatic vertical controls (swim up / swim down).
   * True whenever bodyInWater, even when grounded. This allows a player
   * standing on the sea floor to hold Space and rise into the water column.
   */
  canUseSwimControls: boolean;
}

export interface WaterDetectionInput {
  chunkManager: ChunkManager;
  /** Player feet position (x, y, z) */
  positionX: number;
  positionY: number;
  positionZ: number;
  /** Player height (top of head above feet) */
  playerHeight: number;
  /** Eye height above feet */
  eyeHeight: number;
  /** Player half-width for lateral sampling */
  halfWidth: number;
  /** Is the player currently on solid ground? */
  isGrounded: boolean;
  /** Previous isSwimming value for hysteresis */
  wasSwimming: boolean;
}

/**
 * Compute the player's current water state.
 *
 * Samples three vertical levels (feet, body, head) using a 3×3 grid
 * at each level to avoid unstable false-negatives near water edges.
 *
 * Hysteresis: once swimming, requires submersion to drop below
 * (threshold - margin) before clearing isSwimming. This prevents
 * rapid toggling at the water surface.
 */
export function computeWaterState(input: WaterDetectionInput): WaterState {
  const {
    chunkManager, positionX, positionY, positionZ,
    playerHeight, eyeHeight, halfWidth, isGrounded, wasSwimming,
  } = input;

  // Sample three levels
  const feetY = positionY + 0.05;   // just above feet
  const bodyY = positionY + playerHeight * 0.5;
  const headY = positionY + eyeHeight;

  const feetSamples = sampleWaterLevel(chunkManager, positionX, feetY, positionZ, halfWidth);
  const bodySamples = sampleWaterLevel(chunkManager, positionX, bodyY, positionZ, halfWidth);
  const headSamples = sampleWaterLevel(chunkManager, positionX, headY, positionZ, halfWidth);

  const WATER_THRESHOLD = 2; // at least 2 of 9 samples must be water per level

  const feetInWater = feetSamples >= WATER_THRESHOLD;
  const bodyInWater = bodySamples >= WATER_THRESHOLD;
  const headUnderwater = headSamples >= WATER_THRESHOLD;

  // Submersion: fraction of levels in water (feet=0.3 weight, body=0.4, head=0.3)
  const submersion =
    ((feetInWater ? 0.33 : 0) +
     (bodyInWater ? 0.34 : 0) +
     (headUnderwater ? 0.33 : 0));

  // Swimming: body submerged AND not standing on ground AND feet are off the floor
  // (grounded==false means player is in the water column, not standing on terrain)
  const rawSwimming = bodyInWater && !isGrounded;

  // Apply hysteresis
  let isSwimming: boolean;
  if (wasSwimming) {
    // Once swimming, stay swimming until well clear of water
    isSwimming = submersion >= (SWIM_SUBMERSION_THRESHOLD - SWIM_HYSTERESIS_MARGIN);
  } else {
    isSwimming = submersion >= SWIM_SUBMERSION_THRESHOLD;
  }

  // Grounded always overrides isSwimming — player is standing on solid terrain
  if (isGrounded) {
    isSwimming = false;
  }

  // Swim controls are available whenever the body is submerged,
  // even if the player is standing on the sea floor.
  const canUseSwimControls = bodyInWater;

  return { feetInWater, bodyInWater, headUnderwater, submersion, isSwimming, canUseSwimControls };
}

// =========================================================================
// Physics application
// =========================================================================

export interface SwimInput {
  /** Jump key held (Space) — swim up */
  jumpHeld: boolean;
  /** Crouch key held (Shift) — swim down */
  crouchHeld: boolean;
  /** Horizontal movement direction (normalized, world-space X and Z) */
  moveX: number;
  moveZ: number;
}

/**
 * Apply water physics to velocity in-place.
 *
 * Call this AFTER the caller has applied gravity and computed base velocity.
 *
 * This function:
 * 1. Applies horizontal drag
 * 2. Caps horizontal speed
 * 3. Applies vertical drag
 * 4. Adds swim-up / swim-down from player input
 * 5. Caps vertical speed
 */
export function applyWaterPhysics(
  velX: { x: number; y: number; z: number },
  waterState: WaterState,
  input: SwimInput,
  dt: number
): void {
  if (!waterState.bodyInWater) return;

  // Clamp dt to avoid huge jumps after tab-away
  const safeDt = Math.min(dt, 0.1);

  // --- Horizontal drag ---
  const hDragFactor = Math.pow(1 - WATER_HORIZONTAL_DRAG, safeDt);
  // For very small dt, pow approaches 1 (no drag); use linear fallback
  const hDrag = safeDt < 1 / 120
    ? 1 - WATER_HORIZONTAL_DRAG * safeDt
    : hDragFactor;
  velX.x *= hDrag;
  velX.z *= hDrag;

  // --- Horizontal swim acceleration ---
  if (input.moveX !== 0 || input.moveZ !== 0) {
    velX.x += input.moveX * SWIM_ACCELERATION * safeDt;
    velX.z += input.moveZ * SWIM_ACCELERATION * safeDt;
  }

  // --- Cap horizontal speed ---
  const hSpeed = Math.sqrt(velX.x * velX.x + velX.z * velX.z);
  if (hSpeed > SWIM_MAX_SPEED) {
    const scale = SWIM_MAX_SPEED / hSpeed;
    velX.x *= scale;
    velX.z *= scale;
  }

  // --- Vertical drag ---
  const vDragFactor = Math.pow(1 - WATER_VERTICAL_DRAG, safeDt);
  const vDrag = safeDt < 1 / 120
    ? 1 - WATER_VERTICAL_DRAG * safeDt
    : vDragFactor;
  velX.y *= vDrag;

  // --- Swim up / down ---
  // Use `canUseSwimControls` instead of `isSwimming` so that a player
  // standing on the sea floor can hold Space and rise into the water column.
  if (input.jumpHeld && waterState.canUseSwimControls) {
    velX.y += SWIM_UP_VELOCITY * safeDt;
  }
  // Crouch held → swim downward (only when submerged enough to use controls)
  if (input.crouchHeld && waterState.canUseSwimControls) {
    velX.y -= SWIM_DOWN_VELOCITY * safeDt;
  }

  // --- Cap vertical speed ---
  if (velX.y > SWIM_MAX_VERTICAL_SPEED) {
    velX.y = SWIM_MAX_VERTICAL_SPEED;
  }
  if (velX.y < -SWIM_MAX_VERTICAL_SPEED * 0.75) {
    velX.y = -SWIM_MAX_VERTICAL_SPEED * 0.75;
  }
}

/**
 * Compute the effective gravity for a given water state.
 * Callers should use this value instead of the player's default gravity.
 */
export function getEffectiveGravity(
  defaultGravity: number,
  waterState: WaterState
): number {
  // Use bodyInWater for reduced gravity so the player can swim up
  // from the pool floor even while grounded.
  return waterState.bodyInWater ? WATER_GRAVITY : defaultGravity;
}

/**
 * Compute whether the player can perform a land jump.
 * Land jump requires: grounded, not in water.
 */
export function canLandJump(isGrounded: boolean, bodyInWater: boolean): boolean {
  return isGrounded && !bodyInWater;
}

/**
 * Compute whether the player can use land sprint.
 * Sprint is disabled whenever the body is in water.
 */
export function canSprint(isGrounded: boolean, bodyInWater: boolean): boolean {
  return isGrounded && !bodyInWater;
}
export function getWaterSpeedMultiplier(waterState: WaterState): number {
  if (waterState.isSwimming) return 1.0; // speed handled by swim physics
  if (waterState.feetInWater) return WADE_SPEED_MULTIPLIER;
  return 1.0;
}
