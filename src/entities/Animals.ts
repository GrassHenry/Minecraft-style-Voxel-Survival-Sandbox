import * as THREE from 'three';
import { Entity } from './Entity';
import { AIController, AIConfig } from './AIController';
import { ChunkManager } from '../world/ChunkManager';
import { BlockType } from '../world/BlockRegistry';

/** Factory for creating passive animal mobs with shared config */
class AnimalEntity extends Entity {
  public ai: AIController;
  public entityType: string;

  constructor(
    chunkManager: ChunkManager,
    position: THREE.Vector3,
    maxHealth: number,
    aiConfig: Partial<AIConfig>,
    private meshFactory: () => THREE.Mesh,
    entityType: string
  ) {
    super(chunkManager, position, maxHealth);
    this.entityType = entityType;
    this.ai = new AIController({ ...aiConfig, attackDamage: 0, attackRange: 0, fleeDistance: 5 });
    this.mesh = meshFactory();
    this.mesh.position.copy(position);
  }

  createMesh(): THREE.Mesh {
    // mesh is already set in constructor via factory
    return this.mesh;
  }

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

    // Face movement direction
    if (Math.abs(result.desiredVelX) > 0.05 || Math.abs(result.desiredVelZ) > 0.05) {
      this.state.yaw = Math.atan2(-result.desiredVelX, -result.desiredVelZ);
    }
    this.mesh.rotation.y = this.state.yaw;

    this.applyPhysics(dt);
  }
}

// =========================================================================
// Pig
// =========================================================================

function createPigMesh(): THREE.Mesh {
  const group = new THREE.Group();
  const pink = 0xf0a0b0;
  const darkPink = 0xd08090;

  // Body
  const bodyGeo = new THREE.BoxGeometry(0.9, 0.55, 0.6);
  const bodyMat = new THREE.MeshLambertMaterial({ color: pink });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.5;
  group.add(body);

  // Head
  const headGeo = new THREE.BoxGeometry(0.5, 0.45, 0.5);
  const head = new THREE.Mesh(headGeo, bodyMat);
  head.position.set(0, 0.85, 0.55);
  group.add(head);

  // Snout
  const snoutGeo = new THREE.BoxGeometry(0.2, 0.15, 0.1);
  const snoutMat = new THREE.MeshLambertMaterial({ color: darkPink });
  const snout = new THREE.Mesh(snoutGeo, snoutMat);
  snout.position.set(0, 0.78, 0.82);
  group.add(snout);

  // Legs
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sz = -1; sz <= 1; sz += 2) {
      const legGeo = new THREE.BoxGeometry(0.2, 0.3, 0.2);
      const leg = new THREE.Mesh(legGeo, bodyMat);
      leg.position.set(sx * 0.25, 0.15, sz * 0.2);
      group.add(leg);
    }
  }

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
  mesh.add(group);
  return mesh;
}

export class PigEntity extends AnimalEntity {
  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 10, { speed: 2.0, wanderInterval: 2.5 }, createPigMesh, 'pig');
  }
}

// =========================================================================
// Cow
// =========================================================================

function createCowMesh(): THREE.Mesh {
  const group = new THREE.Group();
  const brown = 0x8B5E3C;
  const lightBrown = 0xC4A47A;
  const white = 0xF5F0E8;

  // Body
  const bodyGeo = new THREE.BoxGeometry(1.1, 0.7, 0.7);
  const bodyMat = new THREE.MeshLambertMaterial({ color: brown });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.6;
  group.add(body);

  // White spots
  const spotGeo = new THREE.BoxGeometry(0.5, 0.3, 0.35);
  const spotMat = new THREE.MeshLambertMaterial({ color: white });
  const spot = new THREE.Mesh(spotGeo, spotMat);
  spot.position.set(0.1, 0.9, 0);
  group.add(spot);

  // Head
  const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const head = new THREE.Mesh(headGeo, bodyMat);
  head.position.set(0, 1.05, 0.65);
  group.add(head);

  // Horns
  for (let sx = -1; sx <= 1; sx += 2) {
    const hornGeo = new THREE.BoxGeometry(0.1, 0.15, 0.1);
    const hornMat = new THREE.MeshLambertMaterial({ color: lightBrown });
    const horn = new THREE.Mesh(hornGeo, hornMat);
    horn.position.set(sx * 0.15, 1.35, 0.6);
    group.add(horn);
  }

  // Legs
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sz = -1; sz <= 1; sz += 2) {
      const legGeo = new THREE.BoxGeometry(0.22, 0.4, 0.22);
      const leg = new THREE.Mesh(legGeo, bodyMat);
      leg.position.set(sx * 0.3, 0.2, sz * 0.25);
      group.add(leg);
    }
  }

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
  mesh.add(group);
  return mesh;
}

export class CowEntity extends AnimalEntity {
  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 15, { speed: 1.5, wanderInterval: 3.0 }, createCowMesh, 'cow');
  }
}

// =========================================================================
// Chicken
// =========================================================================

function createChickenMesh(): THREE.Mesh {
  const group = new THREE.Group();
  const white = 0xF8F8F0;
  const orange = 0xF08030;
  const red = 0xE04030;

  // Body
  const bodyGeo = new THREE.BoxGeometry(0.5, 0.4, 0.45);
  const bodyMat = new THREE.MeshLambertMaterial({ color: white });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.35;
  group.add(body);

  // Head
  const headGeo = new THREE.BoxGeometry(0.3, 0.3, 0.3);
  const headMat = new THREE.MeshLambertMaterial({ color: white });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.set(0, 0.6, 0.3);
  group.add(head);

  // Beak
  const beakGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const beakMat = new THREE.MeshLambertMaterial({ color: orange });
  const beak = new THREE.Mesh(beakGeo, beakMat);
  beak.position.set(0, 0.58, 0.48);
  group.add(beak);

  // Comb
  const combGeo = new THREE.BoxGeometry(0.15, 0.1, 0.1);
  const combMat = new THREE.MeshLambertMaterial({ color: red });
  const comb = new THREE.Mesh(combGeo, combMat);
  comb.position.y = 0.78;
  group.add(comb);

  // Legs
  for (let sx = -1; sx <= 1; sx += 2) {
    const legGeo = new THREE.BoxGeometry(0.08, 0.2, 0.08);
    const legMat = new THREE.MeshLambertMaterial({ color: orange });
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(sx * 0.12, 0.1, 0);
    group.add(leg);
  }

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
  mesh.add(group);
  return mesh;
}

export class ChickenEntity extends AnimalEntity {
  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 5, { speed: 2.5, wanderInterval: 1.5 }, createChickenMesh, 'chicken');
  }

  update(dt: number, playerPosition: THREE.Vector3): void {
    if (this.state.dead) {
      this.mesh.visible = false;
      return;
    }
    // Chicken has reduced fall speed
    if (this.state.velocity.y < -5) {
      this.state.velocity.y = -5;
    }
    super.update(dt, playerPosition);
  }
}
