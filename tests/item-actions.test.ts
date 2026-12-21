import { describe, it, expect, beforeEach } from 'vitest';
import {
  tickUse, createUseState, registerFood, getFoodDef,
  hasItemUse, getUseContext, initFoodDefs, UseState,
} from '../src/inventory/ItemActions';
import { BlockType } from '../src/world/BlockRegistry';

describe('ItemActions — food registration', () => {
  it('registers food definitions', () => {
    initFoodDefs();
    expect(getFoodDef(BlockType.APPLE)).toBeDefined();
    expect(getFoodDef(BlockType.BREAD)).toBeDefined();
    expect(getFoodDef(BlockType.APPLE)!.hunger).toBe(4);
    expect(getFoodDef(BlockType.BREAD)!.hunger).toBe(5);
    expect(getFoodDef(BlockType.BREAD)!.duration).toBe(2.0);
  });

  it('returns undefined for non-food items', () => {
    expect(getFoodDef(BlockType.STONE)).toBeUndefined();
  });

  it('hasItemUse returns correct values', () => {
    initFoodDefs();
    expect(hasItemUse(BlockType.APPLE)).toBe(true);
    expect(hasItemUse(BlockType.STICK)).toBe(false);
  });

  it('getUseContext returns canUse=false at full hunger', () => {
    initFoodDefs();
    const ctx = getUseContext(BlockType.APPLE, 20);
    expect(ctx.canUse).toBe(false);
  });

  it('getUseContext returns canUse=true when hungry', () => {
    initFoodDefs();
    const ctx = getUseContext(BlockType.APPLE, 15);
    expect(ctx.canUse).toBe(true);
    expect(ctx.useDuration).toBe(1.6);
  });
});

describe('ItemActions — eating lifecycle', () => {
  beforeEach(() => {
    initFoodDefs();
  });

  function simulateEat(itemId: number, startHunger: number, holdDuration: number, dt: number) {
    const state = createUseState();
    let hunger = startHunger;
    let consumed = 0;

    const food = getFoodDef(itemId)!;
    const totalFrames = Math.ceil(holdDuration / dt);

    for (let i = 0; i < totalFrames; i++) {
      const result = tickUse(state, itemId, 0, hunger, dt, true);
      hunger = result.hunger;
      consumed += result.itemConsumed;
    }

    return { state, hunger, consumed };
  }

  it('complete eating restores hunger', () => {
    const { hunger, consumed } = simulateEat(BlockType.APPLE, 15, 2.0, 1 / 60);
    expect(hunger).toBe(19); // 15 + 4
    expect(consumed).toBe(1);
  });

  it('does not exceed max hunger', () => {
    const { hunger } = simulateEat(BlockType.BREAD, 18, 3.0, 1 / 60);
    expect(hunger).toBe(20);
  });

  it('cancel before completion: no consumption, no hunger change', () => {
    const state = createUseState();

    // Hold for 0.5s (less than the 1.6s apple duration)
    for (let i = 0; i < 30; i++) {
      tickUse(state, BlockType.APPLE, 0, 15, 1 / 60, true);
    }
    expect(state.progress).toBeGreaterThan(0);

    // Release
    const result = tickUse(state, BlockType.APPLE, 0, 15, 1 / 60, false);
    expect(result.hunger).toBe(15);
    expect(result.itemConsumed).toBe(0);
  });

  it('slot change cancels', () => {
    const state = createUseState();

    // Start eating on slot 0
    tickUse(state, BlockType.APPLE, 0, 15, 1 / 60, true);
    expect(state.progress).toBeGreaterThan(0);

    // Switch to slot 1
    tickUse(state, BlockType.APPLE, 1, 15, 1 / 60, true);
    expect(state.progress).toBe(0); // cancelled
  });

  it('eating at full hunger does not start', () => {
    const state = createUseState();
    const result = tickUse(state, BlockType.APPLE, 0, 20, 1 / 60, true);
    expect(result.hunger).toBe(20);
    expect(result.itemConsumed).toBe(0);
    expect(state.progress).toBe(0);
  });
});
