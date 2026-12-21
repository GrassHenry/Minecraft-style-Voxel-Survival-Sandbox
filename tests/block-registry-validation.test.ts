/**
 * Tests for block-registry validation — ensures no magenta blocks, no missing
 * material mappings, and correct placeable/mineable semantics.
 */
import { describe, it, expect } from 'vitest';
import {
  BlockType, getBlockProps, isMineable, isPlaceable, isFluid, isSolid,
} from '../src/world/BlockRegistry';

/** All block types that appear in the terrain generator or are craftable */
const GENERATED_OR_CRAFTABLE: BlockType[] = [
  BlockType.AIR,
  BlockType.GRASS,
  BlockType.DIRT,
  BlockType.STONE,
  BlockType.SAND,
  BlockType.WOOD,
  BlockType.LEAVES,
  BlockType.PLANKS,
  BlockType.COBBLESTONE,
  BlockType.COAL_ORE,
  BlockType.IRON_ORE,
  BlockType.GOLD_ORE,
  BlockType.DIAMOND_ORE,
  BlockType.WATER,
  BlockType.BEDROCK,
  BlockType.CRAFTING_TABLE,
  BlockType.GLASS,
  BlockType.FURNACE,
  BlockType.LOG,
  BlockType.LAVA,
];

/** All inventory-only items (isItem === true) */
const ITEM_ONLY: BlockType[] = [
  BlockType.STICK,
  BlockType.COAL,
  BlockType.IRON_INGOT,
  BlockType.GOLD_INGOT,
  BlockType.DIAMOND,
  BlockType.WOODEN_PICKAXE,
  BlockType.STONE_PICKAXE,
  BlockType.IRON_PICKAXE,
  BlockType.APPLE,
  BlockType.BREAD,
  BlockType.GLIDER,
  BlockType.FIREWORK_ROCKET,
  BlockType.RAW_PORK,
  BlockType.RAW_BEEF,
  BlockType.RAW_CHICKEN,
  BlockType.FEATHER,
  BlockType.LEATHER,
  BlockType.EMERALD,
];

describe('Registry validation — every defined block type', () => {
  it('every enum value has a non-AIR BlockProps (no missing definitions)', () => {
    for (const id of Object.values(BlockType).filter(v => typeof v === 'number') as BlockType[]) {
      const props = getBlockProps(id);
      expect(props.id).toBe(id);
      // Every defined block should have a non-empty name
      expect(props.name.length).toBeGreaterThan(0);
    }
  });

  it('every generated-or-craftable block has solid, transparent, hardness, texture', () => {
    for (const id of GENERATED_OR_CRAFTABLE) {
      const props = getBlockProps(id);
      expect(typeof props.solid).toBe('boolean');
      expect(typeof props.transparent).toBe('boolean');
      expect(typeof props.hardness).toBe('number');
      expect(props.topTexture.length).toBeGreaterThan(0);
      expect(props.sideTexture.length).toBeGreaterThan(0);
      expect(props.bottomTexture.length).toBeGreaterThan(0);
    }
  });

  it('every item-only block is NOT placeable and NOT mineable', () => {
    for (const id of ITEM_ONLY) {
      expect(isPlaceable(id)).toBe(false);
      expect(isMineable(id)).toBe(false);
    }
  });

  it('terrain blocks are placeable and mineable', () => {
    const terrain = GENERATED_OR_CRAFTABLE.filter(id =>
      id !== BlockType.AIR &&
      id !== BlockType.WATER &&
      id !== BlockType.LAVA
    );
    for (const id of terrain) {
      expect(isPlaceable(id)).toBe(true);
      expect(isMineable(id)).toBe(true);
    }
  });

  it('fluids (WATER, LAVA) are not placeable, not mineable, isFluid', () => {
    expect(isFluid(BlockType.WATER)).toBe(true);
    expect(isFluid(BlockType.LAVA)).toBe(true);
    expect(isMineable(BlockType.WATER)).toBe(false);
    expect(isMineable(BlockType.LAVA)).toBe(false);
    expect(isPlaceable(BlockType.WATER)).toBe(false);
    expect(isPlaceable(BlockType.LAVA)).toBe(false);
  });
});

describe('Placement guard (magenta block prevention)', () => {
  it('apple cannot be placed', () => {
    expect(isPlaceable(BlockType.APPLE)).toBe(false);
  });

  it('bread cannot be placed', () => {
    expect(isPlaceable(BlockType.BREAD)).toBe(false);
  });

  it('glider cannot be placed', () => {
    expect(isPlaceable(BlockType.GLIDER)).toBe(false);
  });

  it('firework rocket cannot be placed', () => {
    expect(isPlaceable(BlockType.FIREWORK_ROCKET)).toBe(false);
  });

  it('crafting table CAN be placed', () => {
    expect(isPlaceable(BlockType.CRAFTING_TABLE)).toBe(true);
  });

  it('furnace CAN be placed', () => {
    expect(isPlaceable(BlockType.FURNACE)).toBe(true);
  });

  it('glass CAN be placed', () => {
    expect(isPlaceable(BlockType.GLASS)).toBe(true);
  });

  it('torch CAN be placed', () => {
    expect(isPlaceable(BlockType.TORCH)).toBe(true);
  });
});

describe('Mining guard (fluid protection)', () => {
  it('water is not mineable', () => {
    expect(isMineable(BlockType.WATER)).toBe(false);
  });

  it('lava is not mineable', () => {
    expect(isMineable(BlockType.LAVA)).toBe(false);
  });

  it('stone is mineable', () => {
    expect(isMineable(BlockType.STONE)).toBe(true);
  });

  it('dirt is mineable', () => {
    expect(isMineable(BlockType.DIRT)).toBe(true);
  });
});

describe('Texture name non-empty — all generated/craftable blocks', () => {
  it('no empty or missing texture names for generated blocks', () => {
    for (const id of GENERATED_OR_CRAFTABLE) {
      const props = getBlockProps(id);
      expect(props.topTexture.length).toBeGreaterThan(0);
      expect(props.sideTexture.length).toBeGreaterThan(0);
      expect(props.bottomTexture.length).toBeGreaterThan(0);
    }
  });
});
