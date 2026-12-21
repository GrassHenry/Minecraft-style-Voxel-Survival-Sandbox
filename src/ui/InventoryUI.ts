import { Inventory } from '../inventory/Inventory';
import { Crafting } from '../inventory/Crafting';
import { getTextureAtlas } from '../world/TextureAtlas';
import { getBlockProps } from '../world/BlockRegistry';

export class InventoryUI {
  private inventory: Inventory;
  private crafting: Crafting;
  private screen: HTMLElement;
  private visible: boolean = false;
  private draggedStack: { slotIndex: number; isCrafting: boolean; gridIdx?: number } | null = null;

  constructor(inventory: Inventory, crafting: Crafting) {
    this.inventory = inventory;
    this.crafting = crafting;
    this.screen = document.getElementById('inventory-screen')!;

    document.getElementById('close-inv-btn')?.addEventListener('click', () => this.hide());
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }

  show(): void {
    this.visible = true;
    this.screen.classList.add('open');
    this.render();
  }

  hide(): void {
    this.visible = false;
    this.screen.classList.remove('open');
    // Return crafting grid items to inventory
    for (let i = 0; i < 9; i++) {
      if (this.crafting.grid[i] !== null) {
        this.inventory.addItem(this.crafting.grid[i]!, 1);
        this.crafting.grid[i] = null;
      }
    }
  }

  isVisible(): boolean {
    return this.visible;
  }

  render(): void {
    this.renderCraftingGrid();
    this.renderInventoryGrid();
    this.renderCraftingResult();
  }

  private renderCraftingGrid(): void {
    const grid = document.getElementById('crafting-grid')!;
    grid.innerHTML = '';

    for (let i = 0; i < 9; i++) {
      const div = this.createSlot(this.crafting.grid[i], () => {
        // Click to put item from selected slot into crafting
        const held = this.inventory.getSelected();
        if (!held.isEmpty() && this.crafting.grid[i] === null) {
          this.crafting.grid[i] = held.itemId;
          this.inventory.removeItem(this.inventory.selectedSlot, 1);
          this.render();
        } else if (this.crafting.grid[i] !== null) {
          // Return to inventory
          this.inventory.addItem(this.crafting.grid[i]!, 1);
          this.crafting.grid[i] = null;
          this.render();
        }
      }, i);
      grid.appendChild(div);
    }
  }

  private renderInventoryGrid(): void {
    const grid = document.getElementById('inventory-grid')!;
    grid.innerHTML = '';

    for (let i = 0; i < this.inventory.size; i++) {
      const slot = this.inventory.getSlot(i);
      const slotIdx = i;
      const div = this.createSlot(
        slot.isEmpty() ? null : slot.itemId,
        () => {
          // Left click: swap with selected or pick up
          const held = this.inventory.getSelected();
          if (held.isEmpty() && !slot.isEmpty()) {
            // Pick up entire stack
            this.inventory.swapSlots(this.inventory.selectedSlot, slotIdx);
          } else if (!held.isEmpty() && slot.isEmpty()) {
            // Place item
            this.inventory.swapSlots(this.inventory.selectedSlot, slotIdx);
          } else if (!held.isEmpty() && !slot.isEmpty() && held.itemId === slot.itemId) {
            // Merge
            slot.merge(held);
            if (held.count <= 0) {
              held.itemId = 0;
              held.count = 0;
            }
          } else {
            this.inventory.swapSlots(this.inventory.selectedSlot, slotIdx);
          }
          this.render();
        },
        i,
        slot.count,
        i === this.inventory.selectedSlot
      );

      // Right click for split
      div.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const slot = this.inventory.getSlot(slotIdx);
        if (!slot.isEmpty()) {
          const split = slot.split(true);
          // Find empty slot for split
          const leftover = this.inventory.addItem(split.itemId, split.count);
          if (leftover > 0) {
            // Put back
            slot.count += split.count - leftover;
          }
          this.render();
        }
      });

      grid.appendChild(div);
    }
  }

  private renderCraftingResult(): void {
    const result = document.getElementById('crafting-result')!;
    result.innerHTML = '';

    const recipe = this.crafting.findMatch();
    if (recipe) {
      const canvas = document.createElement('canvas');
      canvas.width = 40;
      canvas.height = 40;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;

      const atlas = getTextureAtlas();
      const props = getBlockProps(recipe.result.id);
      const texName = props.isItem
        ? props.name.toLowerCase().replace(/ /g, '_')
        : props.topTexture;
      const tex = atlas.getTexture(texName);
      ctx.drawImage(
        atlas.getCanvas(),
        tex.u * 256, tex.v * 256, 16, 16,
        0, 0, 40, 40
      );

      result.appendChild(canvas);

      result.onclick = () => {
        if (this.crafting.craft(this.inventory)) {
          this.render();
          this.inventory.onChanged?.();
        }
      };
    } else {
      result.textContent = '→';
    }
  }

  private createSlot(
    itemId: number | null,
    onClick: () => void,
    index?: number,
    count?: number,
    selected?: boolean
  ): HTMLElement {
    const div = document.createElement('div');
    div.className = 'inv-slot' + (selected ? ' selected' : '');
    div.addEventListener('click', onClick);

    if (itemId !== null) {
      const atlas = getTextureAtlas();
      const props = getBlockProps(itemId);
      const texName = props.isItem
        ? props.name.toLowerCase().replace(/ /g, '_')
        : props.topTexture;
      const tex = atlas.getTexture(texName);

      const canvas = document.createElement('canvas');
      canvas.width = 40;
      canvas.height = 40;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        atlas.getCanvas(),
        tex.u * 256, tex.v * 256, 16, 16,
        0, 0, 40, 40
      );
      div.appendChild(canvas);

      if (count && count > 1) {
        const countEl = document.createElement('span');
        countEl.className = 'count';
        countEl.textContent = `${count}`;
        div.appendChild(countEl);
      }
    }

    return div;
  }
}
