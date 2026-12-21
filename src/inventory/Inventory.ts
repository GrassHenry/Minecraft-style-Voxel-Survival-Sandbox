import { ItemStack } from './ItemStack';
import { BlockType } from '../world/BlockRegistry';

export class Inventory {
  public slots: ItemStack[];
  public selectedSlot: number = 0;
  public size: number;
  onChanged?: () => void;

  constructor(size: number = 36) {
    this.size = size;
    this.slots = [];
    for (let i = 0; i < size; i++) {
      this.slots.push(new ItemStack(BlockType.AIR, 0));
    }
  }

  getSelected(): ItemStack {
    return this.slots[this.selectedSlot];
  }

  setSelected(slot: number): void {
    if (slot >= 0 && slot < 9) {
      this.selectedSlot = slot;
      this.onChanged?.();
    }
  }

  selectSlot(slot: number): void {
    this.setSelected(slot);
  }

  addItem(itemId: number, count: number = 1): number {
    // Returns leftover count
    let remaining = count;

    // First try to merge into existing stacks
    for (let i = 0; i < this.size; i++) {
      if (remaining <= 0) break;
      const slot = this.slots[i];
      if (slot.itemId === itemId && slot.count < slot.maxStack) {
        remaining = slot.add(remaining);
      }
    }

    // Then try to add to empty slots
    for (let i = 0; i < this.size; i++) {
      if (remaining <= 0) break;
      const slot = this.slots[i];
      if (slot.isEmpty()) {
        slot.itemId = itemId;
        remaining = slot.add(remaining);
      }
    }

    this.onChanged?.();
    return remaining;
  }

  removeItem(slotIndex: number, count: number = 1): boolean {
    const slot = this.slots[slotIndex];
    if (slot.isEmpty() || slot.count < count) return false;
    slot.count -= count;
    if (slot.count <= 0) {
      slot.itemId = BlockType.AIR;
      slot.count = 0;
    }
    this.onChanged?.();
    return true;
  }

  getSlot(slot: number): ItemStack {
    return this.slots[slot];
  }

  swapSlots(a: number, b: number): void {
    const temp = this.slots[a];
    this.slots[a] = this.slots[b];
    this.slots[b] = temp;
    this.onChanged?.();
  }

  serialize(): { id: number; count: number }[] {
    return this.slots.map(s => s.serialize());
  }

  static deserialize(data: { id: number; count: number }[], size: number = 36): Inventory {
    const inv = new Inventory(size);
    for (let i = 0; i < Math.min(data.length, size); i++) {
      inv.slots[i] = ItemStack.deserialize(data[i]);
    }
    return inv;
  }
}
