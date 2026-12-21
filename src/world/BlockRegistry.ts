// Block type registry — compact numeric IDs with properties
export enum BlockType {
  AIR = 0,
  GRASS = 1,
  DIRT = 2,
  STONE = 3,
  SAND = 4,
  WOOD = 5,
  LEAVES = 6,
  PLANKS = 7,
  COBBLESTONE = 8,
  COAL_ORE = 9,
  IRON_ORE = 10,
  GOLD_ORE = 11,
  DIAMOND_ORE = 12,
  WATER = 13,
  BEDROCK = 14,
  CRAFTING_TABLE = 15,
  STICK = 16,
  WOODEN_PICKAXE = 17,
  STONE_PICKAXE = 18,
  IRON_PICKAXE = 19,
  COAL = 20,
  IRON_INGOT = 21,
  GOLD_INGOT = 22,
  DIAMOND = 23,
  TORCH = 24,
  GLASS = 25,
  FURNACE = 26,
  LOG = 27,
  LAVA = 28,
  APPLE = 29,
  BREAD = 30,
  GLIDER = 31,
  FIREWORK_ROCKET = 32,
  RAW_PORK = 33,
  RAW_BEEF = 34,
  RAW_CHICKEN = 35,
  FEATHER = 36,
  LEATHER = 37,
  EMERALD = 38,
}

export interface BlockProps {
  id: BlockType;
  name: string;
  solid: boolean;
  transparent: boolean;
  hardness: number; // seconds to break with hand
  topTexture: string;
  sideTexture: string;
  bottomTexture: string;
  drops: BlockType;
  isItem: boolean;
  toolRequired: string; // 'none' | 'pickaxe' | 'axe' | 'shovel'
  /** True for fluid blocks (water, lava) — cannot be mined, raycast passes through */
  fluid: boolean;
  /** True if normal left-click mining can break this block */
  mineableWithNormalTool: boolean;
  /** True for blocks that can be placed as world terrain blocks (not inventory-only items) */
  placeable: boolean;
}

const BLOCKS: Record<number, BlockProps> = {};

function defineBlock(
  id: BlockType,
  name: string,
  opts: Partial<Omit<BlockProps, 'id' | 'name'>> = {}
): BlockProps {
  const b: BlockProps = {
    id,
    name,
    solid: opts.solid ?? true,
    transparent: opts.transparent ?? false,
    hardness: opts.hardness ?? 0.5,
    topTexture: opts.topTexture ?? name.toLowerCase(),
    sideTexture: opts.sideTexture ?? name.toLowerCase(),
    bottomTexture: opts.bottomTexture ?? name.toLowerCase(),
    drops: opts.drops ?? id,
    isItem: opts.isItem ?? false,
    toolRequired: opts.toolRequired ?? 'none',
    fluid: opts.fluid ?? false,
    mineableWithNormalTool: opts.mineableWithNormalTool ?? (opts.fluid !== true && opts.isItem !== true),
    placeable: opts.placeable ?? (opts.fluid !== true && opts.isItem !== true),
  };
  BLOCKS[id] = b;
  return b;
}

defineBlock(BlockType.AIR, 'Air', { solid: false, transparent: true, hardness: 0, drops: BlockType.AIR });
defineBlock(BlockType.GRASS, 'Grass', { hardness: 0.6, topTexture: 'grass_top', bottomTexture: 'dirt', toolRequired: 'shovel' });
defineBlock(BlockType.DIRT, 'Dirt', { hardness: 0.5, toolRequired: 'shovel' });
defineBlock(BlockType.STONE, 'Stone', { hardness: 1.5, drops: BlockType.COBBLESTONE, toolRequired: 'pickaxe' });
defineBlock(BlockType.SAND, 'Sand', { hardness: 0.5, toolRequired: 'shovel' });
defineBlock(BlockType.WOOD, 'Wood', { hardness: 2.0, topTexture: 'wood', sideTexture: 'wood', bottomTexture: 'wood', toolRequired: 'axe' });
defineBlock(BlockType.LEAVES, 'Leaves', { solid: true, transparent: true, hardness: 0.2, toolRequired: 'none' });
defineBlock(BlockType.PLANKS, 'Planks', { hardness: 2.0, toolRequired: 'axe' });
defineBlock(BlockType.COBBLESTONE, 'Cobblestone', { hardness: 2.0, toolRequired: 'pickaxe' });
defineBlock(BlockType.COAL_ORE, 'Coal Ore', { hardness: 3.0, drops: BlockType.COAL, toolRequired: 'pickaxe' });
defineBlock(BlockType.IRON_ORE, 'Iron Ore', { hardness: 3.0, drops: BlockType.IRON_ORE, toolRequired: 'pickaxe' });
defineBlock(BlockType.GOLD_ORE, 'Gold Ore', { hardness: 5.0, drops: BlockType.GOLD_ORE, toolRequired: 'pickaxe' });
defineBlock(BlockType.DIAMOND_ORE, 'Diamond Ore', { hardness: 8.0, drops: BlockType.DIAMOND, toolRequired: 'pickaxe' });
defineBlock(BlockType.WATER, 'Water', { solid: false, transparent: true, hardness: 0, drops: BlockType.AIR, topTexture: 'water', sideTexture: 'water', bottomTexture: 'water', fluid: true, mineableWithNormalTool: false, placeable: false });
defineBlock(BlockType.LAVA, 'Lava', { solid: false, transparent: true, hardness: Infinity, drops: BlockType.AIR, topTexture: 'lava', sideTexture: 'lava', bottomTexture: 'lava', fluid: true, mineableWithNormalTool: false, placeable: false });
defineBlock(BlockType.BEDROCK, 'Bedrock', { hardness: Infinity, toolRequired: 'none' });
defineBlock(BlockType.LOG, 'Log', { hardness: 2.0, topTexture: 'wood', sideTexture: 'log_side', bottomTexture: 'wood', toolRequired: 'axe' });
defineBlock(BlockType.CRAFTING_TABLE, 'Crafting Table', { hardness: 2.5, topTexture: 'crafting_table_top', sideTexture: 'crafting_table_side', bottomTexture: 'planks', toolRequired: 'axe' });
defineBlock(BlockType.GLASS, 'Glass', { solid: true, transparent: true, hardness: 0.3, toolRequired: 'none' });
defineBlock(BlockType.FURNACE, 'Furnace', { hardness: 3.5, topTexture: 'cobblestone', sideTexture: 'furnace_side', bottomTexture: 'cobblestone', toolRequired: 'pickaxe' });
defineBlock(BlockType.TORCH, 'Torch', { solid: false, transparent: true, hardness: 0, drops: BlockType.TORCH });

// Item-only entries
defineBlock(BlockType.STICK, 'Stick', { isItem: true, solid: false });
defineBlock(BlockType.COAL, 'Coal', { isItem: true, solid: false });
defineBlock(BlockType.IRON_INGOT, 'Iron Ingot', { isItem: true, solid: false });
defineBlock(BlockType.GOLD_INGOT, 'Gold Ingot', { isItem: true, solid: false });
defineBlock(BlockType.DIAMOND, 'Diamond', { isItem: true, solid: false });
defineBlock(BlockType.WOODEN_PICKAXE, 'Wooden Pickaxe', { isItem: true, solid: false });
defineBlock(BlockType.STONE_PICKAXE, 'Stone Pickaxe', { isItem: true, solid: false });
defineBlock(BlockType.IRON_PICKAXE, 'Iron Pickaxe', { isItem: true, solid: false });

defineBlock(BlockType.APPLE, 'Apple', { isItem: true, solid: false });
defineBlock(BlockType.BREAD, 'Bread', { isItem: true, solid: false });
defineBlock(BlockType.GLIDER, 'Glider', { isItem: true, solid: false });
defineBlock(BlockType.FIREWORK_ROCKET, 'Firework Rocket', { isItem: true, solid: false });
defineBlock(BlockType.RAW_PORK, 'Raw Pork', { isItem: true, solid: false });
defineBlock(BlockType.RAW_BEEF, 'Raw Beef', { isItem: true, solid: false });
defineBlock(BlockType.RAW_CHICKEN, 'Raw Chicken', { isItem: true, solid: false });
defineBlock(BlockType.FEATHER, 'Feather', { isItem: true, solid: false });
defineBlock(BlockType.LEATHER, 'Leather', { isItem: true, solid: false });
defineBlock(BlockType.EMERALD, 'Emerald', { isItem: true, solid: false });

export function getBlockProps(id: number): BlockProps {
  return BLOCKS[id] ?? BLOCKS[BlockType.AIR];
}

export function isSolid(id: number): boolean {
  return getBlockProps(id).solid;
}

export function isFluid(id: number): boolean {
  return getBlockProps(id).fluid;
}

export function isMineable(id: number): boolean {
  return getBlockProps(id).mineableWithNormalTool;
}

export function isPlaceable(id: number): boolean {
  return getBlockProps(id).placeable;
}

export function getBlockHardness(id: number): number {
  return getBlockProps(id).hardness;
}

export function getBlockDrops(id: number): BlockType {
  return getBlockProps(id).drops;
}
