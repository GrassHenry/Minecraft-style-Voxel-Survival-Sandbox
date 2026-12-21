import * as THREE from 'three';
import { getTextureAtlas } from '../world/TextureAtlas';
import { getBlockProps } from '../world/BlockRegistry';
import { Inventory } from '../inventory/Inventory';

export class HandRenderer {
  private camera: THREE.PerspectiveCamera;
  private scene: THREE.Scene;
  private inventory: Inventory;
  private handGroup: THREE.Group;
  private itemMesh: THREE.Mesh | null = null;
  private swayTime: number = 0;
  private bobPhase: number = 0;
  private swingProgress: number = 0;
  private isSwinging: boolean = false;
  private lastSelectedSlot: number = -1;

  constructor(camera: THREE.PerspectiveCamera, scene: THREE.Scene, inventory: Inventory) {
    this.camera = camera;
    this.scene = scene;
    this.inventory = inventory;

    this.handGroup = new THREE.Group();
    this.camera.add(this.handGroup);
    this.handGroup.position.set(0.4, -0.35, -0.7);

    this.createHand();
  }

  private createHand(): void {
    // Simple blocky hand/arm
    const armGeo = new THREE.BoxGeometry(0.08, 0.35, 0.08);
    const armMat = new THREE.MeshLambertMaterial({ color: 0xc8a882 });
    const arm = new THREE.Mesh(armGeo, armMat);
    arm.position.y = -0.1;
    this.handGroup.add(arm);
  }

  private createItemModel(itemId: number): THREE.Group {
    const group = new THREE.Group();
    const props = getBlockProps(itemId);

    if (props.isItem) {
      // Tool/item — show as small block
      const geo = new THREE.BoxGeometry(0.12, 0.2, 0.05);
      const mat = new THREE.MeshLambertMaterial({ color: 0xddccaa });
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
    } else {
      // Block — show as small cube with texture
      const geo = new THREE.BoxGeometry(0.15, 0.15, 0.15);
      const atlasCanvas = getTextureAtlas().getCanvas();
      const texName = props.topTexture;
      const tex = getTextureAtlas().getTexture(texName);

      // Create a small texture extract
      const tmpCanvas = document.createElement('canvas');
      tmpCanvas.width = 16;
      tmpCanvas.height = 16;
      const tctx = tmpCanvas.getContext('2d')!;
      tctx.imageSmoothingEnabled = false;
      const srcX = tex.u * 256;
      const srcY = tex.v * 256;
      tctx.drawImage(atlasCanvas, srcX, srcY, 16, 16, 0, 0, 16, 16);

      const tex3 = new THREE.CanvasTexture(tmpCanvas);
      tex3.magFilter = THREE.NearestFilter;
      tex3.minFilter = THREE.NearestFilter;
      tex3.colorSpace = THREE.SRGBColorSpace;

      const mat = new THREE.MeshLambertMaterial({ map: tex3 });
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
    }

    return group;
  }

  update(dt: number, isMoving: boolean, isMining: boolean, isThirdPerson: boolean): void {
    // Hide hand in third-person mode
    this.handGroup.visible = !isThirdPerson;

    this.swayTime += dt;

    // Idle sway
    const swayX = Math.sin(this.swayTime * 1.5) * 0.015;
    const swayY = Math.cos(this.swayTime * 2.0) * 0.01;

    // Walk bob
    if (isMoving) {
      this.bobPhase += dt * 8;
      const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.04;
      this.handGroup.position.y = -0.35 - bobY;
    } else {
      this.bobPhase = 0;
      this.handGroup.position.y = -0.35;
    }

    // Mining swing
    if (isMining && !this.isSwinging) {
      this.isSwinging = true;
      this.swingProgress = 0;
    }
    if (this.isSwinging) {
      this.swingProgress += dt * 5;
      if (this.swingProgress > 1) {
        this.swingProgress = 0;
        this.isSwinging = false;
      }
      const swingAngle = Math.sin(this.swingProgress * Math.PI) * 0.5;
      this.handGroup.rotation.x = -swingAngle;
    } else {
      this.handGroup.rotation.x += (swayX - this.handGroup.rotation.x) * 0.1;
    }

    // Update held item
    const currentSlot = this.inventory.selectedSlot;
    const held = this.inventory.getSelected();
    if (currentSlot !== this.lastSelectedSlot) {
      this.lastSelectedSlot = currentSlot;
      // Remove old item
      if (this.itemMesh) {
        this.handGroup.remove(this.itemMesh);
        this.itemMesh = null;
      }
      // Add new item
      if (!held.isEmpty()) {
        const itemGroup = this.createItemModel(held.itemId);
        itemGroup.position.set(0, 0.1, -0.05);
        this.handGroup.add(itemGroup);
        this.itemMesh = itemGroup as any;
      }
    }
  }
}
