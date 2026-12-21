import * as THREE from 'three';
import { Entity } from './Entity';
import { AIController } from './AIController';
import { ChunkManager } from '../world/ChunkManager';
import { BlockType } from '../world/BlockRegistry';
import { Inventory } from '../inventory/Inventory';

// =========================================================================
// Villager entity
// =========================================================================

function createVillagerMesh(): THREE.Mesh {
  const group = new THREE.Group();
  const robeColor = 0x6B3A2E;
  const skin = 0xE8C8A0;
  const noseColor = 0xD0A070;

  // Body (robe)
  const bodyGeo = new THREE.BoxGeometry(0.6, 0.8, 0.4);
  const bodyMat = new THREE.MeshLambertMaterial({ color: robeColor });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.5;
  group.add(body);

  // Head
  const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const headMat = new THREE.MeshLambertMaterial({ color: skin });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.15;
  group.add(head);

  // Nose (big villager nose)
  const noseGeo = new THREE.BoxGeometry(0.18, 0.15, 0.15);
  const noseMat = new THREE.MeshLambertMaterial({ color: noseColor });
  const nose = new THREE.Mesh(noseGeo, noseMat);
  nose.position.set(0, 1.15, -0.28);
  group.add(nose);

  // Arms
  for (let sx = -1; sx <= 1; sx += 2) {
    const armGeo = new THREE.BoxGeometry(0.18, 0.6, 0.18);
    const arm = new THREE.Mesh(armGeo, bodyMat);
    arm.position.set(sx * 0.38, 0.5, 0);
    group.add(arm);
  }

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ visible: false }));
  mesh.add(group);
  return mesh;
}

export interface TradeOffer {
  costItem: number;
  costCount: number;
  rewardItem: number;
  rewardCount: number;
}

export class VillagerEntity extends Entity {
  public ai: AIController;
  public trades: TradeOffer[] = [];
  private wanderTimer: number = 0;
  private wanderDirection: THREE.Vector3 = new THREE.Vector3();
  private speed: number = 1.0;
  private fleeTimer: number = 0;
  private interactionCooldown: number = 0;

  constructor(chunkManager: ChunkManager, position: THREE.Vector3) {
    super(chunkManager, position, 20);
    this.mesh = createVillagerMesh();
    this.mesh.position.copy(position);
    this.ai = new AIController({
      speed: 1.0,
      sightRange: 8,
      fleeSpeedMultiplier: 2.0,
      fleeDistance: 6,
      attackRange: 0,
      attackCooldown: 0,
      attackDamage: 0,
      avoidWater: true,
    });

    // Default trades
    this.trades = [
      { costItem: BlockType.PLANKS, costCount: 8, rewardItem: BlockType.BREAD, rewardCount: 1 },
      { costItem: BlockType.COAL, costCount: 4, rewardItem: BlockType.STICK, rewardCount: 8 },
      { costItem: BlockType.STICK, costCount: 4, rewardItem: BlockType.APPLE, rewardCount: 1 },
    ];
  }

  createMesh(): THREE.Mesh { return this.mesh; }

  update(dt: number, playerPosition: THREE.Vector3): void {
    if (this.state.dead) {
      this.mesh.visible = false;
      return;
    }

    this.interactionCooldown = Math.max(0, this.interactionCooldown - dt);

    const dist = this.distanceTo(playerPosition);

    if (dist < 6) {
      // Flee from nearby hostile-like proximity
      this.fleeTimer = 3;
    }

    if (this.fleeTimer > 0) {
      this.fleeTimer -= dt;
      const away = this.state.position.clone().sub(playerPosition).normalize();
      if (this.state.grounded) {
        this.state.velocity.x = away.x * this.speed * 1.5;
        this.state.velocity.z = away.z * this.speed * 1.5;
      }
    } else {
      // Wander
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        this.wanderTimer = 2 + Math.random() * 3;
        const angle = Math.random() * Math.PI * 2;
        this.wanderDirection.set(Math.sin(angle), 0, Math.cos(angle));
      }
      if (this.state.grounded) {
        this.state.velocity.x = this.wanderDirection.x * this.speed * 0.5;
        this.state.velocity.z = this.wanderDirection.z * this.speed * 0.5;
      }
    }

    if (this.state.velocity.length() > 0.05) {
      this.state.yaw = Math.atan2(-this.state.velocity.x, -this.state.velocity.z);
    }
    this.mesh.rotation.y = this.state.yaw;

    this.applyPhysics(dt);
  }

  canInteract(): boolean {
    return this.interactionCooldown <= 0 && !this.state.dead;
  }

  /**
   * Execute a trade with the player.
   * Returns true if the trade was successful.
   */
  executeTrade(tradeIndex: number, playerInventory: Inventory): boolean {
    if (tradeIndex < 0 || tradeIndex >= this.trades.length) return false;
    const trade = this.trades[tradeIndex];

    // Check player has the cost
    const costSlot = playerInventory.slots.findIndex(
      s => s.itemId === trade.costItem && s.count >= trade.costCount
    );
    if (costSlot === -1) return false;

    // Check player can receive the reward
    const testInv = Inventory.deserialize(playerInventory.serialize(), 36);
    testInv.removeItem(costSlot, trade.costCount);
    const leftover = testInv.addItem(trade.rewardItem, trade.rewardCount);
    if (leftover > 0) return false;

    // Execute
    playerInventory.removeItem(costSlot, trade.costCount);
    playerInventory.addItem(trade.rewardItem, trade.rewardCount);
    this.interactionCooldown = 1.0;
    return true;
  }
}
