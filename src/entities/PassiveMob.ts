import * as THREE from 'three';
import { Entity } from './Entity';
import { ChunkManager } from '../world/ChunkManager';
import { BlockType } from '../world/BlockRegistry';

export class PassiveMob extends Entity {
  private wanderTimer: number = 0;
  private wanderInterval: number = 2;
  private wanderDirection: THREE.Vector3 = new THREE.Vector3();
  private speed: number = 1.5;
  private dropItem: number = BlockType.PLANKS;

  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 10);
  }

  createMesh(): THREE.Mesh {
    const group = new THREE.Group();

    // Body
    const bodyGeo = new THREE.BoxGeometry(0.8, 0.6, 0.8);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0xf0d0a0 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.6;
    group.add(body);

    // Head
    const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const headMat = new THREE.MeshLambertMaterial({ color: 0xf5e0c0 });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 1.05;
    head.position.z = 0.3;
    group.add(head);

    // Legs
    for (let i = 0; i < 4; i++) {
      const legGeo = new THREE.BoxGeometry(0.2, 0.3, 0.2);
      const legMat = new THREE.MeshLambertMaterial({ color: 0xd0b080 });
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(
        (i % 2 === 0 ? -0.25 : 0.25),
        0.15,
        (i < 2 ? -0.25 : 0.25)
      );
      group.add(leg);
    }

    // Ears
    for (let side = -1; side <= 1; side += 2) {
      const earGeo = new THREE.BoxGeometry(0.15, 0.2, 0.1);
      const earMat = new THREE.MeshLambertMaterial({ color: 0xf0c8a0 });
      const ear = new THREE.Mesh(earGeo, earMat);
      ear.position.set(side * 0.18, 1.35, 0.25);
      group.add(ear);
    }

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
    mesh.add(group);
    return mesh;
  }

  update(dt: number, playerPosition: THREE.Vector3): void {
    if (this.state.dead) {
      this.mesh.visible = false;
      return;
    }

    this.wanderTimer -= dt;
    if (this.wanderTimer <= 0) {
      this.wanderTimer = this.wanderInterval + Math.random() * 2;
      const angle = Math.random() * Math.PI * 2;
      this.wanderDirection.set(Math.sin(angle), 0, Math.cos(angle));
    }

    // Wander
    if (this.state.grounded) {
      this.state.velocity.x = this.wanderDirection.x * this.speed;
      this.state.velocity.z = this.wanderDirection.z * this.speed;
    }

    // Run away from player if too close
    const dist = this.distanceTo(playerPosition);
    if (dist < 5) {
      const away = this.state.position.clone().sub(playerPosition).normalize();
      this.state.velocity.x = away.x * this.speed * 1.5;
      this.state.velocity.z = away.z * this.speed * 1.5;
    }

    // Face movement direction
    if (this.state.velocity.length() > 0.1) {
      this.state.yaw = Math.atan2(-this.state.velocity.x, -this.state.velocity.z);
    }
    this.mesh.rotation.y = this.state.yaw;

    this.applyPhysics(dt);
  }
}
