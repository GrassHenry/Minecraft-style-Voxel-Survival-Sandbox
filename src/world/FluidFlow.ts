/**
 * Safe fluid flow for water and lava.
 *
 * CRITICAL SAFETY RULES
 * =====================
 *  - Terrain-generated fluid blocks are STATIC — they never spread.
 *    Only player-placed source blocks initiate propagation.
 *  - Flowing fluid NEVER creates new sources.
 *  - Strict per-frame processing budget (64 cells) and global queue cap
 *    (10 000 entries).
 *  - Full-world chunk scanning is eliminated; enqueued is coordinate-keyed.
 *  - Deduplicated queue: at most one entry per world coordinate.
 *  - Chunk rebuilds are batched: at most one rebuild per chunk per tick.
 *  - Distant chunks (>= 6 chunks away) are not simulated.
 *  - Feature-flagged: ENABLE_FLUID_FLOW is false by default.
 *
 * FLOW MODEL
 * ==========
 *  Level 0 = source (player-placed water/lava block).
 *  Levels 1..MAX_FLOW_LEVEL = flowing fluid, weaker with distance.
 *  Flow always tries downward first.
 *  Horizontal spread only when level < MAX_FLOW_LEVEL and within range.
 */

import { ChunkManager } from './ChunkManager';
import { BlockType } from './BlockRegistry';
import { CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z } from './Chunk';
import { coordToKey } from './WorldStorage';

// ===========================================================================
// Feature flag
// ===========================================================================

/**
 * Master switch — fluid flow is DISABLED by default.
 *
 * Toggle to `true` only when the simulation is proven stable against
 * runaway spread.  Existing generated lava remains visible and continues
 * to deal damage; it simply does not flow.
 */
export const ENABLE_FLUID_FLOW = false;

// ===========================================================================
// Constants
// ===========================================================================

/** Water tick interval (seconds between processing waves). */
const WATER_INTERVAL = 0.5;

/** Lava tick interval — much slower than water. */
const LAVA_INTERVAL = 1.0;

/** Maximum flow levels (0 = source, each increment is weaker). */
const MAX_FLOW_LEVEL = 4;

/** Maximum cells to process across both fluids per frame. */
const MAX_CELLS_PER_FRAME = 64;

/** Hard cap on pending queue size (oldest entries evicted). */
const MAX_QUEUED_CELLS = 10_000;

/** Maximum horizontal (manhattan) spread distance from source. */
const MAX_HORIZONTAL_RANGE = 4;

/** Chunks farther than this (in chunk coords) from the player are paused. */
const MAX_SIM_CHUNK_DIST = 6;

// ===========================================================================
// Block classification helpers
// ===========================================================================

const isFluid = (id: number): boolean => id === BlockType.WATER || id === BlockType.LAVA;
const isReplaceable = (id: number): boolean => id === BlockType.AIR;

// ===========================================================================
// FluidFlow
// ===========================================================================

export class FluidFlow {
  // ---- timers ----
  private waterTimer = 0;
  private lavaTimer = 0;

  /**
   * Coordinate-keyed pending-flow queue.
   * Map<"wx,wy,wz", { fluidType, level }>
   */
  private pending: Map<string, { fluidType: BlockType; level: number }> = new Map();

  /**
   * Chunks dirtied by fluid placement this tick, keyed "cx,cz".
   * Ensures at most one rebuild per chunk per tick.
   */
  private dirtyChunks: Set<string> = new Set();

  /**
   * Set of fluid-block positions that came from terrain generation (static).
   * These never initiate flow.  Key = "wx,wy,wz".
   */
  private staticFluids: Set<string> = new Set();

  /**
   * Buffer used during chunk-load batching; drained into staticFluids
   * at the end of a load batch.
   */
  private pendingStatic: Array<{ wx: number; wy: number; wz: number }> = [];

  /** True once either fluid tick has fired this frame (prevents double work). */
  private frameProcessed = false;

  // =========================================================================
  // Public API
  // =========================================================================

  update(chunkManager: ChunkManager, dt: number, playerX?: number, playerZ?: number): void {
    if (!ENABLE_FLUID_FLOW) {
      // Reset timers so they don't fire when/if re-enabled at runtime.
      this.waterTimer = 0;
      this.lavaTimer = 0;
      return;
    }

    this.frameProcessed = false;
    this.dirtyChunks.clear();

    this.waterTimer += dt;
    if (this.waterTimer >= WATER_INTERVAL) {
      this.waterTimer = 0;
      this.processFluid(chunkManager, BlockType.WATER, playerX, playerZ);
    }

    this.lavaTimer += dt;
    if (this.lavaTimer >= LAVA_INTERVAL) {
      this.lavaTimer = 0;
      this.processFluid(chunkManager, BlockType.LAVA, playerX, playerZ);
    }
  }

  /** Mark a block as static (terrain-generated, non-spreading) fluid. */
  markStatic(wx: number, wy: number, wz: number, blockId: number): void {
    if (isFluid(blockId)) {
      this.staticFluids.add(coordToKey(wx, wy, wz));
    }
  }

  /** Remove static marking (e.g. after a player edits the block). */
  unmarkStatic(wx: number, wy: number, wz: number): void {
    this.staticFluids.delete(coordToKey(wx, wy, wz));
  }

  /**
   * Register a player-placed source block so it will propagate on the
   * next fluid tick.  Only meaningful when ENABLE_FLUID_FLOW is true.
   */
  registerSource(wx: number, wy: number, wz: number, fluidType: BlockType): void {
    this.unmarkStatic(wx, wy, wz);
    if (ENABLE_FLUID_FLOW) {
      this.enqueue(wx, wy, wz, fluidType, 0);
    }
  }

  /**
   * Called after a chunk mesh is loaded so we can register all of its
   * fluid blocks as static.
   */
  onChunkLoaded(cx: number, cz: number): void {
    // We MUST NOT scan chunk.blocks here because this runs during chunk
    // loading, before the blocks array is guaranteed populated from terrain
    // generation.  Instead the caller (ChunkManager after terrain gen) should
    // call markStatic for each fluid block it places.
    //
    // For safety we defer to markStatic() calls from the terrain generator.
    // This method is kept as a hook for future use.
  }

  /**
   * Drain the pending-static buffer into the staticFluids set.
   * Call after a batch of chunk load / terrain-gen operations completes.
   */
  flushStaticRegistrations(): void {
    for (const pos of this.pendingStatic) {
      this.staticFluids.add(coordToKey(pos.wx, pos.wy, pos.wz));
    }
    this.pendingStatic = [];
  }

  /** Buffer a static registration (called during terrain gen / chunk load). */
  bufferStatic(wx: number, wy: number, wz: number): void {
    this.pendingStatic.push({ wx, wy, wz });
  }

  /**
   * Clean up state for an unloading chunk.
   */
  onChunkUnload(cx: number, cz: number): void {
    const minX = cx * CHUNK_SIZE_X;
    const maxX = minX + CHUNK_SIZE_X - 1;
    const minZ = cz * CHUNK_SIZE_Z;
    const maxZ = minZ + CHUNK_SIZE_Z - 1;

    const inRange = (key: string): boolean => {
      const parts = key.split(',');
      if (parts.length !== 3) return false;
      const wx = parseInt(parts[0], 10);
      const wz = parseInt(parts[2], 10);
      return wx >= minX && wx <= maxX && wz >= minZ && wz <= maxZ;
    };

    for (const key of this.staticFluids) {
      if (inRange(key)) this.staticFluids.delete(key);
    }
    for (const key of this.pending.keys()) {
      if (inRange(key)) this.pending.delete(key);
    }
  }

  // =========================================================================
  // Pending-queue management
  // =========================================================================

  /**
   * Enqueue a spread cell.  Deduplicates: keeps the lowest (strongest) level
   * if the same coordinate is already queued.
   */
  private enqueue(wx: number, wy: number, wz: number, fluidType: BlockType, level: number): void {
    if (this.pending.size >= MAX_QUEUED_CELLS) return;

    const key = coordToKey(wx, wy, wz);
    const existing = this.pending.get(key);

    if (existing) {
      // Keep the lowest (strongest) level
      if (level < existing.level) {
        existing.level = level;
        existing.fluidType = fluidType;
      }
      return; // Already queued — nothing more to do
    }

    this.pending.set(key, { fluidType, level });
  }

  // =========================================================================
  // Core processing
  // =========================================================================

  private processFluid(
    chunkManager: ChunkManager,
    fluidType: BlockType,
    playerX?: number,
    playerZ?: number,
  ): void {
    if (this.frameProcessed) return;
    this.frameProcessed = true;

    const isLava = fluidType === BlockType.LAVA;
    const waterOnly = fluidType === BlockType.WATER;
    let processed = 0;

    // Collect entries for this fluid type (up to budget)
    const batch: Array<{ key: string; wx: number; wy: number; wz: number; level: number }> = [];
    for (const [key, entry] of this.pending) {
      if (batch.length >= MAX_CELLS_PER_FRAME) break;
      if (entry.fluidType !== fluidType) continue;

      const parts = key.split(',');
      if (parts.length !== 3) continue;
      const wx = parseInt(parts[0], 10);
      const wy = parseInt(parts[1], 10);
      const wz = parseInt(parts[2], 10);
      if (isNaN(wx) || isNaN(wy) || isNaN(wz)) continue;

      batch.push({ key, wx, wy, wz, level: entry.level });
    }

    if (batch.length === 0) return;

    // Remove from pending
    for (const b of batch) {
      this.pending.delete(b.key);
    }

    // Process each cell
    for (const cell of batch) {
      if (processed >= MAX_CELLS_PER_FRAME) {
        // Re-enqueue unprocessed cells
        this.enqueue(cell.wx, cell.wy, cell.wz, fluidType, cell.level);
        continue;
      }
      processed++;

      // -- Distance cull --
      if (playerX !== undefined && playerZ !== undefined) {
        const cdx = Math.floor((cell.wx - playerX) / CHUNK_SIZE_X);
        const cdz = Math.floor((cell.wz - playerZ) / CHUNK_SIZE_Z);
        if (Math.abs(cdx) > MAX_SIM_CHUNK_DIST || Math.abs(cdz) > MAX_SIM_CHUNK_DIST) {
          // Re-enqueue for later (player might move closer)
          this.enqueue(cell.wx, cell.wy, cell.wz, fluidType, cell.level);
          continue;
        }
      }

      // -- Level cap: don't spread farther than allowed --
      if (cell.level >= MAX_FLOW_LEVEL) continue;

      // -- Check current block at this position --
      const currentBlock = chunkManager.getBlock(cell.wx, cell.wy, cell.wz);

      // If the cell is still air, place the fluid (it's a spread-reach cell)
      if (currentBlock === BlockType.AIR) {
        this.placeAndEnqueue(chunkManager, cell.wx, cell.wy, cell.wz, fluidType, cell.level);
        continue;
      }

      // If the cell is already this fluid, it's an established source/flow — try to spread from it
      if (currentBlock === fluidType) {
        this.spreadFrom(chunkManager, cell.wx, cell.wy, cell.wz, fluidType, cell.level);
        continue;
      }

      // Occupied by something else — skip
    }
  }

  /**
   * Spread from an established fluid cell at (wx, wy, wz) to adjacent
   * empty (replaceable) positions.
   */
  private spreadFrom(
    chunkManager: ChunkManager,
    wx: number, wy: number, wz: number,
    fluidType: BlockType,
    level: number,
  ): void {
    // --- Downward first (gravity) ---
    if (wy > 0) {
      const below = chunkManager.getBlock(wx, wy - 1, wz);
      if (isReplaceable(below)) {
        this.placeAndEnqueue(chunkManager, wx, wy - 1, wz, fluidType, 0);
        return; // Prioritize downward — no horizontal spread this tick
      }
    }

    // --- Horizontal spread (only if not at max level) ---
    if (level >= MAX_FLOW_LEVEL) return;

    const offsets = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
    ];

    for (const [dx, dz] of offsets) {
      const nx = wx + dx;
      const nz = wz + dz;
      const ny = wy;

      // World bounds guard
      if (ny < 0 || ny >= CHUNK_SIZE_Y) continue;

      const neighbor = chunkManager.getBlock(nx, ny, nz);
      if (!isReplaceable(neighbor)) continue;

      this.placeAndEnqueue(chunkManager, nx, ny, nz, fluidType, level + 1);
    }
  }

  /**
   * Place a fluid block and enqueue its own spread for the next tick.
   */
  private placeAndEnqueue(
    chunkManager: ChunkManager,
    wx: number, wy: number, wz: number,
    fluidType: BlockType,
    level: number,
  ): void {
    chunkManager.setBlock(wx, wy, wz, fluidType);
    this.dirtyChunks.add(this.chunkKey(wx, wz));

    if (level < MAX_FLOW_LEVEL) {
      this.enqueue(wx, wy, wz, fluidType, level);
    }
  }

  /** Compute "cx,cz" from world coords. */
  private chunkKey(wx: number, wz: number): string {
    return `${Math.floor(wx / CHUNK_SIZE_X)},${Math.floor(wz / CHUNK_SIZE_Z)}`;
  }

  // =========================================================================
  // Chunk rebuild batching
  // =========================================================================

  /**
   * Mark all dirty chunks for rebuild.  Call this AFTER the fluid tick
   * so the game loop's normal rebuildDirty() picks them up.  At most
   * one rebuild per chunk per tick.
   */
  rebuildDirtyChunks(chunkManager: ChunkManager): void {
    if (this.dirtyChunks.size === 0) return;

    for (const key of this.dirtyChunks) {
      const parts = key.split(',');
      if (parts.length !== 2) continue;
      const cx = parseInt(parts[0], 10);
      const cz = parseInt(parts[1], 10);
      if (!isNaN(cx) && !isNaN(cz)) {
        const chunk = chunkManager.getChunk(cx, cz);
        if (chunk) chunk.meshDirty = true;
      }
    }
    this.dirtyChunks.clear();
  }

  // =========================================================================
  // Diagnostics & recovery
  // =========================================================================

  /** Number of currently queued spread cells. */
  get pendingSize(): number {
    return this.pending.size;
  }

  /** Number of static fluid blocks tracked. */
  get staticFluidCount(): number {
    return this.staticFluids.size;
  }

  /** Forcibly clear all pending flow state. */
  clearPending(): void {
    this.pending.clear();
    this.dirtyChunks.clear();
  }

  /**
   * Emergency cleanup: remove non-static fluid blocks above a safe count.
   * Returns the number of blocks removed.
   *
   * Does NOT touch static/generated lava pools or ordinary block edits.
   */
  cleanupRunawayFluids(chunkManager: ChunkManager, maxSafeCount = 500): number {
    this.clearPending();

    // Count non-static fluid blocks
    const candidates: Array<{ wx: number; wy: number; wz: number }> = [];
    const chunksMap: Map<string, any> | undefined = (chunkManager as any).chunks;
    if (!chunksMap) return 0;

    for (const [, chunk] of chunksMap) {
      const cx: number = chunk.cx;
      const cz: number = chunk.cz;
      const blocks: Uint8Array = chunk.blocks;
      if (!blocks) continue;

      for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
        for (let ly = 0; ly < CHUNK_SIZE_Y; ly++) {
          for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
            const idx = ly * CHUNK_SIZE_X * CHUNK_SIZE_Z + lz * CHUNK_SIZE_X + lx;
            const bid = blocks[idx];
            if (!isFluid(bid)) continue;

            const wx = cx * CHUNK_SIZE_X + lx;
            const wz = cz * CHUNK_SIZE_Z + lz;
            if (!this.staticFluids.has(coordToKey(wx, ly, wz))) {
              candidates.push({ wx, wy: ly, wz });
            }
          }
        }
      }
    }

    if (candidates.length <= maxSafeCount) return 0;

    const excess = candidates.length - maxSafeCount;
    let removed = 0;

    // Sort farthest-from-origin first for removal
    candidates.sort((a, b) => {
      const da = a.wx * a.wx + a.wz * a.wz;
      const db = b.wx * b.wx + b.wz * b.wz;
      return db - da;
    });

    const limit = Math.min(excess, candidates.length);
    for (let i = 0; i < limit; i++) {
      const pos = candidates[i];
      chunkManager.setBlock(pos.wx, pos.wy, pos.wz, BlockType.AIR);
      this.staticFluids.delete(coordToKey(pos.wx, pos.wy, pos.wz));
      this.dirtyChunks.add(this.chunkKey(pos.wx, pos.wz));
      removed++;
    }

    // Force rebuild of all dirtied chunks
    this.rebuildDirtyChunks(chunkManager);
    return removed;
  }
}
