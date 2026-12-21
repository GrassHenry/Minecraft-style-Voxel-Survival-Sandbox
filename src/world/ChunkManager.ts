import * as THREE from 'three';
import { Chunk, CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z, worldToChunkCoords, worldToChunk } from './Chunk';
import { TerrainGenerator } from './TerrainGenerator';
import { MeshBuilder, ChunkMesh } from './MeshBuilder';
import { BlockType } from './BlockRegistry';
import { keyToCoord } from './WorldStorage';

export class ChunkManager {
  private chunks: Map<string, Chunk> = new Map();
  private chunkMeshes: Map<string, ChunkMesh> = new Map();
  public terrainGenerator: TerrainGenerator;
  public meshBuilder: MeshBuilder;
  public scene: THREE.Scene;
  public renderDistance: number = 6; // chunks in each direction

  /** Reference to the Game's blockEdits Map — used to reapply edits when chunks load */
  public blockEdits: Map<string, number> | null = null;

  /** Called when a chunk is freshly generated (not loaded from cache) */
  public onChunkGenerated?: (cx: number, cz: number) => void;

  constructor(scene: THREE.Scene, seed: number) {
    this.scene = scene;
    this.terrainGenerator = new TerrainGenerator(seed);
    this.meshBuilder = new MeshBuilder();
  }

  private chunkKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  getChunk(cx: number, cz: number): Chunk | undefined {
    return this.chunks.get(this.chunkKey(cx, cz));
  }

  /**
   * Get or create a chunk. After terrain generation, any saved block edits
   * that fall within this chunk's world bounds are applied on top.
   */
  getOrCreateChunk(cx: number, cz: number): Chunk {
    const key = this.chunkKey(cx, cz);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = new Chunk(cx, cz);
      this.terrainGenerator.generateChunk(chunk);
      this.applyEditsToChunk(chunk, cx, cz);
      this.chunks.set(key, chunk);
      this.onChunkGenerated?.(cx, cz);
    }
    return chunk;
  }

  /**
   * Reapply all saved block edits to a freshly generated chunk, so that
   * player changes survive chunk unload/reload cycles.
   */
  private applyEditsToChunk(chunk: Chunk, cx: number, cz: number): void {
    if (!this.blockEdits || this.blockEdits.size === 0) return;

    const baseX = cx * CHUNK_SIZE_X;
    const baseZ = cz * CHUNK_SIZE_Z;
    const maxX = baseX + CHUNK_SIZE_X - 1;
    const maxZ = baseZ + CHUNK_SIZE_Z - 1;

    for (const [key, blockId] of this.blockEdits) {
      const coord = keyToCoord(key);
      if (!coord) continue; // skip malformed keys
      const [wx, wy, wz] = coord;

      // Check if this edit falls within the chunk's world bounds
      if (wx < baseX || wx > maxX || wz < baseZ || wz > maxZ) continue;
      if (wy < 0 || wy >= CHUNK_SIZE_Y) continue;

      const { lx, lz } = worldToChunk(wx, wz);
      chunk.setBlock(lx, wy, lz, blockId);
    }

    // Note: we do NOT set meshDirty here because setBlock already marks it.
    // setBlock may be called for every edit in the chunk; we want that
    // consolidated into one mesh rebuild pass.
  }

  getBlock(wx: number, wy: number, wz: number): number {
    if (wy < 0 || wy >= CHUNK_SIZE_Y) return BlockType.AIR;
    const { cx, cz } = worldToChunkCoords(wx, wz);
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return BlockType.AIR;
    let lx = ((wx % CHUNK_SIZE_X) + CHUNK_SIZE_X) % CHUNK_SIZE_X;
    let lz = ((wz % CHUNK_SIZE_Z) + CHUNK_SIZE_Z) % CHUNK_SIZE_Z;
    return chunk.getBlock(lx, wy, lz);
  }

  setBlock(wx: number, wy: number, wz: number, id: number): void {
    if (wy < 0 || wy >= CHUNK_SIZE_Y) return;
    const { cx, cz } = worldToChunkCoords(wx, wz);
    const chunk = this.getOrCreateChunk(cx, cz);
    let lx = ((wx % CHUNK_SIZE_X) + CHUNK_SIZE_X) % CHUNK_SIZE_X;
    let lz = ((wz % CHUNK_SIZE_Z) + CHUNK_SIZE_Z) % CHUNK_SIZE_Z;
    chunk.setBlock(lx, wy, lz, id);

    // Mark neighboring chunks dirty if block is at edge
    const edges: [number, number][] = [];
    if (lx === 0) edges.push([cx - 1, cz]);
    if (lx === CHUNK_SIZE_X - 1) edges.push([cx + 1, cz]);
    if (lz === 0) edges.push([cx, cz - 1]);
    if (lz === CHUNK_SIZE_Z - 1) edges.push([cx, cz + 1]);
    // Corners
    if (lx === 0 && lz === 0) edges.push([cx - 1, cz - 1]);
    if (lx === CHUNK_SIZE_X - 1 && lz === 0) edges.push([cx + 1, cz - 1]);
    if (lx === 0 && lz === CHUNK_SIZE_Z - 1) edges.push([cx - 1, cz + 1]);
    if (lx === CHUNK_SIZE_X - 1 && lz === CHUNK_SIZE_Z - 1) edges.push([cx + 1, cz + 1]);

    for (const [ecx, ecz] of edges) {
      const neighbor = this.getChunk(ecx, ecz);
      if (neighbor) neighbor.meshDirty = true;
    }
  }

  getSurfaceHeight(wx: number, wz: number): number {
    return this.terrainGenerator.getHeightAt(wx, wz);
  }

  getLoadedChunkCount(): number {
    return this.chunks.size;
  }

  getCurrentChunkKey(wx: number, wz: number): string {
    const { cx, cz } = worldToChunkCoords(wx, wz);
    return this.chunkKey(cx, cz);
  }

  update(playerX: number, playerZ: number): void {
    const { cx, cz } = worldToChunkCoords(playerX, playerZ);

    // Load chunks in render distance
    for (let dcx = -this.renderDistance; dcx <= this.renderDistance; dcx++) {
      for (let dcz = -this.renderDistance; dcz <= this.renderDistance; dcz++) {
        const tcx = cx + dcx;
        const tcz = cz + dcz;
        const key = this.chunkKey(tcx, tcz);
        if (!this.chunks.has(key)) {
          this.getOrCreateChunk(tcx, tcz);
        }
      }
    }

    // Unload chunks outside render distance
    const unloadDistance = this.renderDistance + 2;
    for (const [key, chunk] of this.chunks) {
      const dcx = Math.abs(chunk.cx - cx);
      const dcz = Math.abs(chunk.cz - cz);
      if (dcx > unloadDistance || dcz > unloadDistance) {
        this.unloadChunk(key);
      }
    }
  }

  private unloadChunk(key: string): void {
    const mesh = this.chunkMeshes.get(key);
    if (mesh) {
      this.scene.remove(mesh.mesh);
      if (mesh.transparentMesh) this.scene.remove(mesh.transparentMesh);
      mesh.mesh.geometry?.dispose();
    }
    this.chunkMeshes.delete(key);
    this.chunks.delete(key);
  }

  buildDirtyMeshes(): void {
    for (const [key, chunk] of this.chunks) {
      if (!chunk.meshDirty) continue;
      chunk.meshDirty = false;

      // Remove old mesh
      const oldMesh = this.chunkMeshes.get(key);
      if (oldMesh) {
        this.scene.remove(oldMesh.mesh);
        if (oldMesh.transparentMesh) this.scene.remove(oldMesh.transparentMesh);
      }

      const newMesh = this.meshBuilder.buildChunkMesh(chunk, this);
      if (newMesh) {
        this.scene.add(newMesh.mesh);
        if (newMesh.transparentMesh) this.scene.add(newMesh.transparentMesh);
        this.chunkMeshes.set(key, newMesh);
      } else {
        this.chunkMeshes.delete(key);
      }
    }
  }

  /** Called every frame after update() */
  rebuildDirty(): void {
    this.buildDirtyMeshes();
  }
}
