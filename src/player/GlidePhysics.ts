/**
 * Glide physics for elytra-style flight.
 *
 * Pure functions testable without a browser.
 */

// =========================================================================
// Physics constants
// =========================================================================

/** Gravity applied while gliding (m/s²) — very slow fall */
export const GLIDE_GRAVITY = 2.0;

/** Base forward speed when gliding normally (m/s) */
export const GLIDE_FORWARD_SPEED = 8.0;

/** How fast pitch affects dive/climb */
export const GLIDE_PITCH_POWER = 6.0;

/** Turn rate (radians/sec) */
export const GLIDE_TURN_SPEED = 2.0;

/** Maximum dive speed when looking down */
export const GLIDE_DIVE_SPEED = 15.0;

/** Minimum speed before stall */
export const GLIDE_MIN_SPEED = 3.0;

/** Absolute maximum glide speed */
export const GLIDE_MAX_SPEED = 20.0;

/** Minimum speed before glide is usable */
export const GLIDE_ACTIVATE_MIN_SPEED = 1.0;

/** Boost velocity from firework rocket */
export const ROCKET_BOOST = 15.0;

/** Rocket cooldown in seconds */
export const ROCKET_COOLDOWN = 0.5;

// =========================================================================
// Activation
// =========================================================================

/** Can the player activate gliding right now? */
export function canActivateGlide(
  isGrounded: boolean,
  gliderEquipped: boolean,
  bodyInWater: boolean,
  bodyInLava: boolean,
  isGliding: boolean
): boolean {
  if (isGliding) return false; // already gliding
  if (isGrounded) return false;
  if (!gliderEquipped) return false;
  if (bodyInWater) return false; // swimming takes priority
  if (bodyInLava) return false; // lava takes priority
  return true;
}

/** Should gliding stop? */
export function shouldStopGlide(
  isGrounded: boolean,
  bodyInWater: boolean,
  bodyInLava: boolean,
  isGliding: boolean
): boolean {
  if (!isGliding) return false;
  if (isGrounded) return true;
  if (bodyInWater) return true;
  if (bodyInLava) return true;
  return false;
}

// =========================================================================
// Physics application
// =========================================================================

export interface GlideState {
  isGliding: boolean;
  glideSpeed: number;
}

/**
 * Apply glide physics to the player velocity.
 *
 * @param vel        velocity to modify (in-place)
 * @param state      mutable glide state
 * @param lookDir    normalized player look direction
 * @param dt         delta time
 */
/** Stall threshold pitch (radians) — above this, stall warning */
export const GLIDE_STALL_PITCH = 0.5;

export function applyGlidePhysics(
  vel: { x: number; y: number; z: number },
  state: GlideState,
  lookDir: { x: number; y: number; z: number },
  dt: number
): void {
  const safeDt = Math.min(dt, 0.1);

  // Pitch: how much the player is looking up/down
  const pitch = Math.asin(Math.max(-1, Math.min(1, lookDir.y)));

  // Forward component from look direction
  const forwardX = lookDir.x;
  const forwardZ = lookDir.z;
  const hLook = Math.sqrt(forwardX * forwardX + forwardZ * forwardZ);

  // Vertical velocity from pitch
  vel.y = pitch * GLIDE_PITCH_POWER;

  // Forward velocity: dive adds speed, climb loses speed
  const speedChange = -pitch * GLIDE_PITCH_POWER * 1.5;
  state.glideSpeed += speedChange * safeDt;

  // Stall: if speed drops below minimum AND pitch is too high, descend
  const isStalling = state.glideSpeed <= GLIDE_MIN_SPEED + 0.5 && pitch > GLIDE_STALL_PITCH;
  if (isStalling) {
    vel.y -= 8 * safeDt; // stall descent
    state.glideSpeed = GLIDE_MIN_SPEED; // stall recovery floor
  }

  // Clamp speed
  if (state.glideSpeed < GLIDE_MIN_SPEED) state.glideSpeed = GLIDE_MIN_SPEED;
  if (state.glideSpeed > GLIDE_MAX_SPEED) state.glideSpeed = GLIDE_MAX_SPEED;

  // Apply forward velocity
  if (hLook > 0.001) {
    vel.x = (forwardX / hLook) * state.glideSpeed;
    vel.z = (forwardZ / hLook) * state.glideSpeed;
  }

  // Apply gravity (very reduced)
  vel.y -= GLIDE_GRAVITY * safeDt;
}

/**
 * Apply a firework rocket boost while gliding.
 */
export function applyRocketBoost(
  vel: { x: number; y: number; z: number },
  state: GlideState,
  lookDir: { x: number; y: number; z: number }
): void {
  // Boost in look direction
  vel.x += lookDir.x * ROCKET_BOOST;
  vel.y += lookDir.y * ROCKET_BOOST;
  vel.z += lookDir.z * ROCKET_BOOST;

  state.glideSpeed = Math.min(GLIDE_MAX_SPEED, state.glideSpeed + ROCKET_BOOST);

  // Clamp velocity magnitude
  const speed = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
  if (speed > GLIDE_MAX_SPEED) {
    const scale = GLIDE_MAX_SPEED / speed;
    vel.x *= scale;
    vel.y *= scale;
    vel.z *= scale;
  }
}
