import { describe, it, expect } from 'vitest';
import { worldToChunk, worldToChunkCoords, Chunk, CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z } from '../src/world/Chunk';
import { BlockType } from '../src/world/BlockRegistry';

describe('Chunk coordinate conversion', () => {
  it('converts world coords to chunk coords for positive values', () => {
    const result = worldToChunk(0, 0);
    expect(result.cx).toBe(0);
    expect(result.cz).toBe(0);
    expect(result.lx).toBe(0);
    expect(result.lz).toBe(0);
  });

  it('converts world coords for values within first chunk', () => {
    const result = worldToChunk(8, 10);
    expect(result.cx).toBe(0);
    expect(result.cz).toBe(0);
    expect(result.lx).toBe(8);
    expect(result.lz).toBe(10);
  });

  it('handles negative world coordinates correctly', () => {
    const result = worldToChunk(-1, -5);
    expect(result.cx).toBe(-1);
    expect(result.cz).toBe(-1);
    expect(result.lx).toBe(15);
    expect(result.lz).toBe(11);
  });

  it('handles large negative coordinates', () => {
    const result = worldToChunk(-17, -33);
    expect(result.cx).toBe(-2);
    expect(result.cz).toBe(-3);
    expect(result.lx).toBe(15);
    expect(result.lz).toBe(15);
  });

  it('worldToChunkCoords works for negative values', () => {
    const result = worldToChunkCoords(-1, -1);
    expect(result.cx).toBe(-1);
    expect(result.cz).toBe(-1);
  });

  it('worldToChunkCoords works for edge values', () => {
    expect(worldToChunkCoords(-16, -16)).toEqual({ cx: -1, cz: -1 });
    expect(worldToChunkCoords(-17, -17)).toEqual({ cx: -2, cz: -2 });
    expect(worldToChunkCoords(15, 15)).toEqual({ cx: 0, cz: 0 });
    expect(worldToChunkCoords(16, 16)).toEqual({ cx: 1, cz: 1 });
  });
});

describe('Chunk block operations', () => {
  it('initializes with all air', () => {
    const chunk = new Chunk(0, 0);
    for (let y = 0; y < CHUNK_SIZE_Y; y++) {
      expect(chunk.getBlock(0, y, 0)).toBe(BlockType.AIR);
    }
  });

  it('sets and gets blocks correctly', () => {
    const chunk = new Chunk(0, 0);
    chunk.setBlock(5, 10, 8, BlockType.STONE);
    expect(chunk.getBlock(5, 10, 8)).toBe(BlockType.STONE);
    expect(chunk.getBlock(5, 11, 8)).toBe(BlockType.AIR);
  });

  it('getIndex is correct', () => {
    const chunk = new Chunk(0, 0);
    const idx = chunk.getIndex(0, 0, 0);
    expect(idx).toBe(0);
    const idx2 = chunk.getIndex(0, 1, 0);
    expect(idx2).toBe(CHUNK_SIZE_X * CHUNK_SIZE_Z);
    const idx3 = chunk.getIndex(0, 0, 1);
    expect(idx3).toBe(CHUNK_SIZE_X);
  });

  it('marks meshDirty on setBlock', () => {
    const chunk = new Chunk(0, 0);
    chunk.meshDirty = false;
    chunk.setBlock(0, 10, 0, BlockType.GRASS);
    expect(chunk.meshDirty).toBe(true);
  });

  it('returns air for out-of-bounds access', () => {
    const chunk = new Chunk(0, 0);
    expect(chunk.getBlock(-1, 0, 0)).toBe(BlockType.AIR);
    expect(chunk.getBlock(0, CHUNK_SIZE_Y, 0)).toBe(BlockType.AIR);
    expect(chunk.getBlock(0, 0, CHUNK_SIZE_Z)).toBe(BlockType.AIR);
  });

  it('updates height map correctly', () => {
    const chunk = new Chunk(0, 0);
    chunk.setBlock(4, 50, 6, BlockType.GRASS);
    expect(chunk.getSurfaceHeight(4, 6)).toBe(50);
    chunk.setBlock(4, 60, 6, BlockType.STONE);
    expect(chunk.getSurfaceHeight(4, 6)).toBe(60);
  });
});
