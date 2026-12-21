import * as THREE from 'three';

export enum CameraMode {
  FirstPerson = 0,
  ThirdPersonBehind = 1,
  ThirdPersonFront = 2,
}

const CAMERA_DISTANCE = 5.0;
const CAMERA_HEIGHT = 1.0;
const CAMERA_SMOOTH = 8.0;   // lerp speed toward target
const CAMERA_DEBOUNCE = 0.25; // seconds between toggles (V key)

export interface PlayerState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  pitch: number;
  grounded: boolean;
  crouching: boolean;
  flying: boolean;
  sprinting: boolean;
  isSwimming: boolean;
  headUnderwater: boolean;
  headInLava: boolean;
  isBurning: boolean;
  gliderEquipped: boolean;
  isGliding: boolean;
  health: number;
  hunger: number;
  dead: boolean;
}

export class PlayerController {
  public state: PlayerState;
  public camera: THREE.PerspectiveCamera;
  public height: number = 1.8;
  public eyeHeight: number = 1.62;
  public width: number = 0.6;
  public speed: number = 5.0;
  public sprintMultiplier: number = 1.5;
  public jumpForce: number = 8.0;
  public gravity: number = 20.0;
  public mouseSensitivity: number = 0.002;

  /** Camera mode — V cycles through values (first-person, behind, front) */
  public cameraMode: CameraMode = CameraMode.FirstPerson;

  /** Actual camera position (smooth-follow target) */
  public cameraActual: THREE.Vector3 = new THREE.Vector3();

  private keys: Set<string> = new Set();
  private pointerLocked: boolean = false;
  private onInventoryToggle?: () => void;
  public onPointerLockChange?: (locked: boolean) => void;
  private cameraLastToggle: number = 0;

  /** When true, getInputDirection() and input helpers return neutral values */
  public inputDisabled: boolean = false;

  constructor(camera: THREE.PerspectiveCamera, position: THREE.Vector3, yaw: number, pitch: number) {
    this.camera = camera;
    this.cameraActual.copy(
      new THREE.Vector3(position.x, position.y + this.eyeHeight, position.z)
    );
    this.state = {
      position: position.clone(),
      velocity: new THREE.Vector3(),
      yaw,
      pitch,
      grounded: false,
      crouching: false,
      flying: false,
      sprinting: false,
      isSwimming: false,
      headUnderwater: false,
      headInLava: false,
      isBurning: false,
      gliderEquipped: false,
      isGliding: false,
      health: 20,
      hunger: 20,
      dead: false,
    };
    this.setupInput();
  }

  setEscapeCallback(cb: () => void): void {
    // Kept for compatibility — pointer-lock change events no longer
    // close UI overlays directly.  The callback is wired game-side.
    this.onPointerLockChange = (locked: boolean) => {
      if (!locked) cb();
    };
  }

  setInventoryToggleCallback(cb: () => void): void {
    this.onInventoryToggle = cb;
  }

  private setupInput(): void {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyE') {
        this.onInventoryToggle?.();
      }
      if (e.code === 'KeyV' && !e.repeat) {
        this.toggleCameraMode();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.state.yaw -= e.movementX * this.mouseSensitivity;
      this.state.pitch -= e.movementY * this.mouseSensitivity;
      this.state.pitch = Math.max(-Math.PI / 2.1, Math.min(Math.PI / 2.1, this.state.pitch));
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement !== null;
      this.onPointerLockChange?.(this.pointerLocked);
    });
  }

  private toggleCameraMode(): void {
    const now = performance.now() / 1000;
    if (now - this.cameraLastToggle < CAMERA_DEBOUNCE) return;
    this.cameraLastToggle = now;
    this.cameraMode = (this.cameraMode + 1) % 3;
  }

  requestPointerLock(): void {
    document.body.requestPointerLock();
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  exitPointerLock(): void {
    document.exitPointerLock();
  }

  getInputDirection(): THREE.Vector3 {
    const dir = new THREE.Vector3();
    if (this.inputDisabled) return dir;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dir.z += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dir.z -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dir.x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dir.x += 1;
    if (dir.length() > 0) dir.normalize();
    return dir;
  }

  isJumpPressed(): boolean {
    return !this.inputDisabled && this.keys.has('Space') && this.state.grounded;
  }

  isSwimUpPressed(): boolean {
    return !this.inputDisabled && this.keys.has('Space') && !this.state.grounded;
  }

  isCrouchPressed(): boolean {
    return !this.inputDisabled && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
  }

  isSprintPressed(): boolean {
    return !this.inputDisabled && this.keys.has('KeyR') && this.state.grounded;
  }

  isKeyDown(code: string): boolean {
    return !this.inputDisabled && this.keys.has(code);
  }

  /** Get the player's eye position (used for block targeting and rendering) */
  getEyePosition(): THREE.Vector3 {
    return new THREE.Vector3(
      this.state.position.x,
      this.state.position.y + this.eyeHeight,
      this.state.position.z
    );
  }

  /** Get the look direction vector */
  getLookDirection(): THREE.Vector3 {
    const dir = new THREE.Vector3();
    dir.x = -Math.sin(this.state.yaw) * Math.cos(this.state.pitch);
    dir.y = Math.sin(this.state.pitch);
    dir.z = -Math.cos(this.state.yaw) * Math.cos(this.state.pitch);
    dir.normalize();
    return dir;
  }

  /** Is the player model visible? (third-person modes) */
  isThirdPerson(): boolean {
    return this.cameraMode !== CameraMode.FirstPerson;
  }

  /** Check collision for camera: raycast from anchor to target */
  private getCameraCollision(anchor: THREE.Vector3, target: THREE.Vector3): THREE.Vector3 {
    const dir = target.clone().sub(anchor);
    const dist = dir.length();
    if (dist < 0.5) return target;
    const step = dir.normalize();
    // Simple stepped check along the line from target toward anchor
    let checkPos = target.clone();
    const minDist = 1.0;
    for (let d = dist; d > minDist; d -= 0.5) {
      const bx = Math.floor(checkPos.x);
      const by = Math.floor(checkPos.y);
      const bz = Math.floor(checkPos.z);
      // Access ChunkManager through the player's existing reference
      const blockId = (this as any)._chunkManager?.getBlock?.(bx, by, bz);
      if (blockId !== undefined && blockId !== 0) {
        // Solid block — move camera closer to anchor
        return checkPos.clone().add(step.clone().multiplyScalar(0.6));
      }
      checkPos.sub(step.clone().multiplyScalar(0.5));
    }
    return target;
  }

  /** Store ChunkManager reference for camera collision */
  setChunkManager(cm: any): void {
    (this as any)._chunkManager = cm;
  }

  updateCamera(): void {
    if (this.cameraMode === CameraMode.FirstPerson) {
      // First-person: camera at eye height
      const target = new THREE.Vector3(
        this.state.position.x,
        this.state.position.y + this.eyeHeight,
        this.state.position.z
      );
      this.cameraActual.lerp(target, Math.min(1, CAMERA_SMOOTH * 0.1));
      this.camera.position.copy(this.cameraActual);
    } else {
      // Third-person: camera orbits at distance behind (or in-front) player
      const yaw = this.state.yaw;
      const look = this.getLookDirection();

      let camOffset: THREE.Vector3;
      if (this.cameraMode === CameraMode.ThirdPersonBehind) {
        camOffset = look.clone().multiplyScalar(-CAMERA_DISTANCE);
      } else {
        // Front-facing: camera in front looking back at player
        camOffset = look.clone().multiplyScalar(CAMERA_DISTANCE);
      }
      camOffset.y += CAMERA_HEIGHT;

      const target = new THREE.Vector3(
        this.state.position.x + camOffset.x,
        this.state.position.y + this.eyeHeight + camOffset.y,
        this.state.position.z + camOffset.z
      );

      this.cameraActual.lerp(target, Math.min(1, CAMERA_SMOOTH * 0.016));
      const collisionAdjusted = this.getCameraCollision(
        new THREE.Vector3(this.state.position.x, this.state.position.y + this.eyeHeight, this.state.position.z),
        this.cameraActual
      );
      this.camera.position.copy(collisionAdjusted);

      // Look at the player's head
      const lookTarget = new THREE.Vector3(
        this.state.position.x,
        this.state.position.y + this.eyeHeight,
        this.state.position.z
      );
      this.camera.lookAt(lookTarget);
    }

    // In first-person, set rotation directly
    if (this.cameraMode === CameraMode.FirstPerson) {
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.state.yaw;
      this.camera.rotation.x = this.state.pitch;
    }
  }
}
