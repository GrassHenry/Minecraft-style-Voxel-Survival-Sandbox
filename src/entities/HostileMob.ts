import * as THREE from 'three';
import { Entity } from './Entity';
import { ChunkManager } from '../world/ChunkManager';
import { BlockType } from '../world/BlockRegistry';

export class HostileMob extends Entity {
  private attackCooldown: number = 0;
  private attackRate: number = 1.0; // seconds between attacks
  private speed: number = 3.0;
  private detectionRange: number = 12;
  private dropItem: number = BlockType.COAL;

  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 20);
  }

  createMesh(): THREE.Mesh {
    const group = new THREE.Group();

    // Body
    const bodyGeo = new THREE.BoxGeometry(0.7, 1.0, 0.5);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x2a4020 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.6;
    group.add(body);

    // Head
    const headGeo = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    const headMat = new THREE.MeshLambertMaterial({ color: 0x3a5030 });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 1.3;
    head.position.z = -0.1;
    group.add(head);

    // Eyes (red)
    for (let sx = -1; sx <= 1; sx += 2) {
      const eyeGeo = new THREE.BoxGeometry(0.12, 0.12, 0.05);
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(sx * 0.13, 1.4, -0.38);
      group.add(eye);
    }

    // Arms
    for (let sx = -1; sx <= 1; sx += 2) {
      const armGeo = new THREE.BoxGeometry(0.2, 0.7, 0.2);
      const armMat = new THREE.MeshLambertMaterial({ color: 0x2a4020 });
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.position.set(sx * 0.45, 0.8, 0);
      group.add(arm);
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

    const dist = this.distanceTo(playerPosition);
    this.attackCooldown -= dt;

    if (dist < this.detectionRange) {
      // Pursue player
      const toward = playerPosition.clone().sub(this.state.position).normalize();
      if (this.state.grounded) {
        this.state.velocity.x = toward.x * this.speed;
        this.state.velocity.z = toward.z * this.speed;
      }

      // Jump if blocked horizontally but player is above
      if (this.state.grounded && playerPosition.y > this.state.position.y + 1) {
        if (Math.abs(toward.x) > 0.5 || Math.abs(toward.z) > 0.5) {
          this.state.velocity.y = 6.0;
        }
      }
    } else {
      // Idle — slow down
      if (this.state.grounded) {
        this.state.velocity.x *= 0.9;
        this.state.velocity.z *= 0.9;
      }
    }

    // Face the player
    const lookDir = playerPosition.clone().sub(this.state.position);
    this.state.yaw = Math.atan2(-lookDir.x, -lookDir.z);
    this.mesh.rotation.y = this.state.yaw;

    this.applyPhysics(dt);
  }

  canAttack(): boolean {
    return this.attackCooldown <= 0 && !this.state.dead;
  }

  getAttackDamage(): number {
    return 3;
  }

  isInRange(playerPosition: THREE.Vector3): boolean {
    return this.distanceTo(playerPosition) < 1.8;
  }
}
