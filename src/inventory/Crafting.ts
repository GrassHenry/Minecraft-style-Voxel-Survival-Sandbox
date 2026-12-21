import { BlockType } from '../world/BlockRegistry';
import { Inventory } from './Inventory';
import { ItemStack } from './ItemStack';

export interface CraftingRecipe {
  pattern: (number | null)[]; // 3x3 grid, null = empty
  result: { id: number; count: number };
}

const RECIPES: CraftingRecipe[] = [
  // Log -> Planks (4)
  {
    pattern: [BlockType.LOG, null, null, null, null, null, null, null, null],
    result: { id: BlockType.PLANKS, count: 4 },
  },
  // Wood -> Planks (4)
  {
    pattern: [BlockType.WOOD, null, null, null, null, null, null, null, null],
    result: { id: BlockType.PLANKS, count: 4 },
  },
  // 2 Planks -> 4 Sticks
  {
    pattern: [BlockType.PLANKS, null, null, BlockType.PLANKS, null, null, null, null, null],
    result: { id: BlockType.STICK, count: 4 },
  },
  // 3 Planks (row) + 2 Sticks (vertical) -> Wooden Pickaxe
  {
    pattern: [BlockType.PLANKS, BlockType.PLANKS, BlockType.PLANKS, null, BlockType.STICK, null, null, BlockType.STICK, null],
    result: { id: BlockType.WOODEN_PICKAXE, count: 1 },
  },
  // 3 Cobblestone (row) + 2 Sticks -> Stone Pickaxe
  {
    pattern: [BlockType.COBBLESTONE, BlockType.COBBLESTONE, BlockType.COBBLESTONE, null, BlockType.STICK, null, null, BlockType.STICK, null],
    result: { id: BlockType.STONE_PICKAXE, count: 1 },
  },
  // 3 Iron Ingot + 2 Sticks -> Iron Pickaxe
  {
    pattern: [BlockType.IRON_INGOT, BlockType.IRON_INGOT, BlockType.IRON_INGOT, null, BlockType.STICK, null, null, BlockType.STICK, null],
    result: { id: BlockType.IRON_PICKAXE, count: 1 },
  },
  // Planks 2x2 -> Crafting Table
  {
    pattern: [BlockType.PLANKS, BlockType.PLANKS, null, BlockType.PLANKS, BlockType.PLANKS, null, null, null, null],
    result: { id: BlockType.CRAFTING_TABLE, count: 1 },
  },
  // 2 Planks -> Apple (temporary recipe for food access)
  {
    pattern: [BlockType.PLANKS, null, null, BlockType.PLANKS, null, null, null, null, null],
    result: { id: BlockType.APPLE, count: 1 },
  },
];

export class Crafting {
  public grid: (number | null)[]; // 3x3
  private lastMatch: CraftingRecipe | null = null;

  constructor() {
    this.grid = new Array(9).fill(null);
  }

  setGrid(index: number, itemId: number | null): void {
    if (index >= 0 && index < 9) {
      this.grid[index] = itemId;
      this.lastMatch = null;
    }
  }

  findMatch(): CraftingRecipe | null {
    if (this.lastMatch) return this.lastMatch;

    for (const recipe of RECIPES) {
      if (this.matches(this.grid, recipe.pattern)) {
        this.lastMatch = recipe;
        return recipe;
      }
    }
    return null;
  }

  private matches(grid: (number | null)[], pattern: (number | null)[]): boolean {
    for (let i = 0; i < 9; i++) {
      if (pattern[i] === null && grid[i] !== null) return false;
      if (pattern[i] !== null && grid[i] !== pattern[i]) return false;
    }
    return true;
  }

  craft(inventory: Inventory): boolean {
    const recipe = this.findMatch();
    if (!recipe) return false;

    // Check if we can consume ingredients
    const gridCopy = [...this.grid];
    // We need to verify inventory has the items in the grid positions
    // For simplicity, just consume from the grid
    for (let i = 0; i < 9; i++) {
      if (recipe.pattern[i] !== null) {
        // Mark consumed
        gridCopy[i] = null;
      }
    }

    // Add result
    const leftover = inventory.addItem(recipe.result.id, recipe.result.count);
    if (leftover > 0) {
      // Can't hold result — undo
      return false;
    }

    this.grid = gridCopy;
    this.lastMatch = null;

    // Actually consume items from inventory for non-grid crafting
    // For now, simple crafting uses grid items only
    return true;
  }

  clearGrid(): void {
    // Return items to inventory
    this.grid.fill(null);
    this.lastMatch = null;
  }
}
