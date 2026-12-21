import { createNoise2D, createNoise3D } from 'simplex-noise';
import { Chunk, CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z } from './Chunk';
import { BlockType } from './BlockRegistry';

const SEA_LEVEL = 44;
const BASE_HEIGHT = 48;
const MAX_HEIGHT = 96;
const LAVA_LEVEL = 11; // Deep underground lava begins below this Y

export class TerrainGenerator {
  private heightNoise: (x: number, y: number) => number;
  private biomeNoise: (x: number, y: number) => number;
  private detailNoise: (x: number, y: number) => number;
  private caveNoise: (x: number, y: number, z: number) => number;
  private caveNoise2: (x: number, y: number, z: number) => number;
  private oreNoise: (x: number, y: number, z: number) => number;
  private treeNoise: (x: number, y: number) => number;
  public seed: number;

  constructor(seed: number) {
    this.seed = seed;
    // Use seed to offset noise
    const so = seed * 1000;
    this.heightNoise = createNoise2D(() => seed);
    this.biomeNoise = createNoise2D(() => seed + 1);
    this.detailNoise = createNoise2D(() => seed + 2);
    this.caveNoise = createNoise3D(() => seed + 3);
    this.caveNoise2 = createNoise3D(() => seed + 4);
    this.oreNoise = createNoise3D(() => seed + 5);
    this.treeNoise = createNoise2D(() => seed + 6);
  }

  generateChunk(chunk: Chunk): void {
    const { cx, cz } = chunk;
    const baseX = cx * CHUNK_SIZE_X;
    const baseZ = cz * CHUNK_SIZE_Z;

    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;

        const height = this.getTerrainHeight(wx, wz);
        const biome = this.getBiome(wx, wz);

        for (let y = 0; y < CHUNK_SIZE_Y; y++) {
          if (y === 0) {
            chunk.setBlock(lx, y, lz, BlockType.BEDROCK);
            continue;
          }

          if (y >= CHUNK_SIZE_Y - 1) {
            chunk.setBlock(lx, y, lz, BlockType.AIR);
            continue;
          }

          // Check if cave
          if (y < height && y > 2 && this.isCave(wx, y, wz)) {
            chunk.setBlock(lx, y, lz, BlockType.AIR);
            continue;
          }

          if (y > height) {
            // Fill water below sea level
            if (y <= SEA_LEVEL && height < SEA_LEVEL) {
              chunk.setBlock(lx, y, lz, BlockType.WATER);
            } else {
              chunk.setBlock(lx, y, lz, BlockType.AIR);
            }
          } else if (y === height) {
            // Surface block
            if (height <= SEA_LEVEL) {
              chunk.setBlock(lx, y, lz, BlockType.SAND);
            } else if (height <= SEA_LEVEL + 2) {
              // Sandy shore near water
              chunk.setBlock(lx, y, lz, BlockType.SAND);
            } else {
              chunk.setBlock(lx, y, lz, BlockType.GRASS);
            }
          } else if (y > height - 4) {
            // Dirt layer
            chunk.setBlock(lx, y, lz, BlockType.DIRT);
          } else {
            // Stone with ores
            const block = this.getOreBlock(wx, y, wz);
            chunk.setBlock(lx, y, lz, block);
          }
        }
      }
    }

    // Generate trees after terrain
    this.generateTrees(chunk);

    // Generate lava pools in deep caves
    this.generateLavaPools(chunk);
  }

  private generateTrees(chunk: Chunk): void {
    const { cx, cz } = chunk;
    const baseX = cx * CHUNK_SIZE_X;
    const baseZ = cz * CHUNK_SIZE_Z;

    for (let lx = 2; lx < CHUNK_SIZE_X - 2; lx++) {
      for (let lz = 2; lz < CHUNK_SIZE_Z - 2; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const height = this.getTerrainHeight(wx, wz);

        // Only place trees on grass (above sea level) and not in caves
        if (height < SEA_LEVEL + 2) continue;
        if (chunk.getBlock(lx, height, lz) !== BlockType.GRASS) continue;

        // Deterministic tree placement
        const treeVal = this.treeNoise(wx * 0.8, wz * 0.8);
        if (treeVal < 0.55) continue;

        // Check spacing - no trees too close to each other
        const spacingCheck = this.treeNoise(wx * 0.25, wz * 0.25);
        if (spacingCheck < 0.3) continue;

        const trunkHeight = 4 + Math.floor(Math.abs(this.treeNoise(wx * 1.3, wz * 1.3)) * 3);
        this.placeTree(chunk, lx, height + 1, lz, trunkHeight);
      }
    }
  }

  private placeTree(chunk: Chunk, lx: number, baseY: number, lz: number, trunkHeight: number): void {
    // Trunk
    for (let ty = 0; ty < trunkHeight; ty++) {
      chunk.setBlock(lx, baseY + ty, lz, BlockType.LOG);
    }

    // Leaves - layered canopy
    const leafStart = baseY + trunkHeight - 2;
    const canopyHeight = 3;
    for (let dy = 0; dy < canopyHeight; dy++) {
      const y = leafStart + dy;
      const radius = dy === 0 ? 2 : dy === 1 ? 2 : 1;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          // Skip corners for more natural look
          if (Math.abs(dx) === radius && Math.abs(dz) === radius) {
            if (Math.random() < 0.5) continue;
          }
          const blockId = chunk.getBlock(lx + dx, y, lz + dz);
          if (blockId === BlockType.AIR || blockId === BlockType.LEAVES) {
            chunk.setBlock(lx + dx, y, lz + dz, BlockType.LEAVES);
          }
        }
      }
    }

    // Top leaves
    const topY = leafStart + canopyHeight;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (Math.abs(dx) === 1 && Math.abs(dz) === 1 && Math.random() < 0.5) continue;
        const blockId = chunk.getBlock(lx + dx, topY, lz + dz);
        if (blockId === BlockType.AIR) {
          chunk.setBlock(lx + dx, topY, lz + dz, BlockType.LEAVES);
        }
      }
    }
  }

  private getTerrainHeight(wx: number, wz: number): number {
    const freq1 = 0.005;
    const freq2 = 0.02;
    const freq3 = 0.05;

    const n1 = this.heightNoise(wx * freq1, wz * freq1);
    const n2 = this.heightNoise(wx * freq2, wz * freq2) * 0.5;
    const n3 = this.detailNoise(wx * freq3, wz * freq3) * 0.25;

    // Hills modifier
    const hills = Math.abs(this.biomeNoise(wx * 0.003, wz * 0.003)) * 30;
    const mountains = Math.max(0, this.biomeNoise(wx * 0.0015, wz * 0.0015)) * 40;

    const height = BASE_HEIGHT + (n1 + n2 + n3) * 20 + hills + mountains;
    return Math.max(1, Math.min(MAX_HEIGHT, Math.floor(height)));
  }

  private getBiome(wx: number, wz: number): string {
    const n = this.biomeNoise(wx * 0.002, wz * 0.002);
    if (n < -0.3) return 'plains';
    if (n < 0.3) return 'hills';
    return 'mountains';
  }

  isCave(wx: number, wy: number, wz: number): boolean {
    const n1 = this.caveNoise(wx * 0.06, wy * 0.06, wz * 0.06);
    const n2 = this.caveNoise2(wx * 0.04, wy * 0.04, wz * 0.04);
    return n1 > 0.3 && n2 > -0.2;
  }

  private getOreBlock(wx: number, wy: number, wz: number): BlockType {
    const n = this.oreNoise(wx * 0.1, wy * 0.1, wz * 0.1);

    if (wy < 20 && n > 0.65) return BlockType.DIAMOND_ORE;
    if (wy < 40 && n > 0.55) return BlockType.GOLD_ORE;
    if (wy < 60 && n > 0.45) return BlockType.IRON_ORE;
    if (wy < 80 && n > 0.35) return BlockType.COAL_ORE;

    return BlockType.STONE;
  }

  getHeightAt(wx: number, wz: number): number {
    return this.getTerrainHeight(wx, wz);
  }

  /**
   * Generate lava pools deep underground.
   * Lava replaces stone in cave regions below LAVA_LEVEL.
   * Uses the existing cave noise to detect underground open spaces
   * and fills some with lava instead of air.
   */
  private generateLavaPools(chunk: Chunk): void {
    const { cx, cz } = chunk;
    const baseX = cx * CHUNK_SIZE_X;
    const baseZ = cz * CHUNK_SIZE_Z;

    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const height = this.getTerrainHeight(wx, wz);

        for (let y = 1; y <= LAVA_LEVEL; y++) {
          // Only place lava in cave-like open spaces
          if (!this.isCave(wx, y, wz)) continue;
          // Don't replace surface-level blocks
          if (y >= height - 2) continue;

          const currentBlock = chunk.getBlock(lx, y, lz);
          // Replace air (cave space) with lava on a noisy fraction of caves
          if (currentBlock === BlockType.AIR) {
            const n = this.oreNoise(wx * 0.3, y * 0.2, wz * 0.3);
            if (n > 0.55) {
              chunk.setBlock(lx, y, lz, BlockType.LAVA);
            }
          }
        }
      }
    }

    // Surface lava pool generation (discoverable through exploration)
    this.generateSurfaceLavaPools(chunk);
  }

  /**
   * Generate shallow discoverable surface lava pools outside the safe-spawn radius.
   * Deterministic per seed. Pools are 1-2 blocks deep, 1-3 blocks wide.
   * No lava inside |wx|,|wz| < 25 blocks from spawn.
   */
  private generateSurfaceLavaPools(chunk: Chunk): void {
    const { cx, cz } = chunk;
    const baseX = cx * CHUNK_SIZE_X;
    const baseZ = cz * CHUNK_SIZE_Z;
    const SAFE_SPAWN_RADIUS = 25;

    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const height = this.getTerrainHeight(wx, wz);

        // Skip within safe spawn radius
        if (Math.abs(wx) < SAFE_SPAWN_RADIUS && Math.abs(wz) < SAFE_SPAWN_RADIUS) continue;

        // Only at surface or shallow below, in non-mountain areas
        if (height > SEA_LEVEL + 8) continue;

        // Deterministic rare placement using existing noise
        const lavaVal = this.oreNoise(wx * 0.05, height * 0.05, wz * 0.05);
        if (lavaVal < 0.65) continue;

        // Cluster check — grouped lava pools
        const clusterVal = this.caveNoise(wx * 0.03, height * 0.03, wz * 0.03);
        if (clusterVal < 0.1) continue;

        // Place 1-block-deep lava pool at surface
        const currentBlock = chunk.getBlock(lx, height, lz);
        if (currentBlock === BlockType.GRASS || currentBlock === BlockType.DIRT || currentBlock === BlockType.AIR) {
          chunk.setBlock(lx, height, lz, BlockType.LAVA);
        }

        // Sometimes 2 blocks deep
        const deeperVal = this.oreNoise(wx * 0.08, (height - 1) * 0.08, wz * 0.08);
        if (deeperVal > 0.7 && height > 1) {
          const belowBlock = chunk.getBlock(lx, height - 1, lz);
          if (belowBlock === BlockType.DIRT || belowBlock === BlockType.STONE) {
            chunk.setBlock(lx, height - 1, lz, BlockType.LAVA);
          }
        }
      }
    }
  }
}
