import * as THREE from 'three';
import { ChunkManager } from '../world/ChunkManager';
import { PlayerController, PlayerState } from './PlayerController';
import { isSolid, BlockType } from '../world/BlockRegistry';
import { computeWaterState, applyWaterPhysics, getEffectiveGravity, canLandJump, getWaterSpeedMultiplier, canSprint, SWIM_UP_VELOCITY, WATER_EXIT_ASSIST_COOLDOWN } from './WaterPhysics';
import { computeLavaState, applyLavaPhysics, tickHazardDamage, createBurnState, getLavaGravityMultiplier, BurnState } from './HazardSystem';
import { DamageSystem, DamageSource } from './DamageSystem';

const STEP_HEIGHT = 0.6;
const PLAYER_WIDTH = 0.6;
const PLAYER_HEIGHT = 1.8;
const CROUCH_HEIGHT = 1.2;

/** Speed multiplier when crouching and grounded */
const CROUCH_SPEED_MULTIPLIER = 0.4;

/** Air-strafe acceleration (m/s²) applied while airborne toward input */
const AIR_STRAFE_ACCELERATION = 12.0;

/** Air friction (proportion of excess horizontal speed removed per second). */
const AIR_FRICTION = 4.0;

// =========================================================================
// Fall damage constants
// =========================================================================

/** Falls up to this distance (blocks) deal zero damage. */
export const SAFE_FALL_DISTANCE = 3.5;

/** Damage per full block beyond the safe threshold. */
export const FALL_DAMAGE_PER_BLOCK = 1.0;

/** Maximum fall damage from a single fall event. */
export const MAX_FALL_DAMAGE = 20;

/** Maximum tracked fall distance in blocks before clamping. */
export const MAX_FALL_TRACKING_DISTANCE = 30;

/** Water/reset: contact with fluid cancels fall tracking immediately. */
export const WATER_FALL_CANCEL = true;

// =========================================================================
// Glider impact constants
// =========================================================================

/** Speed above which glider terrain contact causes damage (m/s). */
export const IMPACT_DAMAGE_THRESHOLD = 8.0;

/** Maximum damage from a single glider impact. */
export const MAX_IMPACT_DAMAGE = 10;

/** Below this speed, downward glider landing is safe. */
export const SAFE_LANDING_SPEED = 3.0;

/** Minimum horizontal speed component for a wall-impact detection. */
export const MIN_HORIZONTAL_IMPACT = 2.0;

/** Per-substep displacement cap for glider movement (prevents tunnelling). */
export const GLIDER_SUBSTEP_DISTANCE = 0.4;

/** Maximum number of substeps per frame. */
export const MAX_GLIDER_SUBSTEPS = 20;

/** Result of a glider impact event. */
export interface ImpactInfo {
  hadImpact: boolean;
  impactSpeed: number;
  damage: number;
  isHorizontal: boolean;
  isDownward: boolean;
}

export class PlayerCollision {
  private chunkManager: ChunkManager;
  /** Centralized damage system with diagnostics. */
  public damageSystem: DamageSystem = new DamageSystem();

  /**
   * Height (Y position) where the current fall started.
   * Updated only when the player transitions from grounded to airborne.
   * Reset on: landing, water contact, respawn, teleport, gliding, world creation.
   */
  private fallStartY: number = 0;

  /** Highest Y reached during the current fall (for jumps that go up then down). */
  private fallPeakY: number = 0;

  /**
   * Set to true on the first frame the player is airborne after being grounded.
   * Reset on: landing, respawn, teleport, gliding, world creation.
   */
  private fallActive: boolean = false;

  /**
   * Prevents applying fall damage more than once per landing event.
   * A "landing event" spans the frame where grounded transitions false→true.
   * Reset at the start of each frame's fall check.
   */
  private damageAppliedOnLanding: boolean = false;

  /** Track whether player was grounded last frame (set at end of movePlayer). */
  private wasGrounded: boolean = false;

  /** Track whether player was swimming last frame for hysteresis */
  private wasSwimming: boolean = false;

  /** In-water detection (any water contact this frame — feet, body, head) */
  private inFluid: boolean = false;

  /** Previous frame's fallStartY value (to detect suspicious resets) */
  private lastFallStartY: number = 0;
  /** Burn state — persisted across frames */
  private burnState: BurnState = createBurnState();
  /** Invulnerability timer after hazard damage */
  private hazardInvulnTimer: number = 0;
  /** Impact cooldown timer (seconds) — prevents repeated impact damage from same collision */
  private impactCooldown: number = 0;
  /** Last frame velocity (used for glider impact detection) */
  private lastVelocity: THREE.Vector3 = new THREE.Vector3();

  /** Impact info for the current frame — consumed by Game.ts after update() */
  public lastImpact: ImpactInfo = { hadImpact: false, impactSpeed: 0, damage: 0, isHorizontal: false, isDownward: false };

  /** Damage taken this frame with source label — consumed by Game.ts */
  public lastDamageTaken: number = 0;
  public lastDamageSource: string = '';

  /** Set to true when water-exit assist fires this frame, skipping the jump handler */
  private waterExitTriggered: boolean = false;

  /** Cooldown timer for water-exit assist */
  private waterExitCooldown: number = 0;

  /** Edge-triggered jump: true on the first frame Space is pressed (not held). */
  private jumpJustPressed: boolean = false;
  /** Previous frame Space key state. */
  private spaceHeld: boolean = false;

  constructor(chunkManager: ChunkManager) {
    this.chunkManager = chunkManager;
  }

  private getBlock(x: number, y: number, z: number): number {
    return this.chunkManager.getBlock(
      Math.floor(x),
      Math.floor(y),
      Math.floor(z)
    );
  }

  private isSolidAt(x: number, y: number, z: number): boolean {
    const id = this.chunkManager.getBlock(x, y, z);
    return isSolid(id);
  }

  update(player: PlayerController, dt: number): void {
    const state = player.state;
    if (state.dead) return;

    // --- Compute water state ---
    const waterState = computeWaterState({
      chunkManager: this.chunkManager,
      positionX: state.position.x,
      positionY: state.position.y,
      positionZ: state.position.z,
      playerHeight: PLAYER_HEIGHT,
      eyeHeight: player.eyeHeight,
      halfWidth: PLAYER_WIDTH / 2,
      isGrounded: state.grounded,
      wasSwimming: this.wasSwimming,
    });

    // Update player state for external consumers (UI, camera effects)
    state.isSwimming = waterState.isSwimming;
    state.headUnderwater = waterState.headUnderwater;

    // Compute lava state for physics and effects
    const lavaState = computeLavaState({
      chunkManager: this.chunkManager,
      positionX: state.position.x,
      positionY: state.position.y,
      positionZ: state.position.z,
      playerHeight: PLAYER_HEIGHT,
      eyeHeight: player.eyeHeight,
      halfWidth: PLAYER_WIDTH / 2,
    });

    state.headInLava = lavaState.headInLava;
    state.isBurning = this.burnState.isBurning;
    this.wasSwimming = waterState.isSwimming;

    // --- Reset fall tracking when in water or lava ---
    // Contact with fluid cancels accumulated fall distance so the player
    // does not take fall damage when landing on the pool floor.
    const inFluid = waterState.bodyInWater || lavaState.bodyInLava;
    if (inFluid) {
      this.fallStartY = state.position.y;
      this.fallPeakY = state.position.y;
      this.fallActive = false;
    }
    this.inFluid = inFluid;

    // --- Cooldown decay ---
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);

    // --- Store velocity before physics for impact detection ---
    this.lastVelocity.copy(state.velocity);

    // --- Gliding: use substep collision to prevent tunnelling ---
    if (player.state.isGliding) {
      this.updateGliding(player, dt, waterState, lavaState);
      return;
    }

    // --- Normal (non-gliding) gravity ---
    const effectiveGravity = getEffectiveGravity(player.gravity, waterState);
    const lavaGravMult = getLavaGravityMultiplier(lavaState);

    // Creative flight replaces gravity with direct flight control
    const isFlying = state.flying;
    if (isFlying) {
      // Flight: direct velocity control (independent of grounded logic below)
      state.grounded = false;
      const flightSpeed = 10.0;
      // Input direction for flight
      const fInput = player.getInputDirection();
      const fFwd = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw)).normalize();
      const fRgt = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw)).normalize();
      const fDirX = fFwd.x * fInput.z + fRgt.x * fInput.x;
      const fDirZ = fFwd.z * fInput.z + fRgt.z * fInput.x;
      const fWish = new THREE.Vector3(fDirX, 0, fDirZ);
      if (fWish.length() > 0) fWish.normalize();
      state.velocity.x = fWish.x * flightSpeed;
      state.velocity.z = fWish.z * flightSpeed;
      if (player.isKeyDown('Space')) {
        state.velocity.y = flightSpeed;
      } else if (player.isCrouchPressed()) {
        state.velocity.y = -flightSpeed;
      } else {
        state.velocity.y = 0;
      }
      this.fallStartY = state.position.y;
      this.fallPeakY = state.position.y;
      this.fallActive = false;
    } else {
      state.velocity.y -= effectiveGravity * lavaGravMult * dt;
    }

    // --- Clamp fall speed ---
    if (state.velocity.y < -40) state.velocity.y = -40;

    // --- Speed multiplier (wading) ---
    const speedMult = getWaterSpeedMultiplier(waterState);

    // Sprint — disabled when body is in water (including standing on sea floor)
    const isSprinting = canSprint(state.grounded, waterState.bodyInWater) && player.isSprintPressed();

    // Crouch — grounded speed reduction, with ledge prevention
    const isCrouching = state.grounded && player.isCrouchPressed() && !waterState.bodyInWater;
    const crouchMult = isCrouching ? CROUCH_SPEED_MULTIPLIER : 1.0;
    state.crouching = isCrouching;

    const speed = player.speed * (isSprinting ? player.sprintMultiplier : 1.0) * speedMult * crouchMult;

    // Get input direction
    const inputDir = player.getInputDirection();

    // Calculate horizontal movement in world space
    const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw)).normalize();
    const right = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw)).normalize();

    const wishDirX = forward.x * inputDir.z + right.x * inputDir.x;
    const wishDirZ = forward.z * inputDir.z + right.z * inputDir.x;
    const wishDir = new THREE.Vector3(wishDirX, 0, wishDirZ);
    if (wishDir.length() > 0) wishDir.normalize();

    // --- Edge-triggered jump detection ---
    const spaceDown = player.isKeyDown('Space');
    this.jumpJustPressed = spaceDown && !this.spaceHeld;
    this.spaceHeld = spaceDown;

    if (state.grounded) {
      // Grounded: instant velocity set (responsive on ground)
      state.velocity.x = wishDir.x * speed;
      state.velocity.z = wishDir.z * speed;
    } else {
      // Air strafe: accelerate toward wish direction, capped at speed
      const currentHSpeed = Math.sqrt(state.velocity.x * state.velocity.x + state.velocity.z * state.velocity.z);
      if (wishDir.length() > 0.01 && currentHSpeed < speed) {
        state.velocity.x += wishDir.x * AIR_STRAFE_ACCELERATION * dt;
        state.velocity.z += wishDir.z * AIR_STRAFE_ACCELERATION * dt;
        const newHSpeed = Math.sqrt(state.velocity.x * state.velocity.x + state.velocity.z * state.velocity.z);
        if (newHSpeed > speed) {
          const scale = speed / newHSpeed;
          state.velocity.x *= scale;
          state.velocity.z *= scale;
        }
      }
      // Air friction: slow down if no input and moving faster than ground speed
      if (wishDir.length() <= 0.01 && currentHSpeed > 0) {
        const friction = AIR_FRICTION * dt;
        const curHSpeed = Math.sqrt(state.velocity.x * state.velocity.x + state.velocity.z * state.velocity.z);
        if (curHSpeed > 0) {
          const newHSpeed = Math.max(0, curHSpeed - friction);
          const scale = newHSpeed / curHSpeed;
          state.velocity.x *= scale;
          state.velocity.z *= scale;
        }
      }
    }

    // --- Water-exit assist (BEFORE jump handler, so grounded is still valid) ---
    // Detects when the player is grounded in water, holding Space, moving toward a
    // one-block-high solid shoreline, and applies an upward+forward impulse.
    this.waterExitTriggered = false;
    if (waterState.bodyInWater && state.grounded && player.isKeyDown('Space') && inputDir.length() > 0.1 && !lavaState.bodyInLava) {
      // Recompute move direction (same as above)
      const mDir = new THREE.Vector3()
        .addScaledVector(forward, inputDir.z)
        .addScaledVector(right, inputDir.x);
      if (mDir.length() > 0.1) mDir.normalize();

      // Probe: one block ahead in move direction
      const testX = Math.floor(state.position.x + mDir.x * 0.6);
      const testZ = Math.floor(state.position.z + mDir.z * 0.6);
      const feetFloor = Math.floor(state.position.y);

      // Valid exit: solid block one level above feet (the shore landing spot)
      // with clear headroom at feet+2.
      const shoreBlock = this.getBlock(testX, feetFloor + 1, testZ);
      const headClear = this.getBlock(testX, feetFloor + 2, testZ);

      if (isSolid(shoreBlock) && headClear === BlockType.AIR && this.waterExitCooldown <= 0) {
        state.velocity.y = SWIM_UP_VELOCITY;
        state.velocity.x += mDir.x * 2;
        state.velocity.z += mDir.z * 2;
        state.grounded = false;
        this.waterExitCooldown = WATER_EXIT_ASSIST_COOLDOWN;
        this.waterExitTriggered = true;
      }
    }

    // --- Jump (edge-triggered: only on the press, not every frame Space is held) ---
    if (this.jumpJustPressed) {
      if (this.waterExitTriggered) {
        // Exit assist already applied velocity this frame — skip jump/swim-up
      } else if (canLandJump(state.grounded, waterState.bodyInWater)) {
        const hSpeed = Math.sqrt(state.velocity.x * state.velocity.x + state.velocity.z * state.velocity.z);
        state.velocity.y = player.jumpForce;
        state.grounded = false;
        if (!isSprinting && hSpeed < speed) {
          const wishLen = wishDir.length();
          if (wishLen > 0.01) {
            const targetSpeed = Math.max(hSpeed, speed * 0.5);
            state.velocity.x = wishDir.x * targetSpeed;
            state.velocity.z = wishDir.z * targetSpeed;
          }
        }
      } else if (waterState.bodyInWater && state.grounded) {
        state.velocity.y = SWIM_UP_VELOCITY;
        state.grounded = false;
      }
    }

    // Space-while-in-water swim-up (same as gravity buoyancy from water physics)
    // The jumpJustPressed handles the direct impulse; water physics apply buoyancy.

    // --- Apply water physics to velocity ---
    if (waterState.bodyInWater) {
      const isSwimUp = player.isKeyDown('Space') && waterState.canUseSwimControls;
      const isSwimDown = player.isCrouchPressed() && waterState.canUseSwimControls;
      applyWaterPhysics(
        state.velocity,
        waterState,
        {
          jumpHeld: isSwimUp,
          crouchHeld: isSwimDown,
          moveX: wishDir.x * speed,
          moveZ: wishDir.z * speed,
        },
        dt
      );
    }

    // --- Apply lava physics ---
    if (lavaState.bodyInLava) {
      const isJumpInLava = this.jumpJustPressed;
      applyLavaPhysics(state.velocity, lavaState, isJumpInLava, dt);
    }

    // --- Hazard damage ticks (lava, fire, drowning)---
    // Creative/flying mode: no hazard damage
    if (!state.flying) {
      const damageResult = tickHazardDamage(
      this.burnState, lavaState, waterState.bodyInWater, dt, this.hazardInvulnTimer
    );
    this.hazardInvulnTimer = damageResult.newInvulnTimer;
    if (damageResult.damage > 0) {
      const source = lavaState.headInLava ? DamageSource.Lava : DamageSource.Fire;
      const result = this.damageSystem.takeDamage(
        player.state.health,
        damageResult.damage,
        source,
        {
          position: state.position,
          velocity: state.velocity,
          grounded: state.grounded,
          inWater: waterState.bodyInWater,
          inLava: lavaState.bodyInLava,
          fallDistance: this.fallActive ? Math.max(0, (this.fallPeakY || this.fallStartY) - state.position.y) : 0,
          verticalDrop: 0,
          suffocating: false,
          worldChunk: `${Math.floor(state.position.x / 16)},${Math.floor(state.position.z / 16)}`,
        },
      );
      player.state.health = result.health;
      this.lastDamageTaken = damageResult.damage;
      this.lastDamageSource = lavaState.headInLava ? 'lava' : 'burning';
      if (result.dead) {
        player.state.health = 0;
        player.state.dead = true;
      }
    }
    } // end !state.flying hazard check

    // Update player state for external consumers (UI, camera effects)
    state.isSwimming = waterState.isSwimming;
    state.headUnderwater = waterState.headUnderwater;
    this.wasSwimming = waterState.isSwimming;

    // Apply velocity in steps
    this.movePlayer(state, dt);

    this.waterExitCooldown = Math.max(0, this.waterExitCooldown - dt);

    // --- Fall out of world (void) ---
    if (state.position.y < -30) {
      // Kill the player with void damage
      if (state.health > 0) {
        const result = this.damageSystem.takeDamage(
          state.health, 20, DamageSource.Void,
          {
            position: state.position,
            velocity: state.velocity,
            grounded: false,
            inWater: false, inLava: false,
            fallDistance: 0, verticalDrop: 0,
            suffocating: false,
            worldChunk: `${Math.floor(state.position.x / 16)},${Math.floor(state.position.z / 16)}`,
          },
        );
        state.health = result.health;
        this.lastDamageTaken = 20;
        this.lastDamageSource = 'void';
        if (result.dead) {
          state.health = 0;
          state.dead = true;
        }
      }
      state.position.y = 80;
      state.velocity.set(0, 0, 0);
      this.resetFallTracking(80);
    }
  }

  /**
   * Gliding update with substep collision to prevent tunnelling.
   * Only called when player.state.isGliding is true.
   */
  private updateGliding(
    player: PlayerController,
    dt: number,
    waterState: ReturnType<typeof computeWaterState>,
    lavaState: ReturnType<typeof computeLavaState>
  ): void {
    const state = player.state;

    // Hazard damage ticks (water fire-out, lava burn)
    const damageResult = tickHazardDamage(
      this.burnState, lavaState, waterState.bodyInWater, dt, this.hazardInvulnTimer
    );
    this.hazardInvulnTimer = damageResult.newInvulnTimer;
    if (damageResult.damage > 0) {
      player.state.health -= damageResult.damage;
      this.lastDamageTaken = damageResult.damage;
      this.lastDamageSource = lavaState.headInLava ? 'lava' : 'burning';
      if (player.state.health <= 0) {
        player.state.health = 0;
        player.state.dead = true;
      }
    }

    state.isSwimming = waterState.isSwimming;
    state.headUnderwater = waterState.headUnderwater;
    this.wasSwimming = waterState.isSwimming;

    // Reset impact info for this frame
    this.lastImpact = { hadImpact: false, impactSpeed: 0, damage: 0, isHorizontal: false, isDownward: false };

    // Compute displacement for the frame
    const dx = state.velocity.x * dt;
    const dy = state.velocity.y * dt;
    const dz = state.velocity.z * dt;
    const totalDist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    // If barely moving, single step
    if (totalDist < GLIDER_SUBSTEP_DISTANCE) {
      this.movePlayer(state, dt);
      return;
    }

    // Substep: divide displacement into safe chunks
    const substeps = Math.min(Math.ceil(totalDist / GLIDER_SUBSTEP_DISTANCE), MAX_GLIDER_SUBSTEPS);
    const sdt = dt / substeps;
    const svx = state.velocity.x;
    const svy = state.velocity.y;
    const svz = state.velocity.z;

    let hitSomething = false;

    for (let step = 0; step < substeps; step++) {
      // Set substep velocity
      state.velocity.set(svx, svy, svz);

      // Normal non-gliding gravity per substep (reduced — glider gravity already set by GlidePhysics)
      state.velocity.y -= 2.0 * sdt;

      // X substep
      state.position.x += state.velocity.x * sdt;
      if (this.checkCollisionX(state, PLAYER_WIDTH / 2)) {
        state.position.x -= state.velocity.x * sdt;
        state.velocity.x = 0;
        if (!hitSomething) this.onGliderCollision(player, svx, svy, svz, true, false, false);
        hitSomething = true;
      }

      // Y substep
      state.position.y += state.velocity.y * sdt;
      if (this.checkCollisionY(state, PLAYER_WIDTH / 2)) {
        if (state.velocity.y < 0) {
          state.grounded = true;
          if (!hitSomething) this.onGliderCollision(player, svx, svy, svz, false, true, false);
        } else {
          // Ceiling hit
          if (!hitSomething) this.onGliderCollision(player, svx, svy, svz, false, false, true);
        }
        state.position.y -= state.velocity.y * sdt;
        state.velocity.y = 0;
        hitSomething = true;
      }

      // Z substep
      state.position.z += state.velocity.z * sdt;
      if (this.checkCollisionZ(state, PLAYER_WIDTH / 2)) {
        state.position.z -= state.velocity.z * sdt;
        state.velocity.z = 0;
        if (!hitSomething) this.onGliderCollision(player, svx, svy, svz, true, false, false);
        hitSomething = true;
      }

      // Step handling per substep
      const movingHorizontally = Math.abs(state.velocity.x) > 0.01 || Math.abs(state.velocity.z) > 0.01;
      if (state.grounded && movingHorizontally && !hitSomething) {
        state.position.y += STEP_HEIGHT;
        if (!this.checkCollisionY(state, PLAYER_WIDTH / 2)) {
          state.position.x += state.velocity.x * sdt;
          state.position.z += state.velocity.z * sdt;
          if (this.checkCollisionX(state, PLAYER_WIDTH / 2) || this.checkCollisionZ(state, PLAYER_WIDTH / 2)) {
            state.position.x -= state.velocity.x * sdt;
            state.position.z -= state.velocity.z * sdt;
          }
        }
        state.position.y -= STEP_HEIGHT;
      }

      if (hitSomething) break;
    }

    // Fall out of world check
    if (state.position.y < -30) {
      if (state.health > 0) {
        const voidResult = this.damageSystem.takeDamage(
          state.health, 20, DamageSource.Void,
          {
            position: state.position,
            velocity: state.velocity,
            grounded: false, inWater: false, inLava: false,
            fallDistance: 0, verticalDrop: 0,
            suffocating: false,
            worldChunk: `${Math.floor(state.position.x / 16)},${Math.floor(state.position.z / 16)}`,
          },
        );
        state.health = voidResult.health;
        if (voidResult.dead) {
          state.health = 0;
          state.dead = true;
        }
      }
      state.position.y = 80;
      state.velocity.set(0, 0, 0);
    }
  }

  /**
   * Handle a glider collision with terrain.
   * Computes impact damage, updates player state, and records ImpactInfo.
   */
  private onGliderCollision(
    player: PlayerController,
    svx: number, svy: number, svz: number,
    isHorizontal: boolean, isDownward: boolean, isCeiling: boolean
  ): void {
    if (this.impactCooldown > 0) return;

    const state = player.state;
    const hSpeed = Math.sqrt(svx * svx + svz * svz);
    const vSpeed = Math.abs(svy);
    const speed = Math.sqrt(svx * svx + svy * svy + svz * svz);

    // Ceiling impact at any speed — no damage, end gliding
    if (isCeiling) {
      state.isGliding = false;
      this.impactCooldown = 0.5;
      return;
    }

    // Safe downward landing
    if (isDownward && vSpeed <= SAFE_LANDING_SPEED && hSpeed <= IMPACT_DAMAGE_THRESHOLD) {
      state.isGliding = false;
      this.impactCooldown = 0.5;
      return;
    }

    // Below damage threshold — no damage, end gliding
    if (speed < IMPACT_DAMAGE_THRESHOLD) {
      state.isGliding = false;
      this.impactCooldown = 0.3;
      return;
    }

    // Compute damage proportional to speed above threshold
    const excessSpeed = speed - IMPACT_DAMAGE_THRESHOLD;
    const damage = Math.min(Math.floor(excessSpeed / 2) + 1, MAX_IMPACT_DAMAGE);

    // Apply damage
    state.health -= damage;
    if (state.health <= 0) {
      state.health = 0;
      state.dead = true;
    }

    // End gliding
    state.isGliding = false;

    // Record impact for feedback
    this.lastImpact = { hadImpact: true, impactSpeed: speed, damage, isHorizontal: isHorizontal || hSpeed > MIN_HORIZONTAL_IMPACT, isDownward };

    // Impact cooldown prevents repeated damage
    this.impactCooldown = 1.0;
  }

  /** Reset fall tracking — call on respawn, teleport, gliding start, world creation. */
  resetFallTracking(positionY: number): void {
    this.fallStartY = positionY;
    this.fallPeakY = positionY;
    this.fallActive = false;
    this.damageAppliedOnLanding = false;
    this.wasGrounded = false;
    this.lastFallStartY = positionY;
    this.inFluid = false;
  }

  private movePlayer(state: PlayerState, dt: number): void {
    const halfW = PLAYER_WIDTH / 2;

    // --- Fall tracking: detect transition from grounded to airborne ---
    // Covers both jump-initiated falls (state.grounded already false from jump handler)
    // and walk-off-edge / digging falls (state.grounded still true from prior frame).
    this.damageAppliedOnLanding = false;

    // If the player was grounded last frame but now has downward velocity,
    // they've started a fall (or just jumped and are now descending).
    // For jumps: the jump handler sets state.grounded=false before movePlayer.
    // For walk-off-edge: state.grounded is still true but wasGrounded is true.
    const startingFall = (this.wasGrounded && state.velocity.y <= 0) ||
                         (state.grounded === false && this.wasGrounded);
    if (startingFall && !this.fallActive) {
      this.fallStartY = state.position.y;
      this.fallPeakY = state.position.y;
      this.fallActive = true;
    }

    // Track the highest Y reached during the fall (jumps go up first).
    // If the player is moving upward (jumping), the peak will be the apex.
    if (this.fallActive && state.position.y > this.fallPeakY) {
      this.fallPeakY = state.position.y;
    }

    // Y axis — resolved first so vertical movement (water exit, step-up)
    // completes before horizontal collision checks
    state.position.y += state.velocity.y * dt;
    if (this.checkCollisionY(state, halfW)) {
      if (state.velocity.y < 0) {
        // Landing — compute fall damage once
        if (!state.grounded && !this.damageAppliedOnLanding) {
          this.damageAppliedOnLanding = true;
          let fallDistance = this.fallStartY - state.position.y;

          // If the player went upward (jump), use the peak height instead
          if (this.fallPeakY > this.fallStartY) {
            fallDistance = this.fallPeakY - state.position.y;
          }

          // Cap at sanity limit
          if (fallDistance > MAX_FALL_TRACKING_DISTANCE) {
            fallDistance = MAX_FALL_TRACKING_DISTANCE;
          }

          // Glitch detection: if the per-frame drop is most of the total
          // fall, it's likely a collision-correction surge, not a real fall
          const frameFall = Math.abs(state.position.y - this.lastFallStartY);
          if (fallDistance > 5 && frameFall > fallDistance * 0.8) {
            fallDistance = 0;
          }

          // Fluid landing cancels fall damage
          if (this.inFluid) {
            fallDistance = 0;
          }

          if (fallDistance > SAFE_FALL_DISTANCE) {
            const excess = fallDistance - SAFE_FALL_DISTANCE;
            const damage = Math.min(
              Math.floor(excess * FALL_DAMAGE_PER_BLOCK),
              MAX_FALL_DAMAGE
            );
            if (damage > 0) {
              const result = this.damageSystem.takeDamage(
                state.health,
                damage,
                DamageSource.Fall,
                {
                  position: state.position,
                  velocity: state.velocity,
                  grounded: state.grounded,
                  inWater: this.inFluid,
                  inLava: false,
                  fallDistance,
                  verticalDrop: fallDistance,
                  suffocating: false,
                  worldChunk: `${Math.floor(state.position.x / 16)},${Math.floor(state.position.z / 16)}`,
                },
              );
              state.health = result.health;
              this.lastDamageTaken = damage;
              this.lastDamageSource = 'fall';
              if (result.dead) {
                state.health = 0;
                state.dead = true;
              }
            }
          }
        }
        state.grounded = true;
        // Landing ends the fall — reset tracking
        this.fallActive = false;
      }
      state.position.y -= state.velocity.y * dt;
      state.velocity.y = 0;
    } else {
      state.grounded = false;
    }
    // Track last Y for suspicious-fall detection next frame
    this.lastFallStartY = state.position.y;
    this.wasGrounded = state.grounded;

    // X axis
    state.position.x += state.velocity.x * dt;
    if (this.checkCollisionX(state, halfW)) {
      state.position.x -= state.velocity.x * dt;
      state.velocity.x = 0;
    }

    // Z axis
    state.position.z += state.velocity.z * dt;
    if (this.checkCollisionZ(state, halfW)) {
      state.position.z -= state.velocity.z * dt;
      state.velocity.z = 0;
    }

    // Step handling (with crouch ledge prevention)
    const movingHorizontally = Math.abs(state.velocity.x) > 0.01 || Math.abs(state.velocity.z) > 0.01;
    if (state.grounded && movingHorizontally && state.crouching) {
      // Crouch ledge prevention: check if the block ahead of the player's feet
      // has no solid support. If so, stop horizontal movement.
      const stepDirX = state.velocity.x > 0 ? 1 : -1;
      const stepDirZ = state.velocity.z > 0 ? 1 : -1;
      const probeBlock = this.getBlock(
        Math.floor(state.position.x + stepDirX * halfW * 1.5),
        Math.floor(state.position.y - 0.1),
        Math.floor(state.position.z + stepDirZ * halfW * 1.5)
      );
      if (!isSolid(probeBlock)) {
        // Ledge ahead — prevent horizontal motion
        state.position.x -= state.velocity.x * dt;
        state.position.z -= state.velocity.z * dt;
        state.velocity.x = 0;
        state.velocity.z = 0;
      }
    }
    if (state.grounded && movingHorizontally) {
      state.position.y += STEP_HEIGHT;
      if (!this.checkCollisionY(state, halfW)) {
        state.position.x += state.velocity.x * dt;
        state.position.z += state.velocity.z * dt;
        if (this.checkCollisionX(state, halfW) || this.checkCollisionZ(state, halfW)) {
          state.position.x -= state.velocity.x * dt;
          state.position.z -= state.velocity.z * dt;
        }
      }
      state.position.y -= STEP_HEIGHT;
    }

    // Water-exit step: when exit assist is active, try a full-block step up
    // onto the shore so the player can climb out of water onto a one-block shore.
    if (this.waterExitTriggered && movingHorizontally && !state.grounded) {
      const exitStep = 1.2;
      state.position.y += exitStep;
      if (!this.checkCollisionY(state, halfW)) {
        const savedX = state.position.x;
        const savedZ = state.position.z;
        state.position.x += state.velocity.x * dt;
        state.position.z += state.velocity.z * dt;
        if (this.checkCollisionX(state, halfW) || this.checkCollisionZ(state, halfW)) {
          state.position.x = savedX;
          state.position.z = savedZ;
          state.position.y -= exitStep;
        }
        // Success: player kept at raised position, grounded by Y collision on next frame
      } else {
        state.position.y -= exitStep;
      }
    }

    // Fall out of world
    if (state.position.y < -30) {
      if (state.health > 0) {
        const voidResult = this.damageSystem.takeDamage(
          state.health, 20, DamageSource.Void,
          {
            position: state.position,
            velocity: state.velocity,
            grounded: false, inWater: false, inLava: false,
            fallDistance: 0, verticalDrop: 0,
            suffocating: false,
            worldChunk: `${Math.floor(state.position.x / 16)},${Math.floor(state.position.z / 16)}`,
          },
        );
        state.health = voidResult.health;
        if (voidResult.dead) {
          state.health = 0;
          state.dead = true;
        }
      }
      state.position.y = 80;
      state.velocity.set(0, 0, 0);
      this.resetFallTracking(80);
    }
  }

  private checkCollisionX(state: PlayerState, halfW: number): boolean {
    const dir = Math.sign(state.velocity.x);
    for (let dy = state.position.y; dy <= state.position.y + PLAYER_HEIGHT; dy += 0.6) {
      for (let dz = -halfW; dz <= halfW; dz += halfW) {
        const bx = Math.floor(state.position.x + dir * halfW);
        const by = Math.floor(dy);
        const bz = Math.floor(state.position.z + dz);
        if (this.isSolidAt(bx, by, bz)) return true;
      }
    }
    return false;
  }

  private checkCollisionY(state: PlayerState, halfW: number): boolean {
    const checkY = state.velocity.y > 0
      ? Math.floor(state.position.y + PLAYER_HEIGHT)
      : Math.floor(state.position.y);
    for (let dx = -halfW; dx <= halfW; dx += halfW) {
      for (let dz = -halfW; dz <= halfW; dz += halfW) {
        const bx = Math.floor(state.position.x + dx);
        const bz = Math.floor(state.position.z + dz);
        if (this.isSolidAt(bx, checkY, bz)) return true;
      }
    }
    return false;
  }

  private checkCollisionZ(state: PlayerState, halfW: number): boolean {
    const dir = Math.sign(state.velocity.z);
    for (let dy = state.position.y; dy <= state.position.y + PLAYER_HEIGHT; dy += 0.6) {
      for (let dx = -halfW; dx <= halfW; dx += halfW) {
        const bx = Math.floor(state.position.x + dx);
        const by = Math.floor(dy);
        const bz = Math.floor(state.position.z + dir * halfW);
        if (this.isSolidAt(bx, by, bz)) return true;
      }
    }
    return false;
  }
}
