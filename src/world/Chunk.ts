import { BlockType } from './BlockRegistry';

export const CHUNK_SIZE_X = 16;
export const CHUNK_SIZE_Y = 128;
export const CHUNK_SIZE_Z = 16;
export const CHUNK_TOTAL = CHUNK_SIZE_X * CHUNK_SIZE_Y * CHUNK_SIZE_Z;

export class Chunk {
  public cx: number;
  public cz: number;
  public blocks: Uint8Array;
  public meshDirty: boolean = true;
  public heightMap: Int16Array; // highest solid block in each column

  constructor(cx: number, cz: number) {
    this.cx = cx;
    this.cz = cz;
    this.blocks = new Uint8Array(CHUNK_TOTAL);
    this.heightMap = new Int16Array(CHUNK_SIZE_X * CHUNK_SIZE_Z);
    this.heightMap.fill(-1);
  }

  getIndex(x: number, y: number, z: number): number {
    // x,z are local 0..15, y is 0..CHUNK_SIZE_Y-1
    return y * CHUNK_SIZE_X * CHUNK_SIZE_Z + z * CHUNK_SIZE_X + x;
  }

  getBlock(x: number, y: number, z: number): number {
    if (x < 0 || x >= CHUNK_SIZE_X || y < 0 || y >= CHUNK_SIZE_Y || z < 0 || z >= CHUNK_SIZE_Z) {
      return BlockType.AIR;
    }
    return this.blocks[this.getIndex(x, y, z)];
  }

  setBlock(x: number, y: number, z: number, id: number): void {
    if (x < 0 || x >= CHUNK_SIZE_X || y < 0 || y >= CHUNK_SIZE_Y || z < 0 || z >= CHUNK_SIZE_Z) {
      return;
    }
    this.blocks[this.getIndex(x, y, z)] = id;
    this.meshDirty = true;

    // Update height map
    const colIdx = z * CHUNK_SIZE_X + x;
    if (id !== BlockType.AIR) {
      if (y > this.heightMap[colIdx]) {
        this.heightMap[colIdx] = y;
      }
    } else if (this.heightMap[colIdx] === y) {
      // Recalculate height map for this column
      let maxY = -1;
      for (let cy = 0; cy < CHUNK_SIZE_Y; cy++) {
        if (this.blocks[this.getIndex(x, cy, z)] !== BlockType.AIR) {
          maxY = cy;
        }
      }
      this.heightMap[colIdx] = maxY;
    }
  }

  getSurfaceHeight(x: number, z: number): number {
    if (x < 0 || x >= CHUNK_SIZE_X || z < 0 || z >= CHUNK_SIZE_Z) return -1;
    return this.heightMap[z * CHUNK_SIZE_X + x];
  }

  isEmpty(): boolean {
    // Quick check — is this chunk entirely air?
    for (let i = 0; i < CHUNK_TOTAL; i++) {
      if (this.blocks[i] !== BlockType.AIR) return false;
    }
    return true;
  }
}

// Convert world coords to chunk coords
export function worldToChunk(wx: number, wz: number): { cx: number; cz: number; lx: number; lz: number } {
  const cx = Math.floor(wx / CHUNK_SIZE_X);
  const cz = Math.floor(wz / CHUNK_SIZE_Z);
  let lx = ((wx % CHUNK_SIZE_X) + CHUNK_SIZE_X) % CHUNK_SIZE_X;
  let lz = ((wz % CHUNK_SIZE_Z) + CHUNK_SIZE_Z) % CHUNK_SIZE_Z;
  return { cx, cz, lx, lz };
}

export function worldToChunkCoords(x: number, z: number): { cx: number; cz: number } {
  return {
    cx: Math.floor(x / CHUNK_SIZE_X),
    cz: Math.floor(z / CHUNK_SIZE_Z),
  };
}

export function chunkLocalToWorld(cx: number, cz: number, lx: number, y: number, lz: number) {
  return {
    x: cx * CHUNK_SIZE_X + lx,
    y,
    z: cz * CHUNK_SIZE_Z + lz,
  };
}
