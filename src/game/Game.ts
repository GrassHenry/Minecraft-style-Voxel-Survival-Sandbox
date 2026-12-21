import * as THREE from 'three';
import { ChunkManager } from '../world/ChunkManager';
import { PlayerController } from '../player/PlayerController';
import { PlayerCollision } from '../player/PlayerCollision';
import { BlockInteraction } from '../player/BlockInteraction';
import { Inventory } from '../inventory/Inventory';
import { Crafting } from '../inventory/Crafting';
import { initFoodDefs } from '../inventory/ItemActions';
import { Hotbar } from '../ui/Hotbar';
import { InventoryUI } from '../ui/InventoryUI';
import { saveWorld, loadWorld, LoadWorldResult, WorldSave, serializeBlockEdits, CURRENT_SAVE_VERSION, coordToKey } from '../world/WorldStorage';
import { BlockType } from '../world/BlockRegistry';
import { chunkLocalToWorld, CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z } from '../world/Chunk';
import { Entity } from '../entities/Entity';
import { HostileMob } from '../entities/HostileMob';
import { PassiveMob } from '../entities/PassiveMob';
import { SpawnManager } from '../entities/SpawnManager';
import { PigEntity, CowEntity, ChickenEntity } from '../entities/Animals';
import { ZombieEntity, SkeletonEntity, SpiderEntity } from '../entities/Hostiles';
import { SquidEntity } from '../entities/Squid';
import { VillagerEntity } from '../entities/Villager';
import { HandRenderer } from '../ui/HandRenderer';
import { canActivateGlide, shouldStopGlide, applyGlidePhysics, applyRocketBoost } from '../player/GlidePhysics';
import { PlayerModel } from '../player/PlayerModel';
import { GameState } from './GameState';
import { FluidFlow } from '../world/FluidFlow';
import { MultiplayerManager, MultiplayerRole, ConnectionState, normalizeServerAddress } from '../multiplayer/MultiplayerManager';
import { RemotePlayer } from '../multiplayer/RemotePlayer';
import { DamageSource } from '../player/DamageSystem';

export class Game {
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public chunkManager: ChunkManager;
  public player: PlayerController;
  public collision: PlayerCollision;
  public blockInteraction: BlockInteraction;
  public inventory: Inventory;
  public crafting: Crafting;
  public hotbar: Hotbar;
  public inventoryUI: InventoryUI;
  public handRenderer: HandRenderer;
  public playerModel: PlayerModel;

  private clock: THREE.Clock;
  private running: boolean = true;
  private paused: boolean = false;
  private needsSave: boolean = false;
  private blockEdits: Map<string, number> = new Map();
  private seed: number;
  private entities: Entity[] = [];
  private timeOfDay: number = 0; // 0-1, 0=noon, 0.5=midnight
  private sunLight: THREE.DirectionalLight;
  private ambientLight: THREE.AmbientLight;
  private sunSprite: THREE.Sprite | null = null;
  private moonSprite: THREE.Sprite | null = null;
  private cloudMesh: THREE.Group | null = null;
  private entitySpawnTimer: number = 0;
  private regenTimer: number = 0;
  private hungerTimer: number = 0;
  private spawnManager: SpawnManager;
  private glideState = { isGliding: false, glideSpeed: 8.0 };
  private rocketTimer: number = 0;
  private impactFlashTimer: number = 0;
  /** Explicit UI/input state machine. Decoupled from pointerLockElement. */
  private gameState: GameState = GameState.Title;
  private fluidFlow: FluidFlow;
  /** LAN multi-player manager */
  public multiplayer: MultiplayerManager;
  private localPlayerName: string = 'Player';

  constructor() {
    this.seed = Math.floor(Math.random() * 1000000);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    document.body.prepend(this.renderer.domElement);

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb); // Sky blue
    this.scene.fog = new THREE.Fog(0x87ceeb, 60, 120);

    // Lighting
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    this.scene.add(this.ambientLight);

    this.sunLight = new THREE.DirectionalLight(0xffffff, 0.9);
    this.sunLight.position.set(100, 150, 50);
    this.scene.add(this.sunLight);

    // Sun sprite — always faces camera
    const sunCanvas = document.createElement('canvas');
    sunCanvas.width = 32;
    sunCanvas.height = 32;
    const sctx = sunCanvas.getContext('2d')!;
    const grad = sctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, '#ffff88');
    grad.addColorStop(0.4, '#ffdd44');
    grad.addColorStop(0.8, '#ff8800');
    grad.addColorStop(1, 'rgba(255,136,0,0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 32, 32);
    const sunTex = new THREE.CanvasTexture(sunCanvas);
    const sunMat = new THREE.SpriteMaterial({ map: sunTex, transparent: true, depthWrite: false });
    this.sunSprite = new THREE.Sprite(sunMat);
    this.sunSprite.scale.set(20, 20, 1);
    this.scene.add(this.sunSprite);

    // Moon sprite
    const moonCanvas = document.createElement('canvas');
    moonCanvas.width = 32;
    moonCanvas.height = 32;
    const mctx = moonCanvas.getContext('2d')!;
    const mgrad = mctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    mgrad.addColorStop(0, '#eeeeff');
    mgrad.addColorStop(0.5, '#ccccdd');
    mgrad.addColorStop(0.8, '#8888aa');
    mgrad.addColorStop(1, 'rgba(136,136,170,0)');
    mctx.fillStyle = mgrad;
    mctx.fillRect(0, 0, 32, 32);
    const moonTex = new THREE.CanvasTexture(moonCanvas);
    const moonMat = new THREE.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false });
    this.moonSprite = new THREE.Sprite(moonMat);
    this.moonSprite.scale.set(16, 16, 1);
    this.scene.add(this.moonSprite);

    // Cloud layer — simple white blobs at a fixed height
    this.cloudMesh = new THREE.Group();
    const cloudTexCanvas = document.createElement('canvas');
    cloudTexCanvas.width = 64;
    cloudTexCanvas.height = 64;
    const cctx = cloudTexCanvas.getContext('2d')!;
    cctx.fillStyle = 'rgba(255,255,255,0)';
    cctx.fillRect(0, 0, 64, 64);
    cctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 20; i++) {
      const cx = Math.random() * 64;
      const cy = Math.random() * 64;
      const r = 4 + Math.random() * 12;
      const cgrad = cctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      cgrad.addColorStop(0, 'rgba(255,255,255,0.9)');
      cgrad.addColorStop(1, 'rgba(255,255,255,0)');
      cctx.fillStyle = cgrad;
      cctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    const cloudTex = new THREE.CanvasTexture(cloudTexCanvas);
    const cloudMat = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, opacity: 0.6 });
    for (let i = 0; i < 8; i++) {
      const sprite = new THREE.Sprite(cloudMat.clone());
      const scale = 40 + Math.random() * 60;
      sprite.scale.set(scale, scale * 0.4, 1);
      sprite.position.set(
        (Math.random() - 0.5) * 200,
        80 + Math.random() * 10,
        (Math.random() - 0.5) * 200
      );
      sprite.userData = { baseX: sprite.position.x, baseZ: sprite.position.z, phase: Math.random() * Math.PI * 2 };
      this.cloudMesh.add(sprite);
    }
    this.scene.add(this.cloudMesh);

    // Camera
    this.camera = new THREE.PerspectiveCamera(
      70, window.innerWidth / window.innerHeight, 0.1, 200
    );

    // World
    this.chunkManager = new ChunkManager(this.scene, this.seed);
    this.chunkManager.blockEdits = this.blockEdits;

    // Spawn manager
    this.spawnManager = new SpawnManager(this.chunkManager);
    this.fluidFlow = new FluidFlow();
    // Register all terrain-generated fluid blocks as static (non-spreading).
    // This runs once per chunk immediately after terrain generation.
    this.chunkManager.onChunkGenerated = (cx: number, cz: number) => {
      const chunk = this.chunkManager.getChunk(cx, cz);
      if (!chunk) return;
      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        for (let ly = 0; ly < CHUNK_SIZE_Y; ly++) {
          for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
            const idx = ly * CHUNK_SIZE_X * CHUNK_SIZE_Z + lz * CHUNK_SIZE_X + lx;
            const bid = chunk.blocks[idx];
            if (bid === BlockType.WATER || bid === BlockType.LAVA) {
              const wx = cx * CHUNK_SIZE_X + lx;
              const wz = cz * CHUNK_SIZE_Z + lz;
              this.fluidFlow.markStatic(wx, ly, wz, bid);
            }
          }
        }
      }
    };
    this.multiplayer = new MultiplayerManager({
      onRemotePlayerJoin: (rp: RemotePlayer) => {
        this.scene.add(rp.group);
      },
      onRemotePlayerLeave: (_id: number) => {
        // Remote player scene removal handled in updateEntities
      },
      onRemoteBlockEdit: (wx: number, wy: number, wz: number, blockId: number) => {
        this.chunkManager.setBlock(wx, wy, wz, blockId);
        this.recordBlockEdit(wx, wy, wz, blockId);
      },
      onChatMessage: (fromId: number, text: string) => {
        this.showActionBarMessage(`[${fromId}] ${text}`);
      },
    });
    this.multiplayer.onConnectionChange = (state: ConnectionState, error: string) => {
      const statusEl = document.getElementById('lan-status');
      if (state === ConnectionState.Connecting) {
        if (statusEl) { statusEl.textContent = 'Connecting...'; statusEl.style.color = '#aaa'; }
      } else if (state === ConnectionState.Connected) {
        if (statusEl) {
          if (this.multiplayer.role === 'host') {
            statusEl.textContent = 'Hosting — others can join';
          } else {
            statusEl.textContent = 'Connected to host';
          }
          statusEl.style.color = '#4a4';
        }
        // Client enters the shared world when join_ack arrives
        if (this.multiplayer.role === 'client') {
          this.startNewGame(this.multiplayer.seed);
        }
      } else if (state === ConnectionState.Failed) {
        if (statusEl) { statusEl.textContent = error; statusEl.style.color = '#f44'; }
        this.showActionBarMessage(error);
      }
      this.updateLanUI();
    };
    this.spawnManager.setupDefaultRules();
    this.spawnManager.addRule({
      entityType: 'pig', weight: 2, minDistance: 15, maxDistance: 35,
      minY: 10, maxY: 128, spawnMode: 'land', minLightLevel: 0.2, maxGroupSize: 2,
      factory: (cm, pos) => new PigEntity(cm, pos),
    });
    this.spawnManager.addRule({
      entityType: 'cow', weight: 2, minDistance: 15, maxDistance: 35,
      minY: 10, maxY: 128, spawnMode: 'land', minLightLevel: 0.2, maxGroupSize: 2,
      factory: (cm, pos) => new CowEntity(cm, pos),
    });
    this.spawnManager.addRule({
      entityType: 'chicken', weight: 2, minDistance: 15, maxDistance: 35,
      minY: 10, maxY: 128, spawnMode: 'land', minLightLevel: 0.2, maxGroupSize: 3,
      factory: (cm, pos) => new ChickenEntity(cm, pos),
    });

    // Hostile mobs
    this.spawnManager.addRule({
      entityType: 'zombie', weight: 3, minDistance: 10, maxDistance: 30,
      minY: 5, maxY: 128, spawnMode: 'land', minLightLevel: -1, maxGroupSize: 3,
      factory: (cm, pos) => new ZombieEntity(cm, pos),
    });
    this.spawnManager.addRule({
      entityType: 'skeleton', weight: 2, minDistance: 10, maxDistance: 30,
      minY: 5, maxY: 128, spawnMode: 'land', minLightLevel: -1, maxGroupSize: 2,
      factory: (cm, pos) => new SkeletonEntity(cm, pos),
    });
    this.spawnManager.addRule({
      entityType: 'spider', weight: 2, minDistance: 10, maxDistance: 30,
      minY: 5, maxY: 128, spawnMode: 'land', minLightLevel: -1, maxGroupSize: 2,
      factory: (cm, pos) => new SpiderEntity(cm, pos),
    });

    // Aquatic
    this.spawnManager.addRule({
      entityType: 'squid', weight: 2, minDistance: 10, maxDistance: 40,
      minY: 5, maxY: 44, spawnMode: 'water', minLightLevel: -1, maxGroupSize: 3,
      factory: (cm, pos) => new SquidEntity(cm, pos),
    });

    // Villagers (rare, small groups)
    this.spawnManager.addRule({
      entityType: 'villager', weight: 1, minDistance: 20, maxDistance: 45,
      minY: 10, maxY: 128, spawnMode: 'land', minLightLevel: 0.3, maxGroupSize: 1,
      factory: (cm, pos) => new VillagerEntity(cm, pos),
    });

    // Player
    const spawnPos = this.findSpawnPosition();
    this.player = new PlayerController(this.camera, spawnPos, 0, 0);
    this.player.setChunkManager(this.chunkManager);

    // Collision
    this.collision = new PlayerCollision(this.chunkManager);

    // Inventory & crafting
    this.inventory = new Inventory(36);

    // Block interaction
    this.blockInteraction = new BlockInteraction(this.scene, this.chunkManager, this.player, this.inventory);
    this.blockInteraction.onBlockBroken = (blockId) => {
      this.inventory.addItem(blockId, 1);
      this.hotbar.render();
    };
    this.blockInteraction.onBlockEdit = (wx, wy, wz, blockId) => {
      this.recordBlockEdit(wx, wy, wz, blockId);
      this.multiplayer.sendBlockEdit(wx, wy, wz, blockId);
      // Register fluid sources for player-placed blocks;
      // unmark static when breaking
      if (blockId === BlockType.WATER || blockId === BlockType.LAVA) {
        this.fluidFlow.registerSource(wx, wy, wz, blockId);
      } else {
        this.fluidFlow.unmarkStatic(wx, wy, wz);
      }
    };
    this.crafting = new Crafting();

    // UI
    this.hotbar = new Hotbar(this.inventory);
    this.inventoryUI = new InventoryUI(this.inventory, this.crafting);
    this.handRenderer = new HandRenderer(this.camera, this.scene, this.inventory);

    // Player model (visible only in third-person)
    this.playerModel = new PlayerModel(this.player);
    this.scene.add(this.playerModel.group);

    // Give some starter items
    this.inventory.addItem(BlockType.PLANKS, 16);
    this.inventory.addItem(BlockType.STICK, 8);
    this.inventory.addItem(BlockType.APPLE, 4);
    this.inventory.addItem(BlockType.BREAD, 2);
    this.inventory.addItem(BlockType.GLIDER, 1);
    this.inventory.addItem(BlockType.FIREWORK_ROCKET, 16);
    this.hotbar.render();

    // =====================================================================
    // State-machine input wiring
    // =====================================================================

    // pointerlockchange handler — does NOT close UI overlays.
    this.player.onPointerLockChange = (locked: boolean) => {
      if (this.gameState === GameState.UiOpen) {
        // UI stays open regardless of pointer lock state.
        // If lock was regained while UI is open (e.g. trade close with gesture),
        // transition back to PlayingLocked once the UI hides itself.
        return;
      }
      if (this.gameState === GameState.AwaitingResume && locked) {
        // Lock successfully reacquired via click-to-resume
        this.unblockInventoryInput();
        this.setGameState(GameState.PlayingLocked);
        this.hideClickToResume();
        return;
      }
      if (this.gameState === GameState.PlayingLocked && !locked) {
        // Browser-initiated lock loss
        this.setGameState(GameState.AwaitingResume);
        this.showClickToResume();
        return;
      }
    };

    // E key toggle
    this.player.setInventoryToggleCallback(() => {
      if (this.gameState === GameState.PlayingLocked || this.gameState === GameState.AwaitingResume) {
        this.inventoryUI.show();
        this.setGameState(GameState.UiOpen);
        this.player.exitPointerLock();
        this.hideClickToResume();
        this.blockInventoryInput();
      } else if (this.gameState === GameState.UiOpen) {
        this.inventoryUI.hide();
        this.hideClickToResume();
        this.setGameState(GameState.AwaitingResume);
        this.showClickToResume();
        this.unblockInventoryInput();
      }
    });

    // Escape: close UI if open, otherwise let browser handle pointer lock loss
    document.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (this.gameState === GameState.UiOpen) {
          if (this.activeVillager) {
            this.hideTradeUI();
          } else {
            this.inventoryUI.hide();
          }
          this.unblockInventoryInput();
          this.hideClickToResume();
          this.setGameState(GameState.AwaitingResume);
          this.showClickToResume();
        }
      }
      if (e.code === 'KeyT' && !e.repeat && this.gameState === GameState.PlayingLocked) {
        this.showTimeMessage();
      }
      // G toggles Creative mode (only when unlocked)
      if (e.code === 'KeyG' && !e.repeat && this.gameState === GameState.PlayingLocked) {
        this.player.state.flying = !this.player.state.flying;
        if (this.player.state.flying) {
          // Clear vertical velocity when enabling flight to avoid fall damage
          this.player.state.velocity.y = 0;
          this.showActionBarMessage('CREATIVE MODE');
        } else {
          this.showActionBarMessage('SURVIVAL MODE');
        }
      }
    });

    // Click-to-resume: only requests pointer lock when awaiting resume.
    document.addEventListener('click', () => {
      if (!this.running) return;
      if (this.gameState === GameState.AwaitingResume) {
        this.player.requestPointerLock();
        this.unblockInventoryInput();
        this.setGameState(GameState.PlayingLocked);
        this.hideClickToResume();
      }
    }, { once: false });

    document.addEventListener('pointerlockerror', () => {
      if (this.gameState === GameState.PlayingLocked && !document.pointerLockElement) {
        this.setGameState(GameState.AwaitingResume);
        this.showClickToResume();
      }
    });

    // Setup save/load/respawn buttons
    document.getElementById('new-world-btn')?.addEventListener('click', () => {
      this.startNewGame();
    });
    document.getElementById('continue-btn')?.addEventListener('click', () => {
      this.loadGame();
    });
    document.getElementById('respawn-btn')?.addEventListener('click', () => {
      this.respawn();
    });

    // LAN host/join
    document.getElementById('lan-host-btn')?.addEventListener('click', () => {
      this.startHosting();
    });
    document.getElementById('lan-join-btn')?.addEventListener('click', () => {
      this.joinServer();
    });
    document.getElementById('lan-disconnect-btn')?.addEventListener('click', () => {
      this.disconnectMultiplayer();
    });

    // Click-to-resume: reacquire pointer lock when the player clicks
    // the game canvas, if pointer isn't locked and no UI is showing.
    document.addEventListener('click', () => {
      if (!this.running) return;
      if (document.pointerLockElement === document.body) return;
      if (this.inventoryUI?.isVisible() || this.activeVillager) return;
      const ts = document.getElementById('title-screen');
      if (ts?.classList.contains('open')) return;
      this.player.requestPointerLock();
    }, { once: false });

    // Window resize
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.clock = new THREE.Clock();

    // Init food definitions
    initFoodDefs();

    // Auto-save every 30 seconds (fallback)
    setInterval(() => {
      if (this.needsSave) {
        this.saveGame();
        this.needsSave = false;
      }
    }, 30000);

    // Flush dirty state when page is hidden (tab switch, minimize)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.needsSave) {
        this.saveGameImmediate();
      }
    });
  }

  private findSpawnPosition(): THREE.Vector3 {
    // Load the chunk at spawn to ensure terrain exists for collision
    const cx = 0, cz = 0;
    this.chunkManager.getOrCreateChunk(cx, cz);
    const h = this.chunkManager.getSurfaceHeight(0, 0);
    return new THREE.Vector3(0.5, h + 2, 0.5);
  }

  /**
   * Handle a villager trade interaction.
   * Called when the player right-clicks near a villager.
   * Opens the trading UI.
   */
  private handleVillagerTrade(villager: VillagerEntity): boolean {
    this.activeVillager = villager;
    this.showTradeUI();
    return true;
  }

  private activeVillager: VillagerEntity | null = null;

  private showTradeUI(): void {
    const ui = document.getElementById('trade-ui');
    if (!ui || !this.activeVillager) return;
    ui.classList.add('open');
    this.renderTradeList();
    this.player.exitPointerLock();
    this.setGameState(GameState.UiOpen);
  }

  private hideTradeUI(): void {
    const ui = document.getElementById('trade-ui');
    if (ui) ui.classList.remove('open');
    this.activeVillager = null;
    this.setGameState(GameState.AwaitingResume);
    this.showClickToResume();
  }

  private renderTradeList(): void {
    const list = document.getElementById('trade-list');
    if (!list || !this.activeVillager) return;
    const villager = this.activeVillager;
    list.innerHTML = '';
    villager.trades.forEach((trade, i) => {
      const costSlot = this.inventory.slots.find(
        s => s.itemId === trade.costItem && s.count >= trade.costCount
      );
      const canAfford = costSlot !== undefined;
      const row = document.createElement('div');
      row.className = 'trade-row ' + (canAfford ? 'affordable' : 'unaffordable');
      row.textContent = `${trade.costCount}x Item${trade.costItem} → ${trade.rewardCount}x Item${trade.rewardItem}`;
      if (canAfford) {
        row.addEventListener('click', () => {
          if (this.activeVillager && this.activeVillager.executeTrade(i, this.inventory)) {
            this.hotbar.render();
            this.renderTradeList();
          }
        });
      }
      list.appendChild(row);
    });
    // Close button
    const closeBtn = document.getElementById('close-trade-btn');
    if (closeBtn) {
      closeBtn.onclick = () => this.hideTradeUI();
    }
  }

  /**
   * Start a new game with a fresh world.
   *
   * @param seed Optional world seed. When omitted, generates a random seed.
   * Used by multiplayer clients to match the host's world.
   */
  private async startNewGame(seed?: number): Promise<void> {
    // 1. Generate the new world identity (use provided seed or random)
    this.seed = seed !== undefined ? seed : Math.floor(Math.random() * 1000000);

    // 2. Reset all player/state/inventory/edits
    this.player.state.health = 20;
    this.player.state.hunger = 20;
    this.player.state.dead = false;
    this.timeOfDay = 0;
    this.blockEdits.clear();

    // 3. Reset inventory
    this.inventory = new Inventory(36);
    this.inventory.addItem(BlockType.PLANKS, 16);
    this.inventory.addItem(BlockType.STICK, 8);
    this.hotbar = new Hotbar(this.inventory);
    this.inventoryUI = new InventoryUI(this.inventory, this.crafting);
    this.handRenderer = new HandRenderer(this.camera, this.scene, this.inventory);

    // 4. Clear scene state
    this.clearEntities();
    this.clearSceneMeshes();

    // 5. Rebuild chunk manager with new seed
    this.chunkManager = new ChunkManager(this.scene, this.seed);
    this.chunkManager.blockEdits = this.blockEdits;
    this.collision = new PlayerCollision(this.chunkManager);

    // 6. Rebuild block interaction with wire-up
    this.blockInteraction = new BlockInteraction(this.scene, this.chunkManager, this.player, this.inventory);
    this.blockInteraction.onBlockBroken = (blockId) => {
      this.inventory.addItem(blockId, 1);
      this.hotbar.render();
    };
    this.blockInteraction.onBlockEdit = (wx, wy, wz, blockId) => {
      this.recordBlockEdit(wx, wy, wz, blockId);
      this.multiplayer.sendBlockEdit(wx, wy, wz, blockId);
      if (blockId === BlockType.WATER || blockId === BlockType.LAVA) {
        this.fluidFlow.registerSource(wx, wy, wz, blockId);
      } else {
        this.fluidFlow.unmarkStatic(wx, wy, wz);
      }
    };

    // 7. Position at spawn
    const pos = this.findSpawnPosition();
    this.player.state.position.copy(pos);
    this.player.state.velocity.set(0, 0, 0);
    this.chunkManager.update(pos.x, pos.z);
    this.chunkManager.blockEdits = this.blockEdits;

    // 8. Build the new WorldSave and atomically replace the stored world.
    //    IndexedDB put() on an existing key replaces it in one operation.
    const newWorldSave: WorldSave = {
      seed: this.seed,
      blockEdits: {}, // clean slate
      playerPosition: [pos.x, pos.y, pos.z],
      playerYaw: this.player.state.yaw,
      playerPitch: this.player.state.pitch,
      inventory: this.inventory.serialize(),
      selectedSlot: this.inventory.selectedSlot,
      health: this.player.state.health,
      hunger: this.player.state.hunger,
      timeOfDay: 0,
      version: CURRENT_SAVE_VERSION,
    };

    try {
      await saveWorld(newWorldSave);
      this.needsSave = false; // just saved
    } catch (e) {
      console.error('Failed to save new world:', e);
      // The game is already in new-world state in memory.
      // Mark dirty so the next timer/debounce retries the save.
      this.needsSave = true;
    }

    // 9. Show the game
    document.getElementById('title-screen')?.classList.remove('open');
    this.player.requestPointerLock();
    this.setGameState(GameState.AwaitingResume);
    this.showClickToResume();
    this.running = true;
  }

  /**
   * Load an existing game from IndexedDB.
   *
   * Behavior per {@link LoadWorldResult.status}:
   * - `ok`          → restore the world normally
   * - `empty`       → start a new game (no save exists)
   * - `unsupported` → log a compat message, STAY on title screen, do NOT
   *                    mutate or overwrite the stored save
   * - `corrupt`     → log the error, start a new game (corrupt data is
   *                    not meaningful to preserve)
   */
  private async loadGame(): Promise<void> {
    const result = await loadWorld();

    if (result.status === 'empty') {
      this.startNewGame();
      return;
    }

    if (result.status === 'unsupported') {
      console.error(
        `Cannot load save: version ${result.saveVersion} was created by a newer ` +
        `game version (current: ${result.currentVersion}). ` +
        `The stored save has NOT been modified. ` +
        `Update the game to load this world.`
      );
      // Stay on title screen — do NOT call startNewGame(), deleteWorld(), or saveWorld()
      return;
    }

    if (result.status === 'corrupt') {
      console.error('Save data is corrupt:', result.reason, '— starting a new game.');
      this.startNewGame();
      return;
    }

    // --- status === 'ok' ---
    const save = result.save;

    this.seed = save.seed;
    this.clearEntities();
    this.clearSceneMeshes();
    this.chunkManager = new ChunkManager(this.scene, this.seed);
    this.chunkManager.blockEdits = this.blockEdits;
    this.collision = new PlayerCollision(this.chunkManager);

    // Restore inventory FIRST so BlockInteraction has the correct reference
    this.inventory = Inventory.deserialize(save.inventory, 36);
    this.inventory.selectedSlot = save.selectedSlot;
    this.hotbar = new Hotbar(this.inventory);
    this.inventoryUI = new InventoryUI(this.inventory, this.crafting);
    this.handRenderer = new HandRenderer(this.camera, this.scene, this.inventory);

    this.blockInteraction = new BlockInteraction(this.scene, this.chunkManager, this.player, this.inventory);
    this.blockInteraction.onBlockBroken = (blockId) => {
      this.inventory.addItem(blockId, 1);
      this.hotbar.render();
    };
    this.blockInteraction.onBlockEdit = (wx, wy, wz, blockId) => {
      this.recordBlockEdit(wx, wy, wz, blockId);
      this.multiplayer.sendBlockEdit(wx, wy, wz, blockId);
      if (blockId === BlockType.WATER || blockId === BlockType.LAVA) {
        this.fluidFlow.registerSource(wx, wy, wz, blockId);
      } else {
        this.fluidFlow.unmarkStatic(wx, wy, wz);
      }
    };

    // Restore block edits (migrateSave already ensures blockEdits is a valid Record)
    this.blockEdits.clear();
    if (typeof save.blockEdits === 'object' && save.blockEdits !== null) {
      for (const key of Object.keys(save.blockEdits)) {
        const id = (save.blockEdits as Record<string, number>)[key];
        if (typeof id === 'number') {
          this.blockEdits.set(key, id);
        }
      }
    }
    this.applyBlockEdits();

    // Restore player
    this.player.state.position.set(...save.playerPosition);
    this.player.state.yaw = save.playerYaw;
    this.player.state.pitch = save.playerPitch;
    this.player.state.velocity.set(0, 0, 0);

    // Restore v3 state
    this.player.state.gliderEquipped = save.gliderEquipped === true;
    this.player.cameraMode = typeof save.cameraMode === 'number' ? save.cameraMode : 0;
    this.player.state.isGliding = false; // never persist transient glide state

    document.getElementById('title-screen')?.classList.remove('open');
    this.player.requestPointerLock();
    this.setGameState(GameState.AwaitingResume);
    this.showClickToResume();
    this.running = true;
    this.needsSave = false;
  }

  private applyBlockEdits(): void {
    for (const [key, id] of this.blockEdits) {
      const parts = key.split(',');
      const wx = parseInt(parts[0]);
      const wy = parseInt(parts[1]);
      const wz = parseInt(parts[2]);
      if (isNaN(wx) || isNaN(wy) || isNaN(wz)) continue;
      this.chunkManager.setBlock(wx, wy, wz, id);
    }
  }

  /**
   * Record a player-initiated block edit.
   * Stores the final block state at the given world coordinate.
   * Overwrites any previous edit at the same position.
   * Does NOT write to storage immediately — triggers a debounced save
   * ~2s after the last edit, with a 30s fallback periodic save.
   */
  recordBlockEdit(wx: number, wy: number, wz: number, blockId: number): void {
    // Use integer coords (floor for floating-point safety)
    const ix = Math.floor(wx);
    const iy = Math.floor(wy);
    const iz = Math.floor(wz);
    const key = coordToKey(ix, iy, iz);
    this.blockEdits.set(key, blockId);
    this.scheduleDebouncedSave();
  }

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Schedule a save ~2 seconds after the last edit.
   * Repeated edits reset the timer so rapid mining/placing only
   * triggers one actual IndexedDB write.
   */
  private scheduleDebouncedSave(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.needsSave = true;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.needsSave) {
        this.saveGame();
        this.needsSave = false;
      }
    }, 2000);
  }

  /**
   * Immediate save for critical paths.
   * Bypasses the debounce timer.
   */
  private saveGameImmediate(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.needsSave = false;
    this.saveGame();
  }

  private saveGame(): void {
    const p = this.player.state.position;
    const blockEditsData = serializeBlockEdits(this.blockEdits);
    const save: WorldSave = {
      seed: this.seed,
      blockEdits: blockEditsData,
      playerPosition: [p.x, p.y, p.z],
      playerYaw: this.player.state.yaw,
      playerPitch: this.player.state.pitch,
      inventory: this.inventory.serialize(),
      selectedSlot: this.inventory.selectedSlot,
      health: this.player.state.health,
      hunger: this.player.state.hunger,
      timeOfDay: this.timeOfDay,
      version: CURRENT_SAVE_VERSION,
      gliderEquipped: this.player.state.gliderEquipped,
      cameraMode: this.player.cameraMode,
    };
    saveWorld(save).catch(e => {
      console.error('Save failed:', e);
      // Mark dirty again so the next timer/interval can retry
      this.needsSave = true;
    });
  }

  private clearEntities(): void {
    for (const entity of this.entities) {
      this.scene.remove(entity.mesh);
    }
    this.entities = [];
  }

  private clearSceneMeshes(): void {
    // Remove all chunk meshes from the scene
    const toRemove: THREE.Object3D[] = [];
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        toRemove.push(obj);
      }
    });
    for (const obj of toRemove) {
      this.scene.remove(obj);
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
      }
    }
  }

  private respawn(): void {
    this.player.state.dead = false;
    this.player.state.health = 20;
    this.player.state.hunger = 20;
    // Reset fall tracking, burning, attack timers
    (this.player as any)._fallStartY = undefined;
    this.collision['fallStartY'] = 0;
    this.collision['burnState'] = { isBurning: false, burnTimeRemaining: 0, burnDamageTimer: 0 };
    this.lastAttackTime.clear();
    const pos = this.findSpawnPosition();
    this.player.state.position.copy(pos);
    this.player.state.velocity.set(0, 0, 0);
    document.getElementById('death-screen')?.classList.remove('open');
    this.player.requestPointerLock();
    this.setGameState(GameState.AwaitingResume);
    this.showClickToResume();
  }

  // =========================================================================
  // State machine helpers
  // =========================================================================

  private setGameState(state: GameState): void {
    this.gameState = state;
  }

  private isUiOpen(): boolean {
    return this.gameState === GameState.UiOpen;
  }

  private showClickToResume(): void {
    let el = document.getElementById('click-to-resume');
    if (!el) {
      el = document.createElement('div');
      el.id = 'click-to-resume';
      el.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.3);z-index:150;color:#fff;font-family:monospace;font-size:20px;pointer-events:auto;cursor:pointer;';
      el.textContent = 'Click to resume';
      document.body.appendChild(el);
    }
    el.style.display = 'flex';
  }

  private hideClickToResume(): void {
    const el = document.getElementById('click-to-resume');
    if (el) el.style.display = 'none';
  }

  private blockInventoryInput(): void {
    this.player.inputDisabled = true;
  }

  private unblockInventoryInput(): void {
    this.player.inputDisabled = false;
  }

  /** Show a temporary message to the player about the current time of day */
  private showTimeMessage(): void {
    const hour = Math.floor(this.timeOfDay * 24 + 6) % 24;
    const period = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 === 0 ? 12 : hour % 12;
    const timeStr = `${displayHour}:00 ${period}`;
    const isNight = this.timeOfDay > 0.65 || this.timeOfDay < 0.15;
    const phase = isNight ? 'Night' : 'Day';
    this.showActionBarMessage(`${phase} — ${timeStr}`);
  }

  /** Show a temporary overlay message (action bar style) */
  private actionBarTimer: number = 0;
  private showActionBarMessage(msg: string): void {
    let el = document.getElementById('action-bar');
    if (!el) {
      el = document.createElement('div');
      el.id = 'action-bar';
      el.style.cssText = 'position:fixed;bottom:80px;left:50%;transform:translateX(-50%);color:#fff;font-family:monospace;font-size:16px;background:rgba(0,0,0,0.6);padding:8px 16px;border-radius:4px;z-index:200;pointer-events:none;transition:opacity 0.3s;';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    this.actionBarTimer = 3.0; // show for 3 seconds
  }

  start(): void {
    // Show title screen
    document.getElementById('title-screen')?.classList.add('open');

    // Check for existing save
    loadWorld().then(result => {
      const continueBtn = document.getElementById('continue-btn');
      if (continueBtn) {
        continueBtn.style.display = result.status === 'ok' ? 'inline-block' : 'none';
      }

      // Show LAN controls once save check completes
      const lanSection = document.getElementById('lan-section');
      if (lanSection) lanSection.style.display = 'block';
    });

    this.setGameState(GameState.Title);

    // Start game loop
    this.loop();
  }

  private loop(): void {
    requestAnimationFrame(() => this.loop());

    if (!this.running || this.paused) return;

    const dt = Math.min(this.clock.getDelta(), 0.1);

    // Death screen
    if (this.player.state.dead) {
      document.getElementById('death-screen')?.classList.add('open');
      return;
    }

    // Update player collision/movement (physics always runs for gravity,
    // but input is gated by the state machine so WASD/Space don't move
    // the character while inventory/trade is open).
    this.collision.update(this.player, dt);

    // --- Firework particles ---
    this.updateRocketParticles(dt);

    // Gliding (gated when UI open)
    if (this.gameState === GameState.PlayingLocked) {
      this.updateGliding(dt);
    }

    // Survival mechanics
    this.updateSurvival(dt);

    // Day/night cycle
    this.updateDayNight(dt);

    // Fluid flow
    this.fluidFlow.update(
      this.chunkManager, dt,
      this.player.state.position.x,
      this.player.state.position.z
    );
    this.fluidFlow.rebuildDirtyChunks(this.chunkManager);

    // Multiplayer state sync
    if (this.multiplayer.connectionState === ConnectionState.Connected) {
      this.multiplayer.sendLocalState(
        this.player.state.position,
        this.player.state.velocity,
        this.player.state.yaw,
        this.player.state.pitch,
        this.player.state.grounded,
        this.localPlayerName,
        this.player.state.health
      );
      this.multiplayer.update(dt);
    }

    // Update action bar fade
    if (this.actionBarTimer > 0) {
      this.actionBarTimer -= dt;
      if (this.actionBarTimer <= 0) {
        const el = document.getElementById('action-bar');
        if (el) el.style.opacity = '0';
      }
    }

    // Update entities
    this.updateEntities(dt);

    // Update chunk loading
    this.chunkManager.update(this.player.state.position.x, this.player.state.position.z);

    // Build dirty meshes
    this.chunkManager.rebuildDirty();

    // Keep block interaction in sync with current entities
    this.blockInteraction.setEntities(this.entities);

    // Handle block interaction — only while playing with pointer lock
    if (this.gameState === GameState.PlayingLocked) {
      this.blockInteraction.update(dt);
    }

    // Update hand
    const inputDir = this.player.getInputDirection();
    const isMoving = inputDir.length() > 0.1;
    const isMining = this.blockInteraction['isLeftDown'] || false;
    this.handRenderer.update(dt, isMoving, isMining, this.player.isThirdPerson());

    // Update player model (walk animation, position)
    this.playerModel.update(dt, this.scene);

    // Update camera
    this.player.updateCamera();

    // Render
    this.renderer.render(this.scene, this.camera);

    // Update UI
    this.updateSurvivalUI();

    // Underwater visual overlay
    this.updateUnderwaterOverlay();

    // Lava and burning visual overlays
    this.updateHazardOverlays();

    // Glider impact flash
    this.updateImpactFlash();

    // Survival UI
    this.updateSurvivalUI();
  }

  private updateUnderwaterOverlay(): void {
    const overlay = document.getElementById('underwater-overlay');
    if (!overlay) return;
    if (this.player.state.headUnderwater) {
      overlay.classList.add('active');
    } else {
      overlay.classList.remove('active');
    }
  }

  private updateHazardOverlays(): void {
    const lavaOverlay = document.getElementById('lava-overlay');
    const burnOverlay = document.getElementById('burning-overlay');

    if (lavaOverlay) {
      if (this.player.state.headInLava) {
        lavaOverlay.classList.add('active');
      } else {
        lavaOverlay.classList.remove('active');
      }
    }
    if (burnOverlay) {
      if (this.player.state.isBurning) {
        burnOverlay.classList.add('active');
      } else {
        burnOverlay.classList.remove('active');
      }
    }
  }

  /** Brief screen flash on glider impact. */
  private updateImpactFlash(): void {
    const impact = this.collision.lastImpact;
    if (impact.hadImpact && impact.damage > 0) {
      this.impactFlashTimer = 0.15;
      // Flash the screen by overlaying a red tint
      let el = document.getElementById('impact-flash');
      if (!el) {
        el = document.createElement('div');
        el.id = 'impact-flash';
        el.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(255,0,0,0.25);pointer-events:none;z-index:6;transition:opacity 0.1s;';
        document.body.appendChild(el);
      }
      el.style.opacity = '1';
    }

    if (this.impactFlashTimer > 0) {
      this.impactFlashTimer -= 0.016; // ~1 frame
      const el = document.getElementById('impact-flash');
      if (el && this.impactFlashTimer <= 0) {
        el.style.opacity = '0';
      }
    }
  }

  /**
   * Glider: equip from inventory when GLIDER item is selected.
   * Toggle: press F to equip/unequip glider (or right-click it in inventory).
   * Activate: press Space while falling with glider equipped.
   */
  private updateGliding(dt: number): void {
    const state = this.player.state;

    // Toggle glider equip via F key
    if (this.player.isKeyDown('KeyF') && this.gliderEquipDebounce <= 0) {
      this.gliderEquipDebounce = 0.5;
      // Check if player has a glider in inventory
      const hasGlider = this.inventory.slots.some(s => s.itemId === BlockType.GLIDER);
      if (hasGlider || state.gliderEquipped) {
        state.gliderEquipped = !state.gliderEquipped;
      }
    }
    this.gliderEquipDebounce = Math.max(0, (this.gliderEquipDebounce || 0) - dt);

    // Check water/lava state from PlayerController
    const bodyInWater = state.isSwimming || state.headUnderwater; // approximate
    const bodyInLava = state.headInLava;

    // Rocket cooldown
    this.rocketTimer = Math.max(0, this.rocketTimer - dt);

    // Activate glide
    if (!state.isGliding && this.player.isKeyDown('Space')) {
      if (canActivateGlide(state.grounded, state.gliderEquipped, bodyInWater, bodyInLava, state.isGliding)) {
        state.isGliding = true;
        this.glideState.isGliding = true;
        this.glideState.glideSpeed = 8.0;
      }
    }

    // Stop glide
    if (shouldStopGlide(state.grounded, bodyInWater, bodyInLava, state.isGliding)) {
      state.isGliding = false;
      this.glideState.isGliding = false;
    }

    // Apply glide physics
    if (state.isGliding) {
      const lookDir = this.player.getLookDirection();
      applyGlidePhysics(state.velocity, this.glideState, lookDir, dt);

      // Rocket boost
      if (this.player.isKeyDown('KeyR') && this.rocketTimer <= 0) {
        // Use rocket if available in inventory
        const rocketSlot = this.inventory.slots.findIndex(s => s.itemId === BlockType.FIREWORK_ROCKET && s.count > 0);
        if (rocketSlot >= 0) {
          this.inventory.removeItem(rocketSlot, 1);
          applyRocketBoost(state.velocity, this.glideState, lookDir);
          this.rocketTimer = 0.5;
          this.hotbar.render();
          this.spawnRocketParticles(state.position, lookDir);
        }
      }
    }

    // Ground-launched fireworks (KeyG outside gliding)
    if (!state.isGliding && this.player.isKeyDown('KeyG') && this.rocketTimer <= 0) {
      const rocketSlot = this.inventory.slots.findIndex(s => s.itemId === BlockType.FIREWORK_ROCKET && s.count > 0);
      if (rocketSlot >= 0) {
        this.inventory.removeItem(rocketSlot, 1);
        this.rocketTimer = 0.5;
        this.hotbar.render();
        this.launchGroundRocket(state.position);
      }
    }
  }
  private gliderEquipDebounce: number = 0;

  // =========================================================================
  // Firework rockets — visual effects
  // =========================================================================

  private rocketParticles: { mesh: THREE.Mesh; life: number; vel: THREE.Vector3 }[] = [];

  private spawnRocketParticles(pos: THREE.Vector3, dir: THREE.Vector3): void {
    for (let i = 0; i < 12; i++) {
      const geo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
      const mat = new THREE.MeshBasicMaterial({ color: Math.random() < 0.5 ? 0xff8800 : 0xffcc00 });
      const particle = new THREE.Mesh(geo, mat);
      particle.position.copy(pos).add(
        new THREE.Vector3((Math.random() - 0.5) * 0.5, Math.random() * 0.3, (Math.random() - 0.5) * 0.5)
      );
      this.scene.add(particle);
      this.rocketParticles.push({
        mesh: particle,
        life: 0.5 + Math.random() * 0.5,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 3 + dir.x * 2,
          Math.random() * 3 + dir.y * 2,
          (Math.random() - 0.5) * 3 + dir.z * 2
        ),
      });
    }
  }

  private launchGroundRocket(pos: THREE.Vector3): void {
    // Spawn rising rocket particles
    const origin = pos.clone();
    origin.y += 0.5;
    for (let i = 0; i < 20; i++) {
      const geo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
      const colors = [0xff0000, 0xff4400, 0xffaa00, 0xffff00, 0x00ff00, 0x00ffff, 0xff00ff];
      const mat = new THREE.MeshBasicMaterial({ color: colors[Math.floor(Math.random() * colors.length)] });
      const particle = new THREE.Mesh(geo, mat);
      particle.position.copy(origin).add(
        new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3)
      );
      this.scene.add(particle);
      this.rocketParticles.push({
        mesh: particle,
        life: 1.0 + Math.random() * 1.0,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 2,
          5 + Math.random() * 4,
          (Math.random() - 0.5) * 2
        ),
      });
    }
    // Explosion after delay
    setTimeout(() => {
      const burstOrigin = origin.clone();
      burstOrigin.y += 8;
      for (let i = 0; i < 30; i++) {
        const geo = new THREE.BoxGeometry(0.10, 0.10, 0.10);
        const colors = [0xff0000, 0xff8800, 0xffff00, 0xff00ff];
        const mat = new THREE.MeshBasicMaterial({ color: colors[Math.floor(Math.random() * colors.length)] });
        const particle = new THREE.Mesh(geo, mat);
        particle.position.copy(burstOrigin);
        this.scene.add(particle);
        const angle = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 4;
        this.rocketParticles.push({
          mesh: particle,
          life: 0.8 + Math.random() * 0.8,
          vel: new THREE.Vector3(
            Math.cos(angle) * speed,
            Math.random() * 4 - 1,
            Math.sin(angle) * speed
          ),
        });
      }
    }, 1200);
  }

  private updateRocketParticles(dt: number): void {
    this.rocketParticles = this.rocketParticles.filter(p => {
      p.life -= dt;
      if (p.life <= 0) {
        if (p.mesh.parent) this.scene.remove(p.mesh);
        p.mesh.geometry?.dispose();
        (p.mesh.material as THREE.Material).dispose();
        return false;
      }
      p.mesh.position.x += p.vel.x * dt;
      p.mesh.position.y += p.vel.y * dt;
      p.mesh.position.z += p.vel.z * dt;
      // Fade out
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, p.life);
      mat.transparent = true;
      return true;
    });
    // Cap particles
    if (this.rocketParticles.length > 300) {
      const toRemove = this.rocketParticles.splice(0, this.rocketParticles.length - 300);
      for (const p of toRemove) {
        if (p.mesh.parent) this.scene.remove(p.mesh);
        p.mesh.geometry?.dispose();
        (p.mesh.material as THREE.Material).dispose();
      }
    }
  }

  private updateSurvival(dt: number): void {
    const state = this.player.state;

    // Regeneration
    this.regenTimer += dt;
    if (this.regenTimer >= 4.0 && state.health < 20 && state.hunger >= 18) {
      state.health = Math.min(20, state.health + 1);
      this.regenTimer = 0;
    }

    // Hunger depletion
    this.hungerTimer += dt;
    if (this.hungerTimer >= 30.0) {
      state.hunger = Math.max(0, state.hunger - 1);
      this.hungerTimer = 0;
      if (state.hunger === 0) {
        state.health = Math.max(0, state.health - 1);
        if (state.health <= 0) state.dead = true;
      }
    }
  }

  private updateDayNight(dt: number): void {
    this.timeOfDay += dt * 0.01; // Full cycle in ~10 minutes
    if (this.timeOfDay > 1) this.timeOfDay -= 1;

    // Sun angle: 0=noon (high), 0.5=midnight (low)
    const sunAngle = this.timeOfDay * Math.PI * 2;
    const sunHeight = Math.sin(sunAngle);
    const brightness = 0.3 + Math.max(0, sunHeight) * 0.7;

    this.ambientLight.intensity = 0.2 + brightness * 0.4;
    this.sunLight.intensity = brightness * 0.9;
    this.sunLight.position.set(
      100 * Math.cos(sunAngle),
      150 * sunHeight,
      50
    );

    // Position sun and moon sprites opposite each other
    if (this.sunSprite) {
      this.sunSprite.position.set(
        80 * Math.cos(sunAngle),
        100 + 60 * sunHeight,
        40
      );
      this.sunSprite.visible = sunHeight > -0.1;
    }
    if (this.moonSprite) {
      const moonAngle = sunAngle + Math.PI;
      const moonHeight = Math.sin(moonAngle);
      this.moonSprite.position.set(
        80 * Math.cos(moonAngle),
        100 + 60 * moonHeight,
        40
      );
      this.moonSprite.visible = sunHeight < 0.1;
    }

    // Cloud drift
    if (this.cloudMesh) {
      this.cloudMesh.position.x = this.player.state.position.x;
      this.cloudMesh.position.z = this.player.state.position.z;
      this.cloudMesh.children.forEach((child, i) => {
        const data = child.userData;
        // Gentle horizontal drift
        child.position.x = data.baseX + Math.sin(dt * 0.1 * (i + 1) + data.phase) * 10;
        child.position.z = data.baseZ + Math.cos(dt * 0.08 * (i + 1) + data.phase) * 10;
        child.position.y = 80 + Math.sin(dt * 0.05 + data.phase) * 3;
      });
    }

    // Update sky color
    const skyR = Math.floor(0x87 * brightness + 0x10 * (1 - brightness));
    const skyG = Math.floor(0xce * brightness + 0x10 * (1 - brightness));
    const skyB = Math.floor(0xeb * brightness + 0x30 * (1 - brightness));
    (this.scene.background as THREE.Color).setRGB(skyR / 255, skyG / 255, skyB / 255);
  }

  private updateEntities(dt: number): void {
    // Time-based hostile spawn gating
    const isNight = this.timeOfDay > 0.65 || this.timeOfDay < 0.15;

    // Use SpawnManager for structured spawning
    // Pass time gate info (hostile spawns reduced during day)
    this.spawnManager.tick(dt, this.player.state.position, this.entities, (entity) => {
      // Daytime hostile spawn gate: reject hostile mobs during daytime
      const isHostile = (entity as any).entityType === 'zombie'
        || (entity as any).entityType === 'skeleton'
        || (entity as any).entityType === 'spider';
      if (isHostile && !isNight) {
        // Reject daytime hostile spawn
        return;
      }

      this.entities.push(entity);
      this.scene.add(entity.mesh);
      this.assignEntityDrops(entity);
      // Zombie/skeleton check for daylight burning
      if (isHostile && this.isSkyExposed(entity.state.position)) {
        this.startBurningIfDaylight(entity, isNight);
      }
    });

    // Legacy spawner removed — SpawnManager is the single spawn source

    const playerPos = this.player.state.position;

    for (const entity of this.entities) {
      entity.update(dt, playerPos);

      // Unified combat: check for attacking capability
      if (!entity.state.dead) {
        const attackDamage = this.getEntityAttackDamage(entity);
        const attackRange = this.getEntityAttackRange(entity);
        if (attackDamage > 0 && attackRange > 0) {
          const dist = entity.distanceTo(playerPos);
          if (dist < attackRange) {
            const attackCooldown = this.getEntityAttackCooldown(entity);
            if (attackCooldown <= 0) {
              this.setEntityAttackCooldown(entity);
              const knockback = playerPos.clone().sub(entity.state.position).normalize().multiplyScalar(5);
              knockback.y = 3;
              const dr = this.collision.damageSystem.takeDamage(
                this.player.state.health, attackDamage, DamageSource.HostileMob,
                {
                  position: this.player.state.position,
                  velocity: this.player.state.velocity,
                  grounded: this.player.state.grounded,
                  inWater: this.player.state.isSwimming || false,
                  inLava: this.player.state.headInLava || false,
                  fallDistance: 0,
                  verticalDrop: 0,
                  suffocating: false,
                  worldChunk: `${Math.floor(this.player.state.position.x / 16)},${Math.floor(this.player.state.position.z / 16)}`,
                },
              );
              this.player.state.health = dr.health;
              this.collision.lastDamageTaken = attackDamage;
              this.collision.lastDamageSource = entity.constructor?.name || 'entity';
              this.player.state.velocity.add(knockback);
              if (dr.dead) {
                this.player.state.health = 0;
                this.player.state.dead = true;
              }
            }
          }
        }

        // Skeleton arrow hits
        if (entity instanceof SkeletonEntity) {
          const arrowDamage = entity.checkArrowHits(playerPos);
          if (arrowDamage > 0) {
            const dr = this.collision.damageSystem.takeDamage(
              this.player.state.health, arrowDamage, DamageSource.Projectile,
              {
                position: this.player.state.position,
                velocity: this.player.state.velocity,
                grounded: this.player.state.grounded,
                inWater: this.player.state.isSwimming || false,
                inLava: this.player.state.headInLava || false,
                fallDistance: 0,
                verticalDrop: 0,
                suffocating: false,
                worldChunk: `${Math.floor(this.player.state.position.x / 16)},${Math.floor(this.player.state.position.z / 16)}`,
              },
            );
            this.player.state.health = dr.health;
            this.collision.lastDamageTaken = arrowDamage;
            this.collision.lastDamageSource = 'arrow';
            if (dr.dead) {
              this.player.state.health = 0;
              this.player.state.dead = true;
            }
          }
        }
      }
    }

    // Update skeleton projectile meshes in scene
    this.updateProjectiles();

    // Remove dead entities
    this.entities = this.entities.filter(e => {
      if (e.state.dead && e.mesh.parent) {
        this.scene.remove(e.mesh);
        return false;
      }
      return true;
    });
  }

  // =========================================================================
  // Entity capability queries (replaces instanceof checks)
  // =========================================================================

  private getEntityAttackDamage(entity: Entity): number {
    if (entity instanceof HostileMob) return entity.getAttackDamage();
    if (entity instanceof ZombieEntity) return 3;
    if (entity instanceof SpiderEntity) return 2;
    return 0;
  }

  private getEntityAttackRange(entity: Entity): number {
    if (entity instanceof HostileMob) return 1.8;
    if (entity instanceof ZombieEntity) return 1.5;
    if (entity instanceof SpiderEntity) return 1.5;
    return 0;
  }

  private lastAttackTime: Map<Entity, number> = new Map();
  private getEntityAttackCooldown(entity: Entity): number {
    const last = this.lastAttackTime.get(entity) ?? 0;
    const now = performance.now() / 1000;
    const cooldown = entity instanceof SpiderEntity ? 0.8 : 1.2;
    return (now - last) >= cooldown ? 0 : cooldown - (now - last);
  }

  private setEntityAttackCooldown(entity: Entity): void {
    this.lastAttackTime.set(entity, performance.now() / 1000);
  }

  private assignEntityDrops(entity: Entity): void {
    entity.onDeath = () => {
      // Configured drops take priority
      const drops = (entity as any).drops as { itemId: number; count: [number, number] }[] | undefined;
      if (drops && drops.length > 0) {
        for (const drop of drops) {
          const [min, max] = drop.count;
          const amount = min + Math.floor(Math.random() * (max - min + 1));
          this.inventory.addItem(drop.itemId, amount);
        }
      } else if (entity instanceof PassiveMob) {
        this.inventory.addItem(BlockType.PLANKS, Math.floor(Math.random() * 3) + 1);
      } else if (entity instanceof HostileMob) {
        this.inventory.addItem(BlockType.COAL, Math.floor(Math.random() * 3) + 1);
      } else {
        // Default: small coal drop for unknown entities
        this.inventory.addItem(BlockType.COAL, Math.floor(Math.random() * 2) + 1);
      }
      this.hotbar.render();
    };
  }

  // =========================================================================
  // Projectile management
  // =========================================================================

  private projectiles: { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; lifetime: number; hit: boolean; entity: Entity }[] = [];

  private updateProjectiles(): void {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    // Collect new arrows from skeleton entities
    for (const entity of this.entities) {
      if (entity instanceof SkeletonEntity && !entity.state.dead) {
        const arrows = entity.getArrows();
        for (const arrow of arrows) {
          // Only add arrows not already tracked
          const alreadyTracked = this.projectiles.some(p => (p as any)._arrowRef === arrow);
          if (!alreadyTracked && !arrow.hit) {
            (arrow as any)._arrowRef = true;
            this.projectiles.push({
              mesh: arrow.mesh,
              pos: arrow.position,
              vel: arrow.velocity,
              lifetime: 5,
              hit: false,
              entity,
            });
            this.scene.add(arrow.mesh);
          }
        }
      }
    }

    // Update all projectiles
    this.projectiles = this.projectiles.filter(p => {
      p.lifetime -= dt;
      if (p.lifetime <= 0 || p.hit) {
        if (p.mesh.parent) this.scene.remove(p.mesh);
        return false;
      }
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += p.vel.z * dt;
      p.mesh.position.copy(p.pos);

      // Terrain collision
      const blockId = this.chunkManager.getBlock(
        Math.floor(p.pos.x), Math.floor(p.pos.y), Math.floor(p.pos.z)
      );
      if (blockId !== BlockType.AIR && blockId !== BlockType.WATER) {
        if (p.mesh.parent) this.scene.remove(p.mesh);
        return false;
      }
      return true;
    });

    // Cap at 200
    if (this.projectiles.length > 200) {
      const toRemove = this.projectiles.splice(0, this.projectiles.length - 200);
      for (const p of toRemove) {
        if (p.mesh.parent) this.scene.remove(p.mesh);
      }
    }
  }

  /** Check if a position is exposed to the open sky */
  private isSkyExposed(pos: THREE.Vector3): boolean {
    for (let y = Math.floor(pos.y + 1); y < 128; y++) {
      const blockId = this.chunkManager.getBlock(Math.floor(pos.x), y, Math.floor(pos.z));
      if (blockId !== BlockType.AIR && blockId !== BlockType.WATER) return false;
    }
    return true;
  }

  /** Apply daylight burning to hostile entities */
  private startBurningIfDaylight(entity: Entity, isNight: boolean): void {
    if (isNight) return; // no burning at night
    const isType = (entity as any).entityType;
    if (isType !== 'zombie' && isType !== 'skeleton') return;
    // Apply burning damage — use a simple timer
    const key = entity;
    let timer = this.daylightBurnTimers.get(key) ?? 0;
    this.daylightBurnTimers.set(key, timer + 0.016);
    if ((this.daylightBurnTimers.get(key) ?? 0) >= 1.0) {
      this.daylightBurnTimers.set(key, 0);
      entity.takeDamage(2);
      // Visual feedback: entity mesh briefly reddens
      // (no overlay system for entities yet)
    }
  }
  private daylightBurnTimers: Map<Entity, number> = new Map();

  private spawnEntityNearPlayer(): void {
    // DISABLED — SpawnManager is the single spawn source
    // Method preserved for potential debug use only
  }

  private updateSurvivalUI(): void {
    const state = this.player.state;

    // Health bar
    const healthBar = document.getElementById('health-bar');
    if (healthBar) {
      let html = '';
      for (let i = 0; i < 10; i++) {
        const filled = i * 2 + 1 < state.health;
        const half = i * 2 + 1 === Math.ceil(state.health);
        html += `<span class="heart" style="color:${filled ? '#f44' : half ? '#f84' : '#444'}">♥</span>`;
      }
      healthBar.innerHTML = html;
    }

    // Hunger bar
    const hungerBar = document.getElementById('hunger-bar');
    if (hungerBar) {
      let html = '';
      for (let i = 0; i < 10; i++) {
        const filled = i * 2 + 1 < state.hunger;
        html += `<span class="food-icon" style="color:${filled ? '#d84' : '#444'}">🍖</span>`;
      }
      hungerBar.innerHTML = html;
    }

    // Game mode label
    const modeLabel = document.getElementById('game-mode-label');
    if (modeLabel) {
      modeLabel.textContent = state.flying ? 'CREATIVE' : 'SURVIVAL';
      modeLabel.style.color = state.flying ? '#4af' : '#fff';
    }
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  markDirty(): void {
    this.needsSave = true;
  }

  // =========================================================================
  // LAN Multi-player
  // =========================================================================

  startHosting(): void {
    const input = document.getElementById('lan-address') as HTMLInputElement;
    const nameInput = document.getElementById('lan-name') as HTMLInputElement;
    const rawAddr = input?.value?.trim() || '';
    const addr = normalizeServerAddress(rawAddr);
    if (!addr) {
      this.showActionBarMessage('Invalid server address. Use host:port format.');
      return;
    }
    this.localPlayerName = nameInput?.value?.trim() || 'Host';

    // Generate the world FIRST, then connect as host
    this.startNewGame();

    // Set local seed so it propagates to joining clients
    this.multiplayer._localSeed = this.seed;
    this.multiplayer.hostGame(addr, this.localPlayerName);
    this.updateLanUI();
  }

  joinServer(): void {
    const input = document.getElementById('lan-address') as HTMLInputElement;
    const nameInput = document.getElementById('lan-name') as HTMLInputElement;
    const rawAddr = input?.value?.trim() || '';
    const addr = normalizeServerAddress(rawAddr);
    if (!addr) {
      this.showActionBarMessage('Invalid server address. Use host:port format.');
      return;
    }
    this.localPlayerName = nameInput?.value?.trim() || 'Player';
    this.multiplayer.joinGame(addr, this.localPlayerName);

    // World generation happens once we receive join_ack (onConnectionChange → Connected)
    this.updateLanUI();
  }

  disconnectMultiplayer(): void {
    const statusEl = document.getElementById('lan-status');
    if (statusEl) { statusEl.textContent = ''; }
    // Cleanup remote player meshes from scene
    for (const [, rp] of this.multiplayer.remotePlayers) {
      this.scene.remove(rp.group);
      rp.dispose();
    }
    this.multiplayer.disconnect();
    this.updateLanUI();
  }

  private updateLanUI(): void {
    const hostBtn = document.getElementById('lan-host-btn') as HTMLButtonElement | null;
    const joinBtn = document.getElementById('lan-join-btn') as HTMLButtonElement | null;
    const disconnectBtn = document.getElementById('lan-disconnect-btn') as HTMLButtonElement | null;
    const addrInput = document.getElementById('lan-address') as HTMLInputElement | null;
    const nameInput = document.getElementById('lan-name') as HTMLInputElement | null;

    const isIdle = this.multiplayer.connectionState === ConnectionState.Idle ||
                   this.multiplayer.connectionState === ConnectionState.Failed;

    if (hostBtn) hostBtn.disabled = !isIdle;
    if (joinBtn) joinBtn.disabled = !isIdle;
    if (addrInput) addrInput.disabled = !isIdle;
    if (nameInput) nameInput.disabled = !isIdle;
    if (disconnectBtn) disconnectBtn.style.display = isIdle ? 'none' : 'inline-block';
  }
}
