import * as THREE from 'three';
import { Entity } from './Entity';

export enum AIState {
  Idle = 'idle',
  Wander = 'wander',
  Flee = 'flee',
  Pursue = 'pursue',
  Attack = 'attack',
  Hurt = 'hurt',
  Dead = 'dead',
}

export interface AIConfig {
  speed: number;
  fleeSpeedMultiplier: number;
  sightRange: number;
  attackRange: number;
  attackCooldown: number;
  attackDamage: number;
  wanderInterval: number;
  fleeDistance: number;
  /** If true, entity will avoid water by jumping out */
  avoidWater: boolean;
  /** If true, entity can swim (aquatic mobs) */
  canSwim: boolean;
  /** If true, takes burn damage from lava */
  takesLavaDamage: boolean;
}

const DEFAULT_AI_CONFIG: AIConfig = {
  speed: 1.5,
  fleeSpeedMultiplier: 1.5,
  sightRange: 12,
  attackRange: 1.8,
  attackCooldown: 1.0,
  attackDamage: 3,
  wanderInterval: 2,
  fleeDistance: 8,
  avoidWater: true,
  canSwim: false,
  takesLavaDamage: true,
};

export class AIController {
  public state: AIState = AIState.Idle;
  public config: AIConfig;
  private wanderTimer: number = 0;
  private wanderDirection: THREE.Vector3 = new THREE.Vector3();
  private attackTimer: number = 0;
  private hurtTimer: number = 0;
  private loseTargetTimer: number = 0;
  private lastPlayerPos: THREE.Vector3 = new THREE.Vector3();

  constructor(config: Partial<AIConfig> = {}) {
    this.config = { ...DEFAULT_AI_CONFIG, ...config };
    this.pickWanderDirection();
  }

  private pickWanderDirection(): void {
    const angle = Math.random() * Math.PI * 2;
    this.wanderDirection.set(Math.sin(angle), 0, Math.cos(angle));
  }

  /** Main AI tick — returns desired velocity and whether entity should attack */
  tick(
    dt: number,
    entity: Entity,
    playerPosition: THREE.Vector3
  ): { desiredVelX: number; desiredVelZ: number; shouldJump: boolean; shouldAttack: boolean } {
    if (entity.state.dead) {
      this.state = AIState.Dead;
      return { desiredVelX: 0, desiredVelZ: 0, shouldJump: false, shouldAttack: false };
    }

    // Timers
    this.attackTimer = Math.max(0, this.attackTimer - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);

    const dist = entity.distanceTo(playerPosition);
    const toward = playerPosition.clone().sub(entity.state.position).normalize();
    const away = entity.state.position.clone().sub(playerPosition).normalize();

    // Default outputs
    let desiredVelX = 0;
    let desiredVelZ = 0;
    let shouldJump = false;
    let shouldAttack = false;

    // State transitions
    if (this.state === AIState.Hurt) {
      // Brief stun with knockback — let physics handle it
      if (this.hurtTimer <= 0) {
        this.state = AIState.Idle;
      } else {
        return { desiredVelX: 0, desiredVelZ: 0, shouldJump: false, shouldAttack: false };
      }
    }

    // Check for player proximity
    const canSeePlayer = dist < this.config.sightRange;

    if (dist < this.config.fleeDistance && this.config.fleeSpeedMultiplier > 0) {
      // Flee from player (passive mobs)
      this.state = AIState.Flee;
      this.loseTargetTimer = 3;
    } else if (canSeePlayer && this.loseTargetTimer <= 0) {
      // Pursue and attack (hostile mobs)
      if (this.config.attackRange > 0 && dist < this.config.attackRange) {
        this.state = AIState.Attack;
      } else {
        this.state = AIState.Pursue;
      }
      this.lastPlayerPos.copy(playerPosition);
    } else {
      // Wander / idle
      if (this.state === AIState.Pursue || this.state === AIState.Flee) {
        this.loseTargetTimer -= dt;
        if (this.loseTargetTimer <= 0) {
          this.state = AIState.Idle;
        }
      }
      if (this.state !== AIState.Flee && this.state !== AIState.Pursue) {
        this.wanderTimer -= dt;
        if (this.wanderTimer <= 0) {
          this.wanderTimer = this.config.wanderInterval + Math.random() * 2;
          this.pickWanderDirection();
          this.state = Math.random() < 0.7 ? AIState.Wander : AIState.Idle;
        }
      }
    }

    // Execute state
    switch (this.state) {
      case AIState.Flee:
        desiredVelX = away.x * this.config.speed * this.config.fleeSpeedMultiplier;
        desiredVelZ = away.z * this.config.speed * this.config.fleeSpeedMultiplier;
        break;

      case AIState.Pursue:
        desiredVelX = toward.x * this.config.speed;
        desiredVelZ = toward.z * this.config.speed;
        // Jump toward player if blocked and player is above
        if (entity.state.grounded && playerPosition.y > entity.state.position.y + 1) {
          if (Math.abs(toward.x) > 0.3 || Math.abs(toward.z) > 0.3) {
            shouldJump = true;
          }
        }
        break;

      case AIState.Attack:
        // Stay close, face player
        desiredVelX = toward.x * this.config.speed * 0.3;
        desiredVelZ = toward.z * this.config.speed * 0.3;
        if (this.attackTimer <= 0) {
          shouldAttack = true;
          this.attackTimer = this.config.attackCooldown;
        }
        break;

      case AIState.Wander:
        desiredVelX = this.wanderDirection.x * this.config.speed * 0.6;
        desiredVelZ = this.wanderDirection.z * this.config.speed * 0.6;
        break;

      case AIState.Idle:
        desiredVelX = 0;
        desiredVelZ = 0;
        break;
    }

    return { desiredVelX, desiredVelZ, shouldJump, shouldAttack };
  }

  /** Call when entity takes damage from any source */
  onHurt(): void {
    this.hurtTimer = 0.3;
    if (this.state !== AIState.Flee) {
      this.state = AIState.Hurt;
    }
  }

  /** Face toward a target position */
  static faceToward(entity: Entity, target: THREE.Vector3): void {
    const dir = target.clone().sub(entity.state.position);
    entity.state.yaw = Math.atan2(-dir.x, -dir.z);
    entity.mesh.rotation.y = entity.state.yaw;
  }
}
