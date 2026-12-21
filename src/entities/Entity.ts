import * as THREE from 'three';
import { ChunkManager } from '../world/ChunkManager';
import { isSolid } from '../world/BlockRegistry';

export interface EntityState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  health: number;
  maxHealth: number;
  dead: boolean;
  grounded: boolean;
  yaw: number;
}

const GRAVITY = 20;
const ENTITY_WIDTH = 0.6;
const ENTITY_HEIGHT = 1.0;

export abstract class Entity {
  public state: EntityState;
  public mesh: THREE.Mesh;
  protected chunkManager: ChunkManager;
  public onDeath?: () => void;

  constructor(chunkManager: ChunkManager, position: THREE.Vector3, maxHealth: number) {
    this.chunkManager = chunkManager;
    this.state = {
      position: position.clone(),
      velocity: new THREE.Vector3(),
      health: maxHealth,
      maxHealth,
      dead: false,
      grounded: false,
      yaw: 0,
    };
    this.mesh = this.createMesh();
    if (!this.mesh) {
      this.mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1, 0.6));
    }
    this.mesh.position.copy(position);
  }

  abstract createMesh(): THREE.Mesh;

  abstract update(dt: number, playerPosition: THREE.Vector3): void;

  protected applyPhysics(dt: number): void {
    if (this.state.dead) return;

    const state = this.state;
    state.velocity.y -= GRAVITY * dt;
    if (state.velocity.y < -40) state.velocity.y = -40;

    const halfW = ENTITY_WIDTH / 2;

    // X
    state.position.x += state.velocity.x * dt;
    if (this.checkCollisionX(state, halfW)) {
      state.position.x -= state.velocity.x * dt;
      state.velocity.x = 0;
    }

    // Y
    state.position.y += state.velocity.y * dt;
    if (this.checkCollisionY(state, halfW)) {
      if (state.velocity.y < 0) state.grounded = true;
      state.position.y -= state.velocity.y * dt;
      state.velocity.y = 0;
    } else {
      state.grounded = false;
    }

    // Z
    state.position.z += state.velocity.z * dt;
    if (this.checkCollisionZ(state, halfW)) {
      state.position.z -= state.velocity.z * dt;
      state.velocity.z = 0;
    }

    this.mesh.position.copy(state.position);
  }

  protected isSolidAt(x: number, y: number, z: number): boolean {
    const id = this.chunkManager.getBlock(
      Math.floor(x), Math.floor(y), Math.floor(z)
    );
    return isSolid(id);
  }

  private checkCollisionX(state: EntityState, halfW: number): boolean {
    const dir = Math.sign(state.velocity.x);
    for (let dy = state.position.y; dy <= state.position.y + ENTITY_HEIGHT; dy += 0.4) {
      for (let dz = -halfW; dz <= halfW; dz += halfW) {
        if (this.isSolidAt(
          Math.floor(state.position.x + dir * halfW),
          Math.floor(dy),
          Math.floor(state.position.z + dz)
        )) return true;
      }
    }
    return false;
  }

  private checkCollisionY(state: EntityState, halfW: number): boolean {
    const checkY = state.velocity.y > 0
      ? Math.floor(state.position.y + ENTITY_HEIGHT)
      : Math.floor(state.position.y);
    for (let dx = -halfW; dx <= halfW; dx += halfW) {
      for (let dz = -halfW; dz <= halfW; dz += halfW) {
        if (this.isSolidAt(
          Math.floor(state.position.x + dx),
          checkY,
          Math.floor(state.position.z + dz)
        )) return true;
      }
    }
    return false;
  }

  private checkCollisionZ(state: EntityState, halfW: number): boolean {
    const dir = Math.sign(state.velocity.z);
    for (let dy = state.position.y; dy <= state.position.y + ENTITY_HEIGHT; dy += 0.4) {
      for (let dx = -halfW; dx <= halfW; dx += halfW) {
        if (this.isSolidAt(
          Math.floor(state.position.x + dx),
          Math.floor(dy),
          Math.floor(state.position.z + dir * halfW)
        )) return true;
      }
    }
    return false;
  }

  takeDamage(amount: number, knockback?: THREE.Vector3): void {
    if (this.state.dead) return;
    this.state.health -= amount;
    if (knockback) {
      this.state.velocity.add(knockback);
    }
    if (this.state.health <= 0) {
      this.state.health = 0;
      this.state.dead = true;
      this.onDeath?.();
    }
  }

  distanceTo(pos: THREE.Vector3): number {
    return this.state.position.distanceTo(pos);
  }
}
