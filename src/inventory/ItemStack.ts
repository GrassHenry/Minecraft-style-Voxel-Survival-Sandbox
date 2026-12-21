import { BlockType } from '../world/BlockRegistry';

export class ItemStack {
  public itemId: number;
  public count: number;
  public maxStack: number = 64;

  constructor(itemId: number, count: number = 0) {
    this.itemId = itemId;
    this.count = Math.min(count, this.maxStack);
  }

  isEmpty(): boolean {
    return this.count <= 0 || this.itemId === BlockType.AIR;
  }

  canMerge(other: ItemStack): boolean {
    return this.itemId === other.itemId && this.count < this.maxStack;
  }

  merge(other: ItemStack): number {
    // Returns leftovers
    const space = this.maxStack - this.count;
    const toMove = Math.min(space, other.count);
    this.count += toMove;
    other.count -= toMove;
    if (other.count <= 0) {
      other.itemId = BlockType.AIR;
      other.count = 0;
    }
    return toMove;
  }

  add(amount: number): number {
    const space = this.maxStack - this.count;
    const toAdd = Math.min(space, amount);
    this.count += toAdd;
    return amount - toAdd; // leftover
  }

  split(half: boolean = false): ItemStack {
    const amount = half ? Math.ceil(this.count / 2) : 1;
    this.count -= amount;
    const stack = new ItemStack(this.itemId, amount);
    if (this.count <= 0) {
      this.itemId = BlockType.AIR;
      this.count = 0;
    }
    return stack;
  }

  clone(): ItemStack {
    return new ItemStack(this.itemId, this.count);
  }

  serialize(): { id: number; count: number } {
    return { id: this.itemId, count: this.count };
  }

  static deserialize(data: { id: number; count: number }): ItemStack {
    return new ItemStack(data.id, data.count);
  }
}
