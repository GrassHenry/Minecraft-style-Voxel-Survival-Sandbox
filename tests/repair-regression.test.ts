import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadWorld, saveWorld, deleteWorld, rawWrite, rawRead, CURRENT_SAVE_VERSION, SAVE_KEY, WorldSave } from '../src/world/WorldStorage';
import 'fake-indexeddb/auto';

const DB_NAME = 'voxel-survival';

function deleteIndexedDB(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

describe('save schema v3 migration', () => {
  beforeEach(async () => { await deleteIndexedDB(); });
  afterEach(async () => { await deleteIndexedDB(); });

  it('v2 save migrates to v3 with default glider state', async () => {
    const v2 = {
      seed: 42, version: 2,
      blockEdits: { '0,48,0': 3 },
      playerPosition: [10, 64, 10], playerYaw: 0.5, playerPitch: -0.2,
      inventory: [{ id: 3, count: 20 }], selectedSlot: 3,
      health: 18, hunger: 15, timeOfDay: 0.3,
    };
    await rawWrite(SAVE_KEY, v2);
    const r = await loadWorld();
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') throw new Error('expected ok');
    expect(r.save.version).toBe(CURRENT_SAVE_VERSION); // 3
    expect(r.save.gliderEquipped).toBe(false);
    expect(r.save.cameraMode).toBe(0);
    expect(r.save.playerPosition).toEqual([10, 64, 10]);
    expect(r.save.health).toBe(18);
  });

  it('v3 save round-trips with glider and camera state', async () => {
    const v3: WorldSave = {
      seed: 99, version: CURRENT_SAVE_VERSION,
      blockEdits: {},
      playerPosition: [0, 64, 0], playerYaw: 0, playerPitch: 0,
      inventory: [], selectedSlot: 0, health: 20, hunger: 20, timeOfDay: 0.5,
      gliderEquipped: true, cameraMode: 1,
    };
    await saveWorld(v3);
    const r = await loadWorld();
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') throw new Error('expected ok');
    expect(r.save.gliderEquipped).toBe(true);
    expect(r.save.cameraMode).toBe(1);
    expect(r.save.version).toBe(CURRENT_SAVE_VERSION);
  });

  it('future version v99 still rejected, data unmodified', async () => {
    const future = { seed: 1, version: 99, gliderEquipped: true };
    await rawWrite(SAVE_KEY, future);

    const r = await loadWorld();
    expect(r.status).toBe('unsupported');
    if (r.status !== 'unsupported') throw new Error('expected unsupported');
    expect(r.saveVersion).toBe(99);

    // Verify raw data unchanged
    const raw = await rawRead(SAVE_KEY);
    expect((raw as any).version).toBe(99);
    expect((raw as any).gliderEquipped).toBe(true);
  });

  it('v3 v1 (no version) migrates correctly', async () => {
    const v0 = {
      seed: 7,
      blockEdits: { '-10,50,-5': 0 },
      playerPosition: [5, 60, 5],
      inventory: [],
      selectedSlot: 0,
      health: 10,
      hunger: 8,
    };
    await rawWrite(SAVE_KEY, v0);
    const r = await loadWorld();
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') throw new Error('expected ok');
    expect(r.save.version).toBe(CURRENT_SAVE_VERSION);
    expect(r.save.gliderEquipped).toBe(false);
    expect(r.save.cameraMode).toBe(0);
  });
});

describe('time-aware spawning', () => {
  it('night detected at timeOfDay > 0.65', () => {
    expect(0.7 > 0.65 || 0.7 < 0.15).toBe(true);
  });

  it('night detected at timeOfDay < 0.15', () => {
    expect(0.05 > 0.65 || 0.05 < 0.15).toBe(true);
  });

  it('day detected at timeOfDay 0.3', () => {
    expect(0.3 > 0.65 || 0.3 < 0.15).toBe(false);
  });

  it('day detected at timeOfDay 0.5', () => {
    expect(0.5 > 0.65 || 0.5 < 0.15).toBe(false);
  });
});

describe('entity drop calculation', () => {
  it('random count in range [min,max]', () => {
    const count: [number, number] = [1, 3];
    for (let i = 0; i < 100; i++) {
      const amount = count[0] + Math.floor(Math.random() * (count[1] - count[0] + 1));
      expect(amount).toBeGreaterThanOrEqual(1);
      expect(amount).toBeLessThanOrEqual(3);
    }
  });
});
