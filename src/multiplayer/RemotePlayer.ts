import * as THREE from 'three';
import { PlayerStateMsg } from './types';

/**
 * Simple remote-player visual representation driven by received state.
 * Uses a coloured box with a name label floating above.
 */
export class RemotePlayer {
  public group: THREE.Group;
  public id: number;
  public name: string;
  public health: number = 20;

  /** Interpolation target */
  private targetPos: THREE.Vector3 = new THREE.Vector3();
  private currentPos: THREE.Vector3 = new THREE.Vector3();
  private targetYaw: number = 0;
  private currentYaw: number = 0;

  constructor(id: number, name: string) {
    this.id = id;
    this.name = name;

    this.group = new THREE.Group();

    // Body — a simple humanoid box stack
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x44aaff });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 0.3), bodyMat);
    body.position.y = 1.0;
    this.group.add(body);

    // Head
    const headMat = new THREE.MeshLambertMaterial({ color: 0xd4a574 });
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), headMat);
    head.position.y = 1.6;
    this.group.add(head);

    // Nametag sprite
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 4);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(name, canvas.width / 2, 22);

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    this.nameLabel = new THREE.Sprite(mat);
    this.nameLabel.scale.set(1.6, 0.4, 1);
    this.nameLabel.position.y = 2.2;
    this.group.add(this.nameLabel);
  }

  private nameLabel: THREE.Sprite;

  applyState(s: PlayerStateMsg): void {
    this.targetPos.set(s.x, s.y, s.z);
    this.targetYaw = s.yaw;
    this.health = s.health;
  }

  teleportTo(s: PlayerStateMsg): void {
    this.targetPos.set(s.x, s.y, s.z);
    this.currentPos.copy(this.targetPos);
    this.currentYaw = s.yaw;
    this.targetYaw = s.yaw;
    this.group.position.copy(this.currentPos);
    this.group.rotation.y = s.yaw;
  }

  update(dt: number): void {
    // Smooth interpolation
    this.currentPos.lerp(this.targetPos, Math.min(1, 10 * dt));
    this.group.position.copy(this.currentPos);

    // Yaw interpolation with shortest-path
    let diff = this.targetYaw - this.currentYaw;
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * Math.min(1, 10 * dt);
    this.group.rotation.y = this.currentYaw;
  }

  dispose(): void {
    this.group.children.forEach(c => {
      if (c instanceof THREE.Mesh) {
        c.geometry?.dispose();
        (c.material as THREE.Material)?.dispose();
      }
      if (c instanceof THREE.Sprite) {
        (c.material as THREE.SpriteMaterial)?.dispose();
      }
    });
  }
}
