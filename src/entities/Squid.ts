import * as THREE from 'three';
import { Entity } from './Entity';
import { ChunkManager } from '../world/ChunkManager';
import { BlockType } from '../world/BlockRegistry';

/**
 * Squid: an aquatic mob that swims in 3D within water bodies.
 * Spawns in water, stays in water, wanders in 3D space.
 */
export class SquidEntity extends Entity {
  private wanderTimer: number = 0;
  private wanderDirection: THREE.Vector3 = new THREE.Vector3();
  private swimSpeed: number = 1.2;
  private verticalRange: number = 8; // max vertical wander from current Y

  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 10);
    this.pickDirection();
  }

  private pickDirection(): void {
    const yaw = Math.random() * Math.PI * 2;
    const pitch = (Math.random() - 0.5) * 1.2; // mostly horizontal
    this.wanderDirection.set(
      Math.cos(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.sin(yaw) * Math.cos(pitch)
    );
  }

  createMesh(): THREE.Mesh {
    const group = new THREE.Group();
    const bodyColor = 0x4a6a8a;
    const tentacleColor = 0x3a5a7a;

    // Body (squid head — rounded top)
    const bodyGeo = new THREE.BoxGeometry(0.6, 0.5, 0.6);
    const bodyMat = new THREE.MeshLambertMaterial({ color: bodyColor });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.35;
    group.add(body);

    // Top cap (slightly larger)
    const capGeo = new THREE.BoxGeometry(0.7, 0.2, 0.7);
    const cap = new THREE.Mesh(capGeo, bodyMat);
    cap.position.y = 0.55;
    group.add(cap);

    // Eyes
    for (let sx = -1; sx <= 1; sx += 2) {
      const eyeGeo = new THREE.BoxGeometry(0.15, 0.12, 0.05);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(sx * 0.2, 0.45, -0.35);
      group.add(eye);

      // Pupil
      const pupilGeo = new THREE.BoxGeometry(0.07, 0.07, 0.03);
      const pupilMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.position.set(sx * 0.2, 0.45, -0.38);
      group.add(pupil);
    }

    // Tentacles
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const tentGeo = new THREE.BoxGeometry(0.08, 0.3, 0.08);
      const tentMat = new THREE.MeshLambertMaterial({ color: tentacleColor });
      const tent = new THREE.Mesh(tentGeo, tentMat);
      tent.position.set(
        Math.cos(angle) * 0.25,
        -0.05,
        Math.sin(angle) * 0.25
      );
      tent.rotation.z = Math.cos(angle) * 0.4;
      tent.rotation.x = Math.sin(angle) * 0.4;
      group.add(tent);
    }

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
    mesh.add(group);
    return mesh;
  }

  private isWaterAt(x: number, y: number, z: number): boolean {
    return this['chunkManager'].getBlock(
      Math.floor(x), Math.floor(y), Math.floor(z)
    ) === BlockType.WATER;
  }

  update(dt: number, playerPosition: THREE.Vector3): void {
    if (this.state.dead) {
      this.mesh.visible = false;
      return;
    }

    this.wanderTimer -= dt;
    if (this.wanderTimer <= 0) {
      this.wanderTimer = 1.5 + Math.random() * 3;
      this.pickDirection();
    }

    // Swim in wander direction
    this.state.velocity.x = this.wanderDirection.x * this.swimSpeed;
    this.state.velocity.y = this.wanderDirection.y * this.swimSpeed * 0.5;
    this.state.velocity.z = this.wanderDirection.z * this.swimSpeed;

    // Stay in water: check if we're about to leave
    const nextX = this.state.position.x + this.state.velocity.x * dt;
    const nextY = this.state.position.y + this.state.velocity.y * dt + 0.3;
    const nextZ = this.state.position.z + this.state.velocity.z * dt;

    if (!this.isWaterAt(nextX, nextY, nextZ)) {
      // Reverse direction away from edge
      this.state.velocity.x *= -1;
      this.state.velocity.y *= -1;
      this.state.velocity.z *= -1;
      this.wanderDirection.set(
        this.state.velocity.x, this.state.velocity.y, this.state.velocity.z
      ).normalize();
      this.wanderTimer = 0.5 + Math.random() * 1;
    }

    // Clamp vertical position to water volume
    const currentY = this.state.position.y + 0.5;
    let upperWater = false, lowerWater = false;
    for (let dy = 1; dy <= 3; dy++) {
      if (this.isWaterAt(nextX, currentY + dy, nextZ)) { upperWater = true; break; }
    }
    for (let dy = 1; dy <= 3; dy++) {
      if (this.isWaterAt(nextX, currentY - dy, nextZ)) { lowerWater = true; break; }
    }
    if (!upperWater) this.state.velocity.y = Math.min(this.state.velocity.y, 0);
    if (!lowerWater) this.state.velocity.y = Math.max(this.state.velocity.y, 0);

    // Face movement direction (smooth turn)
    if (this.state.velocity.length() > 0.05) {
      const velDir = this.state.velocity.clone().normalize();
      const targetYaw = Math.atan2(-velDir.x, -velDir.z);
      this.state.yaw += (targetYaw - this.state.yaw) * Math.min(1, dt * 3);
    }
    this.mesh.rotation.y = this.state.yaw;

    // Apply physics (gravity in water = 0, but still collide with solids)
    // Squid uses custom physics: no gravity, solid collision only
    const halfW = 0.3;
    this.state.position.x += this.state.velocity.x * dt;
    if (this.checkCollision(this.state.position.x, this.state.position.y, this.state.position.z, halfW)) {
      this.state.position.x -= this.state.velocity.x * dt;
      this.state.velocity.x = 0;
    }
    this.state.position.y += this.state.velocity.y * dt;
    if (this.checkCollision(this.state.position.x, this.state.position.y, this.state.position.z, halfW)) {
      this.state.position.y -= this.state.velocity.y * dt;
      this.state.velocity.y = 0;
    }
    this.state.position.z += this.state.velocity.z * dt;
    if (this.checkCollision(this.state.position.x, this.state.position.y, this.state.position.z, halfW)) {
      this.state.position.z -= this.state.velocity.z * dt;
      this.state.velocity.z = 0;
    }

    this.mesh.position.copy(this.state.position);
  }

  private checkCollision(x: number, y: number, z: number, halfW: number): boolean {
    for (let dx = -halfW; dx <= halfW; dx += halfW) {
      for (let dy = 0; dy <= 0.6; dy += 0.3) {
        for (let dz = -halfW; dz <= halfW; dz += halfW) {
          const id = this['chunkManager'].getBlock(
            Math.floor(x + dx), Math.floor(y + dy), Math.floor(z + dz)
          );
          if (id !== BlockType.AIR && id !== BlockType.WATER) return true;
        }
      }
    }
    return false;
  }
}
