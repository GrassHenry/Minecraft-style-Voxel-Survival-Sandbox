// Procedural pixel-art texture atlas
// Generates all textures to a single canvas, returns UV mappings

const TEX_SIZE = 16;
const ATLAS_COLS = 16;
const ATLAS_SIZE = ATLAS_COLS * TEX_SIZE;

export interface TextureEntry {
  u: number;
  v: number;
  size: number;
}

class TextureAtlas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private entries: Map<string, TextureEntry> = new Map();
  private nextSlot = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = ATLAS_SIZE;
    this.canvas.height = ATLAS_SIZE;
    const ctx = this.canvas.getContext('2d')!;
    this.ctx = ctx;
    ctx.imageSmoothingEnabled = false;
    this.generateTextures();
  }

  private getSlotCoords(slot: number): { sx: number; sy: number } {
    const col = slot % ATLAS_COLS;
    const row = Math.floor(slot / ATLAS_COLS);
    return { sx: col * TEX_SIZE, sy: row * TEX_SIZE };
  }

  private allocSlot(): { u: number; v: number; slot: number } {
    const slot = this.nextSlot++;
    const { sx, sy } = this.getSlotCoords(slot);
    return { u: sx / ATLAS_SIZE, v: sy / ATLAS_SIZE, slot };
  }

  getTexture(name: string): TextureEntry {
    return this.entries.get(name) ?? this.entries.get('missing')!;
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  private addTexture(name: string, fn: (ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D) => void): void {
    const { u, v } = this.allocSlot();
    const { sx, sy } = this.getSlotCoords(this.nextSlot - 1);
    const tmp = document.createElement('canvas');
    tmp.width = TEX_SIZE;
    tmp.height = TEX_SIZE;
    const tctx = tmp.getContext('2d')!;
    tctx.imageSmoothingEnabled = false;
    fn(tctx);
    this.ctx.drawImage(tmp, sx, sy);
    this.entries.set(name, { u, v, size: TEX_SIZE });
  }

  private generateTextures(): void {
    this.addTexture('missing', (ctx) => {
      ctx.fillStyle = '#ff00ff';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 8, 8);
      ctx.fillRect(8, 8, 8, 8);
    });

    this.addTexture('grass_top', (ctx) => {
      // Green grass with pixel variation
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const g = 100 + Math.floor(Math.random() * 40);
          const r = 30 + Math.floor(Math.random() * 20);
          ctx.fillStyle = `rgb(${r},${g},${20 + Math.floor(Math.random() * 15)})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    });

    this.addTexture('grass', (ctx) => {
      // Grass side — brown with green top
      ctx.fillStyle = '#8B6914';
      ctx.fillRect(0, 0, 16, 16);
      // Dirt-like variation
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          if (Math.random() < 0.12) {
            const v = 100 + Math.floor(Math.random() * 40);
            ctx.fillStyle = `rgb(${v},${Math.floor(v * 0.7)},${Math.floor(v * 0.3)})`;
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
      // Green top strip
      ctx.fillStyle = '#5a8f3d';
      for (let x = 0; x < 16; x++) {
        for (let h = 0; h < 4; h++) {
          const g = 100 + Math.floor(Math.random() * 30);
          ctx.fillStyle = `rgb(${35 + Math.floor(Math.random() * 15)},${g},${20 + Math.floor(Math.random() * 10)})`;
          ctx.fillRect(x, h, 1, 1);
        }
      }
    });

    this.addTexture('dirt', (ctx) => {
      // Browns with variation
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = 100 + Math.floor(Math.random() * 45);
          ctx.fillStyle = `rgb(${v},${Math.floor(v * 0.6)},${Math.floor(v * 0.3)})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Some darker spots
      for (let i = 0; i < 15; i++) {
        ctx.fillStyle = '#554420';
        ctx.fillRect(Math.floor(Math.random() * 14), Math.floor(Math.random() * 14), 2, 2);
      }
    });

    this.addTexture('stone', (ctx) => {
      const base = 128;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = base + Math.floor(Math.random() * 20);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Cracks
      for (let i = 0; i < 12; i++) {
        const v = 80 + Math.floor(Math.random() * 20);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(Math.floor(Math.random() * 14), Math.floor(Math.random() * 14), 2, 2);
      }
      // Lighter patches
      for (let i = 0; i < 8; i++) {
        const v = 155 + Math.floor(Math.random() * 15);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(Math.floor(Math.random() * 14), Math.floor(Math.random() * 14), 2, 2);
      }
    });

    this.addTexture('sand', (ctx) => {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = 210 + Math.floor(Math.random() * 30);
          ctx.fillStyle = `rgb(${v},${v - 20 + Math.floor(Math.random() * 10)},${140 + Math.floor(Math.random() * 30)})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    });

    this.addTexture('wood', (ctx) => {
      // Wood top — rings
      ctx.fillStyle = '#b8956a';
      ctx.fillRect(0, 0, 16, 16);
      // Ring pattern
      for (let r = 2; r < 8; r++) {
        ctx.strokeStyle = r % 3 === 0 ? '#8a6642' : '#c4a47a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(8, 7, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    this.addTexture('log_side', (ctx) => {
      ctx.fillStyle = '#8a6642';
      ctx.fillRect(0, 0, 16, 16);
      // Vertical bark lines
      for (let x = 0; x < 16; x++) {
        const v = 120 + Math.floor(Math.random() * 30);
        ctx.fillStyle = `rgb(${v},${Math.floor(v * 0.7)},${Math.floor(v * 0.4)})`;
        ctx.fillRect(x, 0, 1, 16);
      }
      // Darker bark spots
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = '#5a3d22';
        ctx.fillRect(Math.floor(Math.random() * 14), Math.floor(Math.random() * 14), 2, 2);
      }
    });

    this.addTexture('leaves', (ctx) => {
      // Semi-transparent green foliage
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          if (Math.random() < 0.85) {
            const g = 70 + Math.floor(Math.random() * 50);
            ctx.fillStyle = `rgb(${20 + Math.floor(Math.random() * 20)},${g},${10 + Math.floor(Math.random() * 15)})`;
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    });

    this.addTexture('planks', (ctx) => {
      ctx.fillStyle = '#c4a47a';
      ctx.fillRect(0, 0, 16, 16);
      // Horizontal plank lines
      for (let y = 4; y < 16; y += 4) {
        ctx.fillStyle = '#a08060';
        ctx.fillRect(0, y, 16, 1);
        ctx.fillStyle = '#d4b48a';
        ctx.fillRect(0, y + 1, 16, 1);
      }
      // Grain
      for (let i = 0; i < 30; i++) {
        ctx.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.05})`;
        ctx.fillRect(Math.floor(Math.random() * 15), Math.floor(Math.random() * 3) * 4 + Math.floor(Math.random() * 3), 3, 1);
      }
    });

    this.addTexture('cobblestone', (ctx) => {
      const base = 120;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = base + Math.floor(Math.random() * 15);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Stone shapes
      for (let i = 0; i < 16; i++) {
        const v = 90 + Math.floor(Math.random() * 40);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        const sx = Math.floor(Math.random() * 14);
        const sy = Math.floor(Math.random() * 14);
        const sw = 2 + Math.floor(Math.random() * 4);
        const sh = 2 + Math.floor(Math.random() * 4);
        ctx.fillRect(sx, sy, sw, sh);
        // Border
        ctx.strokeStyle = `rgba(0,0,0,0.3)`;
        ctx.lineWidth = 1;
        ctx.strokeRect(sx, sy, sw, sh);
      }
    });

    this.addTexture('coal_ore', (ctx) => {
      this.drawStoneBase(ctx);
      // Coal flecks
      for (let i = 0; i < 20; i++) {
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(2 + Math.floor(Math.random() * 12), 2 + Math.floor(Math.random() * 12), 2, 2);
      }
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = '#2a2a2a';
        ctx.fillRect(2 + Math.floor(Math.random() * 12), 2 + Math.floor(Math.random() * 12), 3, 2);
      }
    });

    this.addTexture('iron_ore', (ctx) => {
      this.drawStoneBase(ctx);
      // Iron flecks — tan/peach
      for (let i = 0; i < 14; i++) {
        ctx.fillStyle = '#c4a47a';
        ctx.fillRect(2 + Math.floor(Math.random() * 12), 2 + Math.floor(Math.random() * 12), 2, 2);
      }
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = '#d4b896';
        ctx.fillRect(2 + Math.floor(Math.random() * 12), 2 + Math.floor(Math.random() * 12), 3, 2);
      }
    });

    this.addTexture('gold_ore', (ctx) => {
      this.drawStoneBase(ctx);
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = '#ffd700';
        ctx.fillRect(2 + Math.floor(Math.random() * 12), 2 + Math.floor(Math.random() * 12), 2, 2);
      }
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = '#ffe44d';
        ctx.fillRect(2 + Math.floor(Math.random() * 12), 2 + Math.floor(Math.random() * 12), 3, 2);
      }
    });

    this.addTexture('diamond_ore', (ctx) => {
      this.drawStoneBase(ctx);
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(2 + Math.floor(Math.random() * 12), 2 + Math.floor(Math.random() * 12), 2, 2);
      }
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#80f0ff';
        ctx.fillRect(2 + Math.floor(Math.random() * 12), 2 + Math.floor(Math.random() * 12), 3, 2);
      }
    });

    this.addTexture('bedrock', (ctx) => {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = 30 + Math.floor(Math.random() * 15);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Dark pattern
      for (let i = 0; i < 20; i++) {
        ctx.fillStyle = '#000';
        ctx.fillRect(Math.floor(Math.random() * 14), Math.floor(Math.random() * 14), 2, 2);
      }
      for (let i = 0; i < 10; i++) {
        ctx.fillStyle = '#333';
        ctx.fillRect(Math.floor(Math.random() * 14), Math.floor(Math.random() * 14), 3, 2);
      }
    });

    this.addTexture('water', (ctx) => {
      // Blue water with subtle wave pattern
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const r = 30 + Math.floor(Math.random() * 15);
          const g = 80 + Math.floor(Math.random() * 40);
          const b = 180 + Math.floor(Math.random() * 50);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Subtle wave lines
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(0, 4, 16, 1);
      ctx.fillRect(0, 9, 16, 1);
      ctx.fillRect(0, 13, 16, 1);
      ctx.fillStyle = 'rgba(0,0,80,0.1)';
      ctx.fillRect(0, 2, 16, 1);
      ctx.fillRect(0, 7, 16, 1);
    });

    this.addTexture('glass', (ctx) => {
      ctx.fillStyle = 'rgba(180,220,240,0.6)';
      ctx.fillRect(0, 0, 16, 16);
      ctx.strokeStyle = 'rgba(200,230,250,0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, 16, 16);
      // Shine
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillRect(2, 2, 4, 4);
    });

    this.addTexture('torch', (ctx) => {
      // Stick handle
      ctx.fillStyle = '#8a6642';
      ctx.fillRect(7, 7, 2, 9);
      // Flame
      ctx.fillStyle = '#ffdd44';
      ctx.fillRect(5, 1, 6, 7);
      ctx.fillStyle = '#ff8800';
      ctx.fillRect(4, 2, 8, 6);
      ctx.fillStyle = '#ff4400';
      ctx.fillRect(6, 3, 4, 5);
      // Bright core
      ctx.fillStyle = '#ffeeaa';
      ctx.fillRect(7, 2, 2, 2);
      // Glow
      ctx.fillStyle = '#ffdd4488';
      ctx.fillRect(5, 4, 6, 5);
    });

    this.addTexture('furnace_top', (ctx) => {
      // Dark stone base with opening at top
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = 60 + Math.floor(Math.random() * 20);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Furnace opening
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(3, 0, 10, 4);
      // Stone rim
      ctx.fillStyle = '#555';
      ctx.fillRect(2, 0, 1, 2);
      ctx.fillRect(13, 0, 1, 2);
    });

    // Item textures (for hotbar/inventory)
    this.addTexture('stick', (ctx) => {
      ctx.fillStyle = '#8a6642';
      ctx.fillRect(4, 2, 8, 12);
      ctx.strokeStyle = '#6a4622';
      ctx.lineWidth = 1;
      ctx.strokeRect(4, 2, 8, 12);
    });

    this.addTexture('coal', (ctx) => {
      ctx.fillStyle = '#222';
      ctx.fillRect(3, 4, 10, 10);
      ctx.fillStyle = '#333';
      ctx.fillRect(4, 3, 4, 4);
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(8, 6, 5, 6);
    });

    this.addTexture('iron_ingot', (ctx) => {
      ctx.fillStyle = '#c4a47a';
      ctx.fillRect(2, 3, 12, 10);
      ctx.strokeStyle = '#8a6a4a';
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 3, 12, 10);
      ctx.fillStyle = '#e0c090';
      ctx.fillRect(4, 5, 4, 4);
    });

    this.addTexture('gold_ingot', (ctx) => {
      ctx.fillStyle = '#ffd700';
      ctx.fillRect(2, 3, 12, 10);
      ctx.strokeStyle = '#b8960a';
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 3, 12, 10);
      ctx.fillStyle = '#ffe44d';
      ctx.fillRect(4, 5, 4, 4);
    });

    this.addTexture('diamond', (ctx) => {
      ctx.fillStyle = '#00e5ff';
      ctx.fillRect(3, 2, 10, 12);
      ctx.beginPath();
      ctx.moveTo(8, 2);
      ctx.lineTo(13, 8);
      ctx.lineTo(8, 14);
      ctx.lineTo(3, 8);
      ctx.closePath();
      ctx.fillStyle = '#80f0ff';
      ctx.fill();
      ctx.strokeStyle = '#00b0c0';
      ctx.lineWidth = 1;
      ctx.stroke();
    });

    this.addTexture('wooden_pickaxe', (ctx) => {
      // Handle
      ctx.fillStyle = '#8a6642';
      ctx.fillRect(7, 3, 2, 13);
      // Head
      ctx.fillStyle = '#c4a47a';
      ctx.fillRect(2, 1, 9, 4);
      ctx.fillRect(2, 0, 4, 1);
      ctx.strokeStyle = '#6a4622';
      ctx.lineWidth = 1;
      ctx.strokeRect(2, 0, 9, 5);
    });

    this.addTexture('stone_pickaxe', (ctx) => {
      ctx.fillStyle = '#8a6642';
      ctx.fillRect(7, 3, 2, 13);
      ctx.fillStyle = '#888';
      ctx.fillRect(2, 1, 9, 4);
      ctx.fillRect(2, 0, 4, 1);
      ctx.strokeStyle = '#555';
      ctx.lineWidth = 1;
      ctx.strokeRect(2, 0, 9, 5);
    });

    this.addTexture('iron_pickaxe', (ctx) => {
      ctx.fillStyle = '#8a6642';
      ctx.fillRect(7, 3, 2, 13);
      ctx.fillStyle = '#c4a47a';
      ctx.fillRect(2, 1, 9, 4);
      ctx.fillRect(2, 0, 4, 1);
      ctx.strokeStyle = '#8a6a4a';
      ctx.lineWidth = 1;
      ctx.strokeRect(2, 0, 9, 5);
    });

    this.addTexture('crafting_table_top', (ctx) => {
      ctx.fillStyle = '#c4a47a';
      ctx.fillRect(0, 0, 16, 16);
      // Grid lines for the top surface
      ctx.strokeStyle = '#8a6642';
      ctx.lineWidth = 1;
      ctx.strokeRect(0, 0, 16, 16);
      ctx.strokeRect(4, 0, 8, 16);
      ctx.strokeRect(0, 4, 16, 8);
      // Tool icon in center-left quadrant
      ctx.fillStyle = '#6a4622';
      ctx.fillRect(1, 1, 2, 2);
      ctx.fillRect(2, 2, 2, 2);
    });

    this.addTexture('crafting_table_side', (ctx) => {
      // Plank base
      ctx.fillStyle = '#c4a47a';
      ctx.fillRect(0, 0, 16, 16);
      // Horizontal plank lines
      for (let y = 4; y < 16; y += 4) {
        ctx.fillStyle = '#a08060';
        ctx.fillRect(0, y, 16, 1);
        ctx.fillStyle = '#d4b48a';
        ctx.fillRect(0, y + 1, 16, 1);
      }
      // Top tool shelf
      ctx.fillStyle = '#8a6642';
      ctx.fillRect(2, 1, 12, 3);
    });

    this.addTexture('furnace_side', (ctx) => {
      // Dark stone base
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = 60 + Math.floor(Math.random() * 20);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // Furnace opening (darker center)
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(4, 3, 8, 10);
      // Grate lines
      ctx.fillStyle = '#333';
      ctx.fillRect(7, 2, 2, 12);
    });

    this.addTexture('lava', (ctx) => {
      // Orange/red lava with bright highlights
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const t = Math.random();
          if (t < 0.15) {
            // Bright yellow-white hot spots
            ctx.fillStyle = '#ffdd66';
          } else if (t < 0.4) {
            ctx.fillStyle = '#ff8822';
          } else if (t < 0.7) {
            ctx.fillStyle = '#ee4400';
          } else {
            ctx.fillStyle = '#cc2200';
          }
          ctx.fillRect(x, y, 1, 1);
        }
      }
    });
  }

  private drawStoneBase(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D): void {
    const base = 128;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const v = base + Math.floor(Math.random() * 15);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
}

// Singleton
let atlas: TextureAtlas | null = null;

export function getTextureAtlas(): TextureAtlas {
  if (!atlas) {
    atlas = new TextureAtlas();
  }
  return atlas;
}
