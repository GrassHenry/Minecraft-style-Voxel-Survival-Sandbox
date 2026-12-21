import { Inventory } from '../inventory/Inventory';
import { getTextureAtlas } from '../world/TextureAtlas';
import { getBlockProps, BlockType } from '../world/BlockRegistry';

export class Hotbar {
  private inventory: Inventory;
  private container: HTMLElement;

  constructor(inventory: Inventory) {
    this.inventory = inventory;
    this.container = document.getElementById('hotbar')!;
    this.render();
    this.inventory.onChanged = () => this.render();

    // Listen for number keys and scroll wheel
    window.addEventListener('keydown', (e) => {
      const num = parseInt(e.key);
      if (num >= 1 && num <= 9) {
        this.inventory.selectSlot(num - 1);
        this.render();
      }
    });

    window.addEventListener('wheel', (e) => {
      if (e.deltaY > 0) {
        this.inventory.selectSlot((this.inventory.selectedSlot + 1) % 9);
      } else if (e.deltaY < 0) {
        this.inventory.selectSlot((this.inventory.selectedSlot + 8) % 9);
      }
      this.render();
    });
  }

  render(): void {
    const atlas = getTextureAtlas();
    const canvas = atlas.getCanvas();
    const TEX_SIZE = 16;

    this.container.innerHTML = '';

    for (let i = 0; i < 9; i++) {
      const slot = this.inventory.getSlot(i);
      const div = document.createElement('div');
      div.className = 'hotbar-slot' + (i === this.inventory.selectedSlot ? ' selected' : '');

      // Slot number
      const numLabel = document.createElement('span');
      numLabel.className = 'slot-num';
      numLabel.textContent = `${i + 1}`;
      div.appendChild(numLabel);

      if (!slot.isEmpty()) {
        const props = getBlockProps(slot.itemId);
        const texName = props.isItem ? props.name.toLowerCase().replace(/ /g, '_') : props.topTexture;
        const tex = atlas.getTexture(texName);

        const img = document.createElement('canvas');
        img.width = 40;
        img.height = 40;
        const ictx = img.getContext('2d')!;
        ictx.imageSmoothingEnabled = false;
        ictx.drawImage(
          canvas,
          tex.u * 256, tex.v * 256, TEX_SIZE, TEX_SIZE,
          0, 0, 40, 40
        );

        div.appendChild(img);

        if (slot.count > 1) {
          const countEl = document.createElement('span');
          countEl.className = 'count';
          countEl.textContent = `${slot.count}`;
          div.appendChild(countEl);
        }
      }

      this.container.appendChild(div);
    }
  }
}
