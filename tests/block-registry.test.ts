import { describe, it, expect } from 'vitest';
import { BlockType, getBlockProps, isSolid, getBlockHardness, getBlockDrops } from '../src/world/BlockRegistry';

describe('BlockRegistry', () => {
  it('AIR is not solid', () => {
    expect(isSolid(BlockType.AIR)).toBe(false);
  });

  it('GRASS is solid', () => {
    expect(isSolid(BlockType.GRASS)).toBe(true);
  });

  it('STONE is solid', () => {
    expect(isSolid(BlockType.STONE)).toBe(true);
  });

  it('getBlockProps returns correct name', () => {
    expect(getBlockProps(BlockType.GRASS).name).toBe('Grass');
    expect(getBlockProps(BlockType.STONE).name).toBe('Stone');
    expect(getBlockProps(BlockType.DIRT).name).toBe('Dirt');
  });

  it('getBlockHardness returns correct values', () => {
    expect(getBlockHardness(BlockType.DIRT)).toBe(0.5);
    expect(getBlockHardness(BlockType.STONE)).toBe(1.5);
    expect(getBlockHardness(BlockType.BEDROCK)).toBe(Infinity);
  });

  it('getBlockDrops returns correct drop for ores', () => {
    expect(getBlockDrops(BlockType.STONE)).toBe(BlockType.COBBLESTONE);
    expect(getBlockDrops(BlockType.COAL_ORE)).toBe(BlockType.COAL);
    expect(getBlockDrops(BlockType.DIAMOND_ORE)).toBe(BlockType.DIAMOND);
  });

  it('returns default props for unknown block ID', () => {
    const props = getBlockProps(999);
    expect(props.solid).toBe(false);
  });

  it('item-only blocks are not solid', () => {
    expect(isSolid(BlockType.STICK)).toBe(false);
    expect(isSolid(BlockType.COAL)).toBe(false);
    expect(isSolid(BlockType.IRON_INGOT)).toBe(false);
  });

  it('ores have pickaxe tool requirement', () => {
    expect(getBlockProps(BlockType.COAL_ORE).toolRequired).toBe('pickaxe');
    expect(getBlockProps(BlockType.IRON_ORE).toolRequired).toBe('pickaxe');
    expect(getBlockProps(BlockType.DIAMOND_ORE).toolRequired).toBe('pickaxe');
  });
});
