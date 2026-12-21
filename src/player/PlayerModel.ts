import * as THREE from 'three';
import { PlayerController } from './PlayerController';

/**
 * Simple low-poly voxel player model made from box primitives.
 * Visible only in third-person camera modes.
 */
export class PlayerModel {
  public group: THREE.Group;
  private head: THREE.Mesh;
  private torso: THREE.Mesh;
  private leftArm: THREE.Mesh;
  private rightArm: THREE.Mesh;
  private leftLeg: THREE.Mesh;
  private rightLeg: THREE.Mesh;
  private walkTime: number = 0;
  private player: PlayerController;

  constructor(player: PlayerController) {
    this.player = player;
    this.group = new THREE.Group();

    // Head
    const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xd4a574 });
    this.head = new THREE.Mesh(headGeo, skinMat);
    this.head.position.y = 1.5;
    this.group.add(this.head);

    // Torso
    const torsoGeo = new THREE.BoxGeometry(0.55, 0.7, 0.3);
    const clothesMat = new THREE.MeshLambertMaterial({ color: 0x4a8c3f });
    this.torso = new THREE.Mesh(torsoGeo, clothesMat);
    this.torso.position.y = 1.05;
    this.group.add(this.torso);

    // Arms
    const armGeo = new THREE.BoxGeometry(0.2, 0.55, 0.2);
    const armMat = new THREE.MeshLambertMaterial({ color: 0xd4a574 });
    this.leftArm = new THREE.Mesh(armGeo, armMat);
    this.leftArm.position.set(-0.38, 1.15, 0);
    this.rightArm = new THREE.Mesh(armGeo, armMat);
    this.rightArm.position.set(0.38, 1.15, 0);
    this.group.add(this.leftArm);
    this.group.add(this.rightArm);

    // Legs
    const legGeo = new THREE.BoxGeometry(0.22, 0.6, 0.22);
    const pantsMat = new THREE.MeshLambertMaterial({ color: 0x2a4a8c });
    this.leftLeg = new THREE.Mesh(legGeo, pantsMat);
    this.leftLeg.position.set(-0.15, 0.35, 0);
    this.rightLeg = new THREE.Mesh(legGeo, pantsMat);
    this.rightLeg.position.set(0.15, 0.35, 0);
    this.group.add(this.leftLeg);
    this.group.add(this.rightLeg);
  }

  update(dt: number, scene: THREE.Scene): void {
    const pos = this.player.state.position;
    const vel = this.player.state.velocity;
    const hSpeed = Math.sqrt(vel.x * vel.x + vel.z * vel.z);
    const isMoving = hSpeed > 0.1;

    // Position model at player feet
    this.group.position.copy(pos);

    // Face the player's yaw direction
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = this.player.state.yaw + Math.PI;

    // Walking animation
    if (isMoving && this.player.state.grounded) {
      this.walkTime += dt * hSpeed * 3;
    } else if (this.player.state.isSwimming) {
      this.walkTime += dt * 1.5; // gentle swim movement
    }

    const swing = Math.sin(this.walkTime);

    // Arm swing
    this.rightArm.rotation.x = isMoving ? swing * 0.8 : 0;
    this.leftArm.rotation.x = isMoving ? -swing * 0.8 : 0;

    // Leg swing
    this.rightLeg.rotation.x = isMoving ? -swing * 0.6 : 0;
    this.leftLeg.rotation.x = isMoving ? swing * 0.6 : 0;

    // Hide in first-person, show in third-person
    if (!this.player.isThirdPerson()) {
      this.group.visible = false;
    } else {
      this.group.visible = true;
      if (!this.group.parent) scene.add(this.group);
    }
  }
}
