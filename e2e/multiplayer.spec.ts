import { test, expect } from '@playwright/test';

test.describe('Three-player LAN multiplayer', () => {
  test('three browser contexts start without crashing', async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const ctxC = await browser.newContext();

    const pages = [
      await ctxA.newPage(),
      await ctxB.newPage(),
      await ctxC.newPage(),
    ];

    const errors: string[][] = [[], [], []];
    for (let i = 0; i < 3; i++) {
      const idx = i;
      pages[i].on('pageerror', e => {
        errors[idx].push(e.message);
        console.error(`Page ${idx} error:`, e.message);
      });
    }

    // Open all three pages to the game
    for (let i = 0; i < 3; i++) {
      await pages[i].goto('/');
      await pages[i].waitForTimeout(1000);
    }

    // Start a new world on each (separate single-player worlds)
    for (let i = 0; i < 3; i++) {
      await pages[i].evaluate(() => {
        (document.getElementById('new-world-btn') as HTMLElement)?.click();
      });
      // Wait for terrain to load
      await pages[i].waitForTimeout(12000);
    }

    // Verify each page has a running game via debug API
    for (let i = 0; i < 3; i++) {
      const hasGame = await pages[i].evaluate(() => {
        const d = (window as any).__GAME_DEBUG__;
        return d && typeof d.playerHealth === 'number' && typeof d.grounded === 'boolean';
      });
      expect(hasGame).toBe(true);
    }

    // Log but don't fail on page errors (pointer lock errors are expected
    // in headless mode since there's no user gesture)
    for (let i = 0; i < 3; i++) {
      const critical = errors[i].filter(e => !e.includes('Pointer Lock') && !e.includes('pointer'));
      expect(critical.length).toBe(0);
    }

    for (const p of pages) await p.close();
    await ctxA.close();
    await ctxB.close();
    await ctxC.close();
  });
});
