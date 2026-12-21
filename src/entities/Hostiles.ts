import * as THREE from 'three';
import { Entity } from './Entity';
import { AIController } from './AIController';
import { ChunkManager } from '../world/ChunkManager';
import { BlockType } from '../world/BlockRegistry';

// =========================================================================
// Shared hostile base
// =========================================================================

abstract class HostileEntity extends Entity {
  public ai: AIController;
  public entityType: string;
  public drops: { itemId: number; count: [number, number] }[] = [];

  constructor(
    chunkManager: ChunkManager,
    position: THREE.Vector3,
    maxHealth: number,
    aiConfig: Partial<import('./AIController').AIConfig>,
    entityType: string
  ) {
    super(chunkManager, position, maxHealth);
    this.entityType = entityType;
    this.ai = new AIController({
      speed: 3.0,
      sightRange: 12,
      attackRange: 1.8,
      attackCooldown: 1.0,
      attackDamage: 4,
      fleeDistance: 0,  // hostile mobs don't flee
      fleeSpeedMultiplier: 0,
      ...aiConfig,
    });
  }

  abstract createMesh(): THREE.Mesh;

  update(dt: number, playerPosition: THREE.Vector3): void {
    if (this.state.dead) {
      this.mesh.visible = false;
      return;
    }

    const result = this.ai.tick(dt, this, playerPosition);

    if (this.state.grounded || this.ai.config.canSwim) {
      this.state.velocity.x = result.desiredVelX;
      this.state.velocity.z = result.desiredVelZ;
    }

    if (result.shouldJump) {
      this.state.velocity.y = 6.0;
    }

    // Face toward player or movement direction
    if (result.desiredVelX !== 0 || result.desiredVelZ !== 0) {
      this.state.yaw = Math.atan2(-result.desiredVelX, -result.desiredVelZ);
    }
    this.mesh.rotation.y = this.state.yaw;

    this.applyPhysics(dt);
  }
}

// =========================================================================
// Zombie
// =========================================================================

function createZombieMesh(): THREE.Mesh {
  const group = new THREE.Group();
  const green = 0x3a6b3a;
  const darkGreen = 0x2a4a2a;
  const skin = 0x8a9a7a;

  // Body
  const bodyGeo = new THREE.BoxGeometry(0.65, 0.9, 0.4);
  const bodyMat = new THREE.MeshLambertMaterial({ color: green });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.6;
  group.add(body);

  // Head
  const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const headMat = new THREE.MeshLambertMaterial({ color: skin });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.25;
  group.add(head);

  // Eyes (dark)
  for (let sx = -1; sx <= 1; sx += 2) {
    const eyeGeo = new THREE.BoxGeometry(0.1, 0.1, 0.05);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(sx * 0.12, 1.35, -0.28);
    group.add(eye);
  }

  // Arms
  for (let sx = -1; sx <= 1; sx += 2) {
    const armGeo = new THREE.BoxGeometry(0.2, 0.65, 0.2);
    const arm = new THREE.Mesh(armGeo, bodyMat);
    arm.position.set(sx * 0.42, 0.7, 0);
    group.add(arm);
  }

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
  mesh.add(group);
  return mesh;
}

export class ZombieEntity extends HostileEntity {
  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 20, { speed: 2.0, attackDamage: 3, attackRange: 1.5, attackCooldown: 1.2 }, 'zombie');
    this.drops = [{ itemId: BlockType.PLANKS, count: [1, 3] }];
    this.mesh = createZombieMesh();
    this.mesh.position.copy(position);
  }

  createMesh(): THREE.Mesh { return this.mesh; }
}

// =========================================================================
// Skeleton (ranged attacker)
// =========================================================================

class ArrowProjectile {
  public position: THREE.Vector3;
  public velocity: THREE.Vector3;
  public lifetime: number = 5;
  public mesh: THREE.Mesh;
  public hit: boolean = false;

  constructor(origin: THREE.Vector3, direction: THREE.Vector3, speed: number) {
    this.position = origin.clone().add(direction.clone().multiplyScalar(0.5));
    this.velocity = direction.normalize().multiplyScalar(speed);
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.5);
    const mat = new THREE.MeshLambertMaterial({ color: 0x8B7355 });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = Math.atan2(-direction.x, -direction.z);
    this.mesh.rotation.x = -Math.asin(direction.y);
  }
}

function createSkeletonMesh(): THREE.Mesh {
  const group = new THREE.Group();
  const bone = 0xd4c8a8;

  // Body (ribcage)
  const bodyGeo = new THREE.BoxGeometry(0.5, 0.8, 0.3);
  const bodyMat = new THREE.MeshLambertMaterial({ color: bone });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.55;
  group.add(body);

  // Head
  const headGeo = new THREE.BoxGeometry(0.45, 0.45, 0.45);
  const head = new THREE.Mesh(headGeo, bodyMat);
  head.position.y = 1.15;
  group.add(head);

  // Bow (simplified — a curved line approximated by thin boxes)
  const bowGeo = new THREE.BoxGeometry(0.05, 0.8, 0.05);
  const bowMat = new THREE.MeshLambertMaterial({ color: 0x8B5A2B });
  const bow = new THREE.Mesh(bowGeo, bowMat);
  bow.position.set(0.35, 0.6, 0.15);
  bow.rotation.z = 0.3;
  group.add(bow);

  // Arms
  for (let sx = -1; sx <= 1; sx += 2) {
    const armGeo = new THREE.BoxGeometry(0.15, 0.6, 0.15);
    const arm = new THREE.Mesh(armGeo, bodyMat);
    arm.position.set(sx * 0.32, 0.6, 0);
    group.add(arm);
  }

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
  mesh.add(group);
  return mesh;
}

export class SkeletonEntity extends HostileEntity {
  private arrows: ArrowProjectile[] = [];
  private shootTimer: number = 0;
  private preferredDistance: number = 8;

  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 15, {
      speed: 2.5, attackDamage: 3, attackRange: 0, attackCooldown: 2.0, sightRange: 16,
    }, 'skeleton');
    this.drops = [{ itemId: BlockType.STICK, count: [2, 4] }];
    this.mesh = createSkeletonMesh();
    this.mesh.position.copy(position);
  }

  createMesh(): THREE.Mesh { return this.mesh; }

  update(dt: number, playerPosition: THREE.Vector3): void {
    if (this.state.dead) {
      this.mesh.visible = false;
      return;
    }

    const dist = this.distanceTo(playerPosition);
    this.shootTimer -= dt;

    // Keep distance: move away if too close, toward if too far
    const toward = playerPosition.clone().sub(this.state.position).normalize();
    const away = this.state.position.clone().sub(playerPosition).normalize();

    if (dist < this.preferredDistance - 2) {
      // Too close — back away
      if (this.state.grounded) {
        this.state.velocity.x = away.x * 2.0;
        this.state.velocity.z = away.z * 2.0;
      }
    } else if (dist > this.preferredDistance + 2) {
      // Too far — approach
      if (this.state.grounded) {
        this.state.velocity.x = toward.x * 2.5;
        this.state.velocity.z = toward.z * 2.5;
      }
    } else {
      // Good position — strafe
      if (this.state.grounded) {
        const strafe = new THREE.Vector3(-toward.z, 0, toward.x);
        this.state.velocity.x = strafe.x * 1.5;
        this.state.velocity.z = strafe.z * 1.5;
      }
    }

    // Shoot when in range and timer allows
    if (this.shootTimer <= 0 && dist < this.ai.config.sightRange) {
      this.shootTimer = this.ai.config.attackCooldown;
      this.shootArrow(playerPosition);
    }

    // Update arrows
    this.arrows = this.arrows.filter(a => {
      a.lifetime -= dt;
      if (a.lifetime <= 0 || a.hit) {
        if (a.mesh.parent) a.mesh.parent.remove(a.mesh);
        return false;
      }
      a.position.x += a.velocity.x * dt;
      a.position.y += a.velocity.y * dt;
      a.position.z += a.velocity.z * dt;
      a.mesh.position.copy(a.position);

      // Check collision with solid blocks
      const blockId = this['chunkManager'].getBlock(
        Math.floor(a.position.x), Math.floor(a.position.y), Math.floor(a.position.z)
      );
      if (blockId !== BlockType.AIR && blockId !== BlockType.WATER) {
        a.hit = true;
        return false;
      }
      return true;
    });

    this.state.yaw = Math.atan2(-toward.x, -toward.z);
    this.mesh.rotation.y = this.state.yaw;
    this.applyPhysics(dt);
  }

  private shootArrow(target: THREE.Vector3): void {
    const origin = this.state.position.clone();
    origin.y += 0.8;
    const dir = target.clone().sub(origin).normalize();
    const arrow = new ArrowProjectile(origin, dir, 8);
    this.arrows.push(arrow);
    this.mesh.parent?.add(arrow.mesh);
    (this['chunkManager'] as any)['scene']?.add?.(arrow.mesh);
  }

  getArrows(): ArrowProjectile[] { return this.arrows; }

  /** Check if an arrow hits the player */
  checkArrowHits(playerPosition: THREE.Vector3): number {
    let damage = 0;
    for (const arrow of this.arrows) {
      if (arrow.hit) continue;
      const d = arrow.position.distanceTo(playerPosition);
      if (d < 1.0) {
        arrow.hit = true;
        damage += 2;
      }
    }
    return damage;
  }
}

// =========================================================================
// Spider
// =========================================================================

function createSpiderMesh(): THREE.Mesh {
  const group = new THREE.Group();
  const darkGray = 0x2a2a2a;
  const red = 0xff2020;

  // Body (main)
  const bodyGeo = new THREE.BoxGeometry(0.8, 0.5, 0.6);
  const bodyMat = new THREE.MeshLambertMaterial({ color: darkGray });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.4;
  group.add(body);

  // Head
  const headGeo = new THREE.BoxGeometry(0.5, 0.35, 0.35);
  const head = new THREE.Mesh(headGeo, bodyMat);
  head.position.set(0, 0.55, 0.5);
  group.add(head);

  // Eyes
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sy = -1; sy <= 0; sy++) {
      const eyeGeo = new THREE.BoxGeometry(0.08, 0.08, 0.05);
      const eyeMat = new THREE.MeshBasicMaterial({ color: red });
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(sx * 0.13, 0.58 + sy * 0.1, 0.68);
      group.add(eye);
    }
  }

  // Legs (8 legs spread out)
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 4; i++) {
      const legGeo = new THREE.BoxGeometry(0.1, 0.1, 0.5);
      const leg = new THREE.Mesh(legGeo, new THREE.MeshLambertMaterial({ color: 0x1a1a1a }));
      leg.position.set(side * 0.5, 0.3, -0.2 + i * 0.25);
      leg.rotation.x = side * 0.5;
      leg.rotation.z = side * 0.4;
      group.add(leg);
    }
  }

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
  mesh.add(group);
  return mesh;
}

export class SpiderEntity extends HostileEntity {
  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 12, {
      speed: 3.5, attackDamage: 2, attackRange: 1.5, sightRange: 10,
      attackCooldown: 0.8,
    }, 'spider');
    this.drops = [{ itemId: BlockType.STICK, count: [1, 3] }];
    this.mesh = createSpiderMesh();
    this.mesh.position.copy(position);
    // Wider, shorter collider
  }

  createMesh(): THREE.Mesh { return this.mesh; }

  update(dt: number, playerPosition: THREE.Vector3): void {
    if (this.state.dead) {
      this.mesh.visible = false;
      return;
    }

    super.update(dt, playerPosition);

    // Leap attack: when close and grounded, leap forward
    const dist = this.distanceTo(playerPosition);
    if (dist < 3 && this.state.grounded && Math.random() < dt * 1.5) {
      const toward = playerPosition.clone().sub(this.state.position).normalize();
      this.state.velocity.x += toward.x * 4;
      this.state.velocity.y = 5;
      this.state.velocity.z += toward.z * 4;
    }
  }
}