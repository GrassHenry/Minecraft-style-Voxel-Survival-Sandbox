/**
 * Reusable item-use action framework.
 *
 * Manages hold-to-use actions like eating food, with start/continue/complete/cancel
 * lifecycle.  Right-click held on an item triggers "use" if the item has a registered
 * action; releasing before the full duration cancels.  Placing blocks takes priority
 * when the crosshair is on a solid block face.
 */

import { BlockType, getBlockProps } from '../world/BlockRegistry';

// =========================================================================
// Types
// =========================================================================

export enum UsePhase {
  Idle,
  InProgress,
  Complete,
  Cancelled,
}

export interface UseState {
  phase: UsePhase;
  /** 0–1 progress toward completion */
  progress: number;
  /** The item ID being used */
  itemId: number;
  /** Inventory slot the item is in */
  slotIndex: number;
}

export interface UseContext {
  /** Current hunger (0–20) */
  hunger: number;
  /** Current health (0–20) */
  health: number;
  /** Does the held item have a valid use action? */
  canUse: boolean;
  /** Duration in seconds required to complete the use */
  useDuration: number;
}

export interface UseResult {
  /** New hunger value */
  hunger: number;
  /** New health value */
  health: number;
  /** Number of items to consume (0 = none) */
  itemConsumed: number;
  /** Should the item be removed from the slot? */
  removeItem: boolean;
}

// =========================================================================
// Food definitions
// =========================================================================

interface FoodDef {
  itemId: number;
  hunger: number;
  duration: number;
}

const FOOD_DEFS: Map<number, FoodDef> = new Map();

export function registerFood(itemId: number, hungerRestore: number, useDuration: number): void {
  FOOD_DEFS.set(itemId, { itemId, hunger: hungerRestore, duration: useDuration });
}

/** Initialize built-in foods */
export function initFoodDefs(): void {
  registerFood(BlockType.APPLE, 4, 1.6);
  registerFood(BlockType.BREAD, 5, 2.0);
  registerFood(BlockType.RAW_PORK, 3, 2.0);
  registerFood(BlockType.RAW_BEEF, 3, 2.0);
  registerFood(BlockType.RAW_CHICKEN, 2, 1.5);
  registerFood(BlockType.COAL, 1, 1.0); // slightly edible — restores 1 hunger
}

// =========================================================================
// Public API
// =========================================================================

export function getFoodDef(itemId: number): FoodDef | undefined {
  return FOOD_DEFS.get(itemId);
}

/** Is there a registered use action for this item? */
export function hasItemUse(itemId: number): boolean {
  return FOOD_DEFS.has(itemId);
}

/** Get the use context for the currently held item */
export function getUseContext(itemId: number, hunger: number): UseContext {
  const food = FOOD_DEFS.get(itemId);
  return {
    hunger,
    health: 20, // unused for now
    canUse: food !== undefined && hunger < 20,
    useDuration: food?.duration ?? 0,
  };
}

/** Create a new idle use state */
export function createUseState(): UseState {
  return { phase: UsePhase.Idle, progress: 0, itemId: 0, slotIndex: 0 };
}

/**
 * Tick the item-use state.
 *
 * Called every frame while right-click is held and no block is targeted.
 *
 * @param state     current use state (mutated)
 * @param itemId    the item in the held slot
 * @param slotIndex the currently selected slot
 * @param hunger    current hunger
 * @param dt        delta time
 * @param keyHeld   is the use key currently held?
 */
export function tickUse(
  state: UseState,
  itemId: number,
  slotIndex: number,
  hunger: number,
  dt: number,
  keyHeld: boolean,
): UseResult {
  const food = FOOD_DEFS.get(itemId);
  const result: UseResult = { hunger, health: 20, itemConsumed: 0, removeItem: false };

  // Cannot use
  if (!food || hunger >= 20) {
    state.phase = UsePhase.Idle;
    state.progress = 0;
    return result;
  }

  // Slot changed → cancel
  if (state.phase === UsePhase.InProgress && state.slotIndex !== slotIndex) {
    state.phase = UsePhase.Cancelled;
    state.progress = 0;
    return result;
  }

  // Key released mid-use → cancel
  if (!keyHeld && state.phase === UsePhase.InProgress) {
    state.phase = UsePhase.Cancelled;
    state.progress = 0;
    return result;
  }

  // Start use
  if (keyHeld && state.phase !== UsePhase.InProgress) {
    state.phase = UsePhase.InProgress;
    state.progress = 0;
    state.itemId = itemId;
    state.slotIndex = slotIndex;
  }

  // Continue use
  if (state.phase === UsePhase.InProgress && keyHeld) {
    state.progress += dt / food.duration;

    if (state.progress >= 1.0) {
      state.progress = 0;
      state.phase = UsePhase.Idle;
      result.hunger = Math.min(20, hunger + food.hunger);
      result.itemConsumed = 1;
      result.removeItem = true;
    }
  }

  return result;
}
