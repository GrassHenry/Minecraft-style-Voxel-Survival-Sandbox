import * as THREE from 'three';
import { ChunkManager } from '../world/ChunkManager';
import { PlayerController } from './PlayerController';
import { BlockType, getBlockHardness, getBlockDrops, getBlockProps, isMineable, isPlaceable } from '../world/BlockRegistry';
import { Inventory } from '../inventory/Inventory';
import { Entity } from '../entities/Entity';
import { VillagerEntity } from '../entities/Villager';
import { tickUse, createUseState, hasItemUse, UseState } from '../inventory/ItemActions';

const REACH_DISTANCE = 7;
const MAX_STEPS = 100;

export interface BlockTarget {
  position: THREE.Vector3; // world position of the block
  faceNormal: THREE.Vector3; // which face is being hit
  blockId: number;
}

export class BlockInteraction {
  private chunkManager: ChunkManager;
  private player: PlayerController;
  private inventory: Inventory;
  private entities: Entity[] = [];
  private targetOutline: THREE.LineSegments | null = null;
  private scene: THREE.Scene;

  // Breaking state
  private breakingBlock: THREE.Vector3 | null = null;
  private breakProgress: number = 0;
  private breakTime: number = 0;
  private isLeftDown: boolean = false;

  // Attack state
  private attackCooldown: number = 0;
  private attackRate: number = 0.4; // seconds between attacks

  // Placement cooldown
  private lastPlaceTime: number = 0;
  private placeCooldown: number = 0.2;

  // Item use state (eating, etc.)
  private useState: UseState = createUseState();
  private isRightDown: boolean = false;

  onBlockBroken?: (blockId: number) => void;

  /** Called after any block edit (break or place) with world coords and new block ID */
  onBlockEdit?: (wx: number, wy: number, wz: number, blockId: number) => void;

  /** Called when a villager trade should be attempted */
  onVillagerInteract?: (villager: VillagerEntity) => boolean;

  setEntities(entities: Entity[]): void {
    this.entities = entities;
  }

  /** Find the closest entity within attack range that intersects the camera ray */
  findTargetEntity(): Entity | null {
    if (this.entities.length === 0) return null;
    const origin = this.player.getEyePosition();
    const dir = this.player.getLookDirection();
    let closest: Entity | null = null;
    let closestDist = 4.0; // attack reach

    for (const entity of this.entities) {
      if (entity.state.dead) continue;
      const pos = entity.state.position;
      // Simple sphere-AABB check against entity bounds
      const center = new THREE.Vector3(pos.x, pos.y + 0.6, pos.z);
      const radius = 0.8;
      // Ray-sphere intersection
      const oc = origin.clone().sub(center);
      const a = dir.dot(dir);
      const b = 2.0 * oc.dot(dir);
      const c = oc.dot(oc) - radius * radius;
      const discriminant = b * b - 4 * a * c;
      if (discriminant < 0) continue;
      const t = (-b - Math.sqrt(discriminant)) / (2.0 * a);
      if (t > 0 && t < closestDist) {
        closestDist = t;
        closest = entity;
      }
    }
    return closest;
  }

  constructor(scene: THREE.Scene, chunkManager: ChunkManager, player: PlayerController, inventory: Inventory) {
    this.scene = scene;
    this.chunkManager = chunkManager;
    this.player = player;
    this.inventory = inventory;

    // Setup mouse events for block interaction
    const canvas = scene.parent; // not reliable; use window for events
    window.addEventListener('mousedown', (e) => {
      if (!this.player.isPointerLocked()) return;
      if (e.button === 0) {
        this.isLeftDown = true;
      }
      // Handle right-click on mousedown
      if (e.button === 2) {
        e.preventDefault();
        this.isRightDown = true;
        // Check if there is a villager to interact with
        if (this.tryVillagerInteract()) return;
        // Check if we can place a block; if not, start item use
        const target = this.raycast();
        if (target) {
          this.placeBlock();
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.isLeftDown = false;
        this.breakingBlock = null;
        this.breakProgress = 0;
        this.updateBreakProgressUI();
      }
      if (e.button === 2) {
        this.isRightDown = false;
      }
    });

    // Aggressively prevent context menu when pointer is locked
    window.addEventListener('contextmenu', (e) => {
      if (this.player.isPointerLocked()) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    document.addEventListener('contextmenu', (e) => {
      if (this.player.isPointerLocked()) {
        e.preventDefault();
      }
    });

    this.createOutline();
  }

  private createOutline(): void {
    const geo = new THREE.BoxGeometry(1.002, 1.002, 1.002);
    const edges = new THREE.EdgesGeometry(geo);
    const mat = new THREE.LineBasicMaterial({ color: 0x000000, depthTest: true, depthWrite: false });
    this.targetOutline = new THREE.LineSegments(edges, mat);
    this.targetOutline.visible = false;
    this.targetOutline.renderOrder = 1;
    this.scene.add(this.targetOutline);
  }

  raycast(): BlockTarget | null {
    const origin = this.player.getEyePosition();
    const dir = this.player.getLookDirection();

    // DDA voxel traversal
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);

    const stepX = Math.sign(dir.x) || 1;
    const stepY = Math.sign(dir.y) || 1;
    const stepZ = Math.sign(dir.z) || 1;

    const tDeltaX = Math.abs(1 / (dir.x || 0.0001));
    const tDeltaY = Math.abs(1 / (dir.y || 0.0001));
    const tDeltaZ = Math.abs(1 / (dir.z || 0.0001));

    let tMaxX = (dir.x > 0 ? (x + 1 - origin.x) : (origin.x - x)) * tDeltaX;
    let tMaxY = (dir.y > 0 ? (y + 1 - origin.y) : (origin.y - y)) * tDeltaY;
    let tMaxZ = (dir.z > 0 ? (z + 1 - origin.z) : (origin.z - z)) * tDeltaZ;

    let prevX = x, prevY = y, prevZ = z;
    let faceNormal = new THREE.Vector3();

    for (let i = 0; i < MAX_STEPS; i++) {
      const blockId = this.chunkManager.getBlock(x, y, z);
      if (blockId !== BlockType.AIR) {
        // Skip fluid blocks (water, lava) — pass through them
        if (!isMineable(blockId)) {
          prevX = x; prevY = y; prevZ = z;
          // Step forward past the fluid
          if (tMaxX < tMaxY && tMaxX < tMaxZ) {
            if (tMaxX > REACH_DISTANCE) break;
            x += stepX;
            tMaxX += tDeltaX;
          } else if (tMaxY < tMaxZ) {
            if (tMaxY > REACH_DISTANCE) break;
            y += stepY;
            tMaxY += tDeltaY;
          } else {
            if (tMaxZ > REACH_DISTANCE) break;
            z += stepZ;
            tMaxZ += tDeltaZ;
          }
          continue;
        }
        faceNormal.set(0, 0, 0);
        if (prevX !== x) faceNormal.x = -stepX;
        else if (prevY !== y) faceNormal.y = -stepY;
        else if (prevZ !== z) faceNormal.z = -stepZ;

        return {
          position: new THREE.Vector3(x, y, z),
          faceNormal: faceNormal.clone(),
          blockId,
        };
      }

      prevX = x; prevY = y; prevZ = z;

      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        if (tMaxX > REACH_DISTANCE) break;
        x += stepX;
        tMaxX += tDeltaX;
      } else if (tMaxY < tMaxZ) {
        if (tMaxY > REACH_DISTANCE) break;
        y += stepY;
        tMaxY += tDeltaY;
      } else {
        if (tMaxZ > REACH_DISTANCE) break;
        z += stepZ;
        tMaxZ += tDeltaZ;
      }
    }

    return null;
  }

  update(dt: number): void {
    const target = this.raycast();
    const targetEntity = this.findTargetEntity();

    // Attack cooldown
    this.attackCooldown -= dt;

    // --- Item use (eating, etc.) ---
    this.updateItemUse(dt);

    // Update outline — position at block CENTER, not corner
    if (target && this.targetOutline) {
      this.targetOutline.position.set(
        target.position.x + 0.5,
        target.position.y + 0.5,
        target.position.z + 0.5
      );
      this.targetOutline.visible = true;
    } else if (this.targetOutline) {
      this.targetOutline.visible = false;
    }

    // Entity attack on left-click (priority over block breaking)
    if (this.isLeftDown && targetEntity && this.attackCooldown <= 0) {
      this.attackCooldown = this.attackRate;
      const dmg = 4;
      const knockback = targetEntity.state.position.clone()
        .sub(this.player.camera.position).normalize().multiplyScalar(4);
      knockback.y = 2;
      targetEntity.takeDamage(dmg, knockback);
      this.breakingBlock = null;
      this.breakProgress = 0;
      this.updateBreakProgressUI();
    }
    // Block breaking on left-click (only when not targeting entity)
    else if (this.isLeftDown && target && !targetEntity) {
      // Skip un-mineable blocks (water, lava)
      if (!isMineable(target.blockId)) {
        this.breakingBlock = null;
        this.breakProgress = 0;
        this.updateBreakProgressUI();
        return;
      }
      const blockPos = target.position;
      const bKey = `${blockPos.x},${blockPos.y},${blockPos.z}`;
      const breakKey = this.breakingBlock ? `${this.breakingBlock.x},${this.breakingBlock.y},${this.breakingBlock.z}` : '';

      if (breakKey !== bKey) {
        this.breakingBlock = blockPos.clone();
        this.breakProgress = 0;
        this.breakTime = 0;
      }

      const hardness = getBlockHardness(target.blockId);
      const toolSpeed = this.getToolSpeed(target.blockId);
      this.breakTime += dt * toolSpeed;
      this.breakProgress = Math.min(1, this.breakTime / hardness);
      this.updateBreakProgressUI();

      if (this.breakProgress >= 1) {
        // Break the block
        const wx = blockPos.x, wy = blockPos.y, wz = blockPos.z;
        this.chunkManager.setBlock(wx, wy, wz, BlockType.AIR);
        this.onBlockEdit?.(wx, wy, wz, BlockType.AIR);
        const drops = getBlockDrops(target.blockId);
        if (drops !== BlockType.AIR) {
          this.onBlockBroken?.(drops);
        }
        this.breakingBlock = null;
        this.breakProgress = 0;
        this.updateBreakProgressUI();
      }
    }
  }

  private getToolSpeed(blockId: number): number {
    const held = this.inventory.getSelected();
    if (held.isEmpty()) return 1.0;

    const blockProps = getBlockProps(blockId);
    const heldId = held.itemId;

    // Pickaxes
    if (blockProps.toolRequired === 'pickaxe') {
      if (heldId === BlockType.WOODEN_PICKAXE) return 2.0;
      if (heldId === BlockType.STONE_PICKAXE) return 4.0;
      if (heldId === BlockType.IRON_PICKAXE) return 6.0;
      return 0.5; // Wrong tool = slower
    }

    // Axes
    if (blockProps.toolRequired === 'axe') {
      // Use pickaxe items as makeshift axe for now
      if (heldId === BlockType.WOODEN_PICKAXE) return 1.5;
      if (heldId === BlockType.STONE_PICKAXE) return 2.5;
      if (heldId === BlockType.IRON_PICKAXE) return 4.0;
      return 0.7; // Wrong tool
    }

    return 1.0; // Default speed for hand
  }

  private updateBreakProgressUI(): void {
    const el = document.getElementById('block-break-progress');
    if (!el) return;
    if (this.breakProgress > 0) {
      el.style.display = 'block';
      // Draw break progress as a cracked overlay
      const ctx = (el as HTMLCanvasElement)?.getContext?.('2d');
      // Simple CSS-based break progress
      el.style.background = `rgba(0,0,0,${this.breakProgress * 0.6})`;
      el.style.border = '1px solid #fff';
    } else {
      el.style.display = 'none';
    }
  }

  placeBlock(): void {
    const now = performance.now() / 1000;
    if (now - this.lastPlaceTime < this.placeCooldown) return;
    this.lastPlaceTime = now;

    // Get the selected item from inventory
    const held = this.inventory.getSelected();
    if (held.isEmpty()) return;

    const blockId = held.itemId;
    // Only placesolid, placeable blocks (not items, not fluids)
    if (!isPlaceable(blockId)) return;

    const target = this.raycast();
    if (!target) return;

    const placePos = target.position.clone().add(target.faceNormal);

    // Check if placement cell is already occupied
    const existingBlock = this.chunkManager.getBlock(
      Math.floor(placePos.x), Math.floor(placePos.y), Math.floor(placePos.z)
    );
    if (existingBlock !== BlockType.AIR) return;

    // Don't place inside player
    const playerPos = this.player.state.position;
    const halfW = 0.3;
    const playerMin = new THREE.Vector3(playerPos.x - halfW, playerPos.y, playerPos.z - halfW);
    const playerMax = new THREE.Vector3(playerPos.x + halfW, playerPos.y + 1.8, playerPos.z + halfW);

    if (
      placePos.x + 1 > playerMin.x && placePos.x < playerMax.x &&
      placePos.y + 1 > playerMin.y && placePos.y < playerMax.y &&
      placePos.z + 1 > playerMin.z && placePos.z < playerMax.z
    ) {
      return;
    }

    // Place the block and decrement inventory
    const success = this.inventory.removeItem(this.inventory.selectedSlot, 1);
    if (!success) return;

    const px = Math.floor(placePos.x), py = Math.floor(placePos.y), pz = Math.floor(placePos.z);
    this.chunkManager.setBlock(px, py, pz, blockId);
    this.onBlockEdit?.(px, py, pz, blockId);
  }

  /**
   * Tick the item-use (eating) state.
   * Called every frame while the game is active.
   */
  private updateItemUse(dt: number): void {
    const held = this.inventory.getSelected();
    const itemId = held.isEmpty() ? 0 : held.itemId;

    // Cancel if we don't have a usable item or no right-click
    if (!hasItemUse(itemId) || !this.isRightDown) {
      // Cancel existing use
      if (this.useState.phase as any === 1) { // InProgress
        this.useState.phase = 3 as any; // Cancelled
        this.useState.progress = 0;
      }
      return;
    }

    // Don't use items while targeting a block (placement takes priority)
    const target = this.raycast();
    if (target) return;

    // Tick the use
    const result = tickUse(
      this.useState,
      itemId,
      this.inventory.selectedSlot,
      this.player.state.hunger,
      dt,
      this.isRightDown,
    );

    // Apply result
    if (result.hunger !== this.player.state.hunger) {
      this.player.state.hunger = result.hunger;
    }
    if (result.itemConsumed > 0) {
      this.inventory.removeItem(this.inventory.selectedSlot, result.itemConsumed);
    }

    // Show use progress on the hotbar
    this.updateUseProgressUI();
  }

  private updateUseProgressUI(): void {
    const el = document.getElementById('block-break-progress');
    if (!el) return;
    if (this.useState.phase as any === 1 && this.useState.progress > 0) {
      el.style.display = 'block';
      el.style.background = `rgba(0,128,0,${this.useState.progress * 0.5})`;
      el.style.border = '1px solid #0f0';
    } else if (this.breakProgress <= 0) {
      el.style.background = `rgba(0,0,0,0)`;
      el.style.border = '1px solid #fff';
    }
  }

  /**
   * Try to interact with a nearby villager.
   * Returns true if a villager interaction was attempted.
   */
  private tryVillagerInteract(): boolean {
    const playerPos = this.player.state.position;
    for (const entity of this.entities) {
      if (entity instanceof VillagerEntity && !entity.state.dead) {
        const dist = entity.distanceTo(playerPos);
        if (dist < 4 && entity.canInteract()) {
          this.onVillagerInteract?.(entity);
          return true;
        }
      }
    }
    return false;
  }
}
