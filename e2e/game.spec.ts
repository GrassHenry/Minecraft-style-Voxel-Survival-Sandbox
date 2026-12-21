import { test, expect } from '@playwright/test';

async function startNewGame(page: any) {
  await page.goto('/');
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    (document.getElementById('new-world-btn') as HTMLElement)?.click();
  });
  // Wait for chunk loading and mesh building to complete
  await page.waitForTimeout(8000);
}

test.describe('Voxel Survival Game', () => {
  test.beforeEach(async ({ page }) => {
    page.on('pageerror', err => {
      console.error('Page error:', err.message);
    });
    page.on('console', msg => {
      if (msg.type() === 'error' && !msg.text().includes('404')) {
        console.error('Console error:', msg.text());
      }
    });
  });

  test('page loads without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.goto('/');
    await page.waitForTimeout(2000);

    const realErrors = errors.filter(e => !e.includes('404'));
    expect(realErrors.length).toBe(0);
  });

  test('canvas renders with visible content', async ({ page }) => {
    await startNewGame(page);

    const canvasCount = await page.evaluate(() => document.querySelectorAll('canvas').length);
    expect(canvasCount).toBeGreaterThan(0);

    const hasContent = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      if (!c) return false;
      const tmp = document.createElement('canvas');
      tmp.width = c.width;
      tmp.height = c.height;
      const ctx = tmp.getContext('2d')!;
      ctx.drawImage(c, 0, 0);

      const samples: string[] = [];
      for (let y = 100; y < 500; y += 80) {
        for (let x = 100; x < 1000; x += 150) {
          const p = ctx.getImageData(x, y, 1, 1).data;
          samples.push(`${p[0]},${p[1]},${p[2]}`);
        }
      }
      const unique = new Set(samples);
      return unique.size > 3;
    });
    expect(hasContent).toBe(true);
  });

  test('hotbar slot selection works', async ({ page }) => {
    await startNewGame(page);

    const initial = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      if (!d) return -1;
      return d.selectedHotbarSlot;
    });
    expect(initial).toBe(0);

    // Use evaluate to dispatch keyboard event
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '3' }));
    });
    await page.waitForTimeout(200);

    const after = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d.selectedHotbarSlot;
    });
    expect(after).toBe(2);
  });

  test('player spawns above terrain and becomes grounded', async ({ page }) => {
    await startNewGame(page);

    // Poll until grounded — allow more time for chunk loading
    let grounded = false;
    let posY = 0;
    for (let i = 0; i < 20; i++) {
      const state = await page.evaluate(() => {
        const d = (window as any).__GAME_DEBUG__;
        if (!d) return null;
        return { y: d.playerPosition[1], grounded: d.grounded };
      });
      if (state) {
        posY = state.y;
        grounded = state.grounded;
        if (grounded) break;
      }
      await page.waitForTimeout(500);
    }

    expect(posY).toBeGreaterThan(40);
    expect(posY).toBeLessThan(80);
    expect(grounded).toBe(true);
  });

  test('debug API is exposed', async ({ page }) => {
    await startNewGame(page);

    const hasDebug = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d !== undefined && d !== null;
    });
    expect(hasDebug).toBe(true);
  });

  test('debug API getBlock returns correct values', async ({ page }) => {
    await startNewGame(page);

    const blocks = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return {
        air: d.getBlock(0, 100, 0),
        terrain: d.getBlock(0, 48, 0),
      };
    });

    expect(blocks.air).toBe(0);
    expect(blocks.terrain).not.toBe(0);
  });

  test('block breaking via debug API removes block', async ({ page }) => {
    await startNewGame(page);

    const before = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d.getBlock(0, 48, 0);
    });
    expect(before).not.toBe(0);

    await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      d.breakBlock(0, 48, 0);
    });
    // Wait for mesh rebuild
    await page.waitForTimeout(2000);

    const after = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d.getBlock(0, 48, 0);
    });
    expect(after).toBe(0);
  });

  test('block placement via debug API adds block', async ({ page }) => {
    await startNewGame(page);

    await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      d.placeBlock(0, 52, 0, 2);
    });
    await page.waitForTimeout(2000);

    const placed = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d.getBlock(0, 52, 0);
    });
    expect(placed).toBe(2);
  });

  test('negative coordinates work', async ({ page }) => {
    await startNewGame(page);

    const negBlock = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      d.teleportPlayer(-100, 60, -100);
      return {
        pos: d.playerPosition,
        block: d.getBlock(-100, 48, -100),
      };
    });

    expect(negBlock.pos[0]).toBe(-100);
    expect(negBlock.pos[2]).toBe(-100);
    expect(typeof negBlock.block).toBe('number');
  });

  test('player teleport works', async ({ page }) => {
    await startNewGame(page);

    await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      d.teleportPlayer(50, 70, 50);
    });

    await page.waitForTimeout(200);

    const pos = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d.playerPosition;
    });

    expect(pos[0]).toBe(50);
    expect(pos[1]).toBeLessThanOrEqual(70);
    expect(pos[1]).toBeGreaterThan(69);
    expect(pos[2]).toBe(50);
  });
});
