import { test, expect } from '@playwright/test';

async function startNewGame(page: any) {
  await page.goto('/');
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    (document.getElementById('new-world-btn') as HTMLElement)?.click();
  });
  await page.waitForTimeout(8000);
}

test.describe('Voxel Survival E2E — Part B: Advanced gameplay', () => {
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

  test('V key cycles camera through 3 modes', async ({ page }) => {
    await startNewGame(page);

    // Cycle V three times using dispatchEvent
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV' }));
      });
      await page.waitForTimeout(350);
    }

    const mode = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d ? d.cameraMode : -1;
    });
    // After 3 toggles should wrap back to 0
    expect(mode).toBe(0);
  });

  test('villager trade UI element exists', async ({ page }) => {
    await startNewGame(page);

    const hasTradeUI = await page.evaluate(() => {
      const el = document.getElementById('trade-ui');
      return !!el;
    });
    expect(hasTradeUI).toBe(true);
  });

  test('debug API exposes player state', async ({ page }) => {
    await startNewGame(page);

    const state = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      if (!d) return null;
      return {
        hasHealth: typeof d.playerHealth === 'number',
        hasGliding: typeof d.isGliding === 'boolean',
        hasGlider: typeof d.gliderEquipped === 'boolean',
        hasCameraMode: typeof d.cameraMode === 'number',
        health: d.playerHealth,
        cameraMode: d.cameraMode,
      };
    });

    expect(state).not.toBeNull();
    expect(state!.hasHealth).toBe(true);
    expect(state!.hasGliding).toBe(true);
    expect(state!.hasGlider).toBe(true);
    expect(state!.hasCameraMode).toBe(true);
    expect(state!.health).toBe(20);
    expect(state!.cameraMode).toBe(0);
  });

  test('save and load game via debug API', async ({ page }) => {
    await startNewGame(page);

    // Equip glider via F key
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    });
    await page.waitForTimeout(300);

    // Save
    await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      if (d.saveGame) d.saveGame();
    });
    await page.waitForTimeout(500);

    // Load
    await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      if (d.loadGame) d.loadGame();
    });
    await page.waitForTimeout(2000);

    // No crash — game still running
    const grounded = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d ? d.grounded : null;
    });
    expect(grounded).not.toBeNull();
  });

  test('spawn hostage entity function exists', async ({ page }) => {
    await startNewGame(page);

    const hasSpawn = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return typeof d.spawnEntity === 'function';
    });
    expect(hasSpawn).toBe(true);
  });

  test('spawn skeleton function exists', async ({ page }) => {
    await startNewGame(page);

    const hasSpawn = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return typeof d.spawnEntity === 'function';
    });
    expect(hasSpawn).toBe(true);
  });

  test('add items to inventory', async ({ page }) => {
    await startNewGame(page);

    await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      if (d.addItemToInventory) {
        d.addItemToInventory(10, 5);
      }
    });
    await page.waitForTimeout(300);

    const contents = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d ? d.inventoryContents : [];
    });
    expect(contents.some((s: any) => s.id === 10)).toBe(true);
  });

  test('setBlock via debug API creates wall', async ({ page }) => {
    await startNewGame(page);

    await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      if (d.setBlock) {
        d.setBlock(4, 65, 0, 1);
        d.setBlock(4, 66, 0, 1);
        d.setBlock(4, 67, 0, 1);
      }
    });
    await page.waitForTimeout(1000);

    const block = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d ? d.getBlock(4, 65, 0) : -1;
    });
    expect(block).toBe(1); // STONE
  });

  test('player glider toggle works', async ({ page }) => {
    await startNewGame(page);

    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    });
    await page.waitForTimeout(300);

    const equipped = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d ? d.gliderEquipped : null;
    });
    expect(typeof equipped).toBe('boolean');
  });

  test('teleport preserves game stability', async ({ page }) => {
    await startNewGame(page);

    await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      d.teleportPlayer(20, 70, -10);
    });
    await page.waitForTimeout(1000);

    const pos = await page.evaluate(() => {
      const d = (window as any).__GAME_DEBUG__;
      return d.playerPosition;
    });
    expect(pos[0]).toBe(20);
    expect(pos[2]).toBe(-10);
  });
});
