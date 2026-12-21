import { describe, it, expect } from 'vitest';
import { Inventory } from '../src/inventory/Inventory';
import { ItemStack } from '../src/inventory/ItemStack';
import { BlockType } from '../src/world/BlockRegistry';

describe('ItemStack', () => {
  it('creates empty stack by default', () => {
    const stack = new ItemStack(BlockType.AIR, 0);
    expect(stack.isEmpty()).toBe(true);
  });

  it('creates stack with items', () => {
    const stack = new ItemStack(BlockType.STONE, 10);
    expect(stack.isEmpty()).toBe(false);
    expect(stack.count).toBe(10);
  });

  it('clamps count to maxStack', () => {
    const stack = new ItemStack(BlockType.STONE, 100);
    expect(stack.count).toBe(64);
  });

  it('canMerge returns true for same item with space', () => {
    const a = new ItemStack(BlockType.DIRT, 10);
    const b = new ItemStack(BlockType.DIRT, 5);
    expect(a.canMerge(b)).toBe(true);
  });

  it('canMerge returns false for full stacks', () => {
    const a = new ItemStack(BlockType.DIRT, 64);
    const b = new ItemStack(BlockType.DIRT, 5);
    expect(a.canMerge(b)).toBe(false);
  });

  it('canMerge returns false for different items', () => {
    const a = new ItemStack(BlockType.DIRT, 10);
    const b = new ItemStack(BlockType.STONE, 5);
    expect(a.canMerge(b)).toBe(false);
  });

  it('merge moves items correctly', () => {
    const a = new ItemStack(BlockType.DIRT, 10);
    const b = new ItemStack(BlockType.DIRT, 30);
    a.merge(b);
    expect(a.count).toBe(40);
    expect(b.count).toBe(0);
    expect(b.isEmpty()).toBe(true);
  });

  it('merge handles overflow', () => {
    const a = new ItemStack(BlockType.DIRT, 60);
    const b = new ItemStack(BlockType.DIRT, 10);
    a.merge(b);
    expect(a.count).toBe(64);
    expect(b.count).toBe(6);
  });

  it('split halves correctly', () => {
    const a = new ItemStack(BlockType.STONE, 10);
    const b = a.split(true);
    expect(a.count).toBe(5);
    expect(b.count).toBe(5);
  });

  it('serialize and deserialize round-trip', () => {
    const stack = new ItemStack(BlockType.GRASS, 42);
    const data = stack.serialize();
    const restored = ItemStack.deserialize(data);
    expect(restored.itemId).toBe(BlockType.GRASS);
    expect(restored.count).toBe(42);
  });
});

describe('Inventory', () => {
  it('creates inventory with correct size', () => {
    const inv = new Inventory(36);
    expect(inv.slots.length).toBe(36);
  });

  it('all slots start empty', () => {
    const inv = new Inventory(36);
    for (const slot of inv.slots) {
      expect(slot.isEmpty()).toBe(true);
    }
  });

  it('addItem inserts into empty slot', () => {
    const inv = new Inventory(36);
    inv.addItem(BlockType.DIRT, 10);
    expect(inv.slots[0].itemId).toBe(BlockType.DIRT);
    expect(inv.slots[0].count).toBe(10);
  });

  it('addItem merges with existing stack', () => {
    const inv = new Inventory(36);
    inv.addItem(BlockType.DIRT, 10);
    inv.addItem(BlockType.DIRT, 5);
    expect(inv.slots[0].count).toBe(15);
  });

  it('addItem spills to next slot when full', () => {
    const inv = new Inventory(36);
    inv.addItem(BlockType.DIRT, 64);
    inv.addItem(BlockType.DIRT, 10);
    expect(inv.slots[0].count).toBe(64);
    expect(inv.slots[1].count).toBe(10);
  });

  it('selectedSlot defaults to 0', () => {
    const inv = new Inventory(36);
    expect(inv.selectedSlot).toBe(0);
  });

  it('selectSlot changes selection', () => {
    const inv = new Inventory(36);
    inv.selectSlot(5);
    expect(inv.selectedSlot).toBe(5);
  });

  it('removeItem removes items', () => {
    const inv = new Inventory(36);
    inv.addItem(BlockType.DIRT, 10);
    const removed = inv.removeItem(0, 3);
    expect(removed).toBe(true);
    expect(inv.slots[0].count).toBe(7);
  });

  it('removeItem clears slot when empty', () => {
    const inv = new Inventory(36);
    inv.addItem(BlockType.DIRT, 10);
    inv.removeItem(0, 10);
    expect(inv.slots[0].isEmpty()).toBe(true);
  });

  it('swapSlots exchanges items', () => {
    const inv = new Inventory(36);
    inv.addItem(BlockType.DIRT, 10);
    inv.addItem(BlockType.STONE, 5);
    inv.swapSlots(0, 1);
    expect(inv.slots[0].itemId).toBe(BlockType.STONE);
    expect(inv.slots[1].itemId).toBe(BlockType.DIRT);
  });

  it('serialize and deserialize round-trip', () => {
    const inv = new Inventory(36);
    inv.addItem(BlockType.DIRT, 10);
    inv.addItem(BlockType.STONE, 64);
    inv.selectedSlot = 2;
    const data = inv.serialize();
    const restored = Inventory.deserialize(data, 36);
    expect(restored.slots[0].itemId).toBe(BlockType.DIRT);
    expect(restored.slots[0].count).toBe(10);
    expect(restored.slots[1].itemId).toBe(BlockType.STONE);
    expect(restored.slots[1].count).toBe(64);
  });
});
