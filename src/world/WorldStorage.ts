export const CURRENT_SAVE_VERSION = 3;

export interface WorldSave {
  seed: number;
  blockEdits: Record<string, number>; // "x,y,z" -> blockId
  playerPosition: [number, number, number];
  playerYaw: number;
  playerPitch: number;
  inventory: { id: number; count: number }[];
  selectedSlot: number;
  health: number;
  hunger: number;
  timeOfDay: number;
  version: number;
  /** v3: durable equipment state */
  gliderEquipped?: boolean;
  cameraMode?: number;
}

/**
 * Discriminated result from {@link loadWorld}.
 *
 * - `ok`          → a valid, migrated WorldSave is available
 * - `empty`       → no save exists in the store (key absent)
 * - `unsupported` → the save exists but was written by a newer game version;
 *                    the raw data has NOT been touched, downgraded, or deleted
 * - `corrupt`     → data exists but is unreadable (malformed JSON, missing seed, etc.)
 */
export type LoadWorldResult =
  | { status: 'ok'; save: WorldSave }
  | { status: 'empty' }
  | { status: 'unsupported'; saveVersion: number; currentVersion: number }
  | { status: 'corrupt'; reason: string };

const DB_NAME = 'voxel-survival';
const DB_VERSION = 1;
const STORE_NAME = 'saves';
export const SAVE_KEY = 'world';

/**
 * Deterministic coordinate-to-key serialization.
 * Uses "x,y,z" format. Negative coordinates are handled correctly
 * because JS string interpolation of negative numbers works as expected.
 * Example: coordToKey(-5, 48, -3) → "-5,48,-3"
 */
export function coordToKey(wx: number, wy: number, wz: number): string {
  return `${wx},${wy},${wz}`;
}

/**
 * Parse a coordinate key back to world coordinates.
 * Returns null for malformed keys rather than crashing.
 */
export function keyToCoord(key: string): [number, number, number] | null {
  const parts = key.split(',');
  if (parts.length !== 3) return null;
  const wx = parseInt(parts[0], 10);
  const wy = parseInt(parts[1], 10);
  const wz = parseInt(parts[2], 10);
  if (isNaN(wx) || isNaN(wy) || isNaN(wz)) return null;
  return [wx, wy, wz];
}

/**
 * Version migration policy:
 *
 * - version > CURRENT_SAVE_VERSION  → rejected (unsupported future format),
 *     returns `null` so loadWorld produces an `unsupported` result.
 *     The stored data is NOT mutated, overwritten, or reinterpreted.
 *
 * - version <= CURRENT_SAVE_VERSION, version >= 0, or missing version →
 *     treated as legacy. Normalized to the current schema. Missing or
 *     non-numeric version fields are treated as v0 (pre-versioning).
 *
 * - version < 0, NaN, or non-numeric → treated as v0 (corrupt/missing
 *     metadata) and normalized to the current schema.
 *
 * - null/undefined raw, missing seed → returns null (no usable data).
 */
export function migrateSave(raw: Partial<WorldSave> | null | undefined): WorldSave | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.seed !== 'number') return null;

  // --- Version check: reject unsupported future versions ---
  const rawVersion = raw.version;
  if (typeof rawVersion === 'number' && rawVersion > CURRENT_SAVE_VERSION) {
    return null; // loadWorld uses this null + raw.version to build 'unsupported'
  }
  // --- End version check ---

  const save: WorldSave = {
    seed: raw.seed,
    blockEdits: (typeof raw.blockEdits === 'object' && raw.blockEdits !== null && !Array.isArray(raw.blockEdits))
      ? raw.blockEdits as Record<string, number>
      : {},
    playerPosition: Array.isArray(raw.playerPosition) && raw.playerPosition.length === 3
      ? [raw.playerPosition[0] ?? 0, raw.playerPosition[1] ?? 64, raw.playerPosition[2] ?? 0]
      : [0, 64, 0],
    playerYaw: typeof raw.playerYaw === 'number' ? raw.playerYaw : 0,
    playerPitch: typeof raw.playerPitch === 'number' ? raw.playerPitch : 0,
    inventory: Array.isArray(raw.inventory) ? raw.inventory : [],
    selectedSlot: typeof raw.selectedSlot === 'number' ? raw.selectedSlot : 0,
    health: typeof raw.health === 'number' ? raw.health : 20,
    hunger: typeof raw.hunger === 'number' ? raw.hunger : 20,
    timeOfDay: typeof raw.timeOfDay === 'number' ? raw.timeOfDay : 0,
    version: CURRENT_SAVE_VERSION,
    gliderEquipped: (raw as any).gliderEquipped === true ? true : false,
    cameraMode: typeof (raw as any).cameraMode === 'number' ? (raw as any).cameraMode : 0,
  };

  return save;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function saveWorld(data: WorldSave): Promise<void> {
  return openDB().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(data, SAVE_KEY);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  });
}

/**
 * Load the world save from IndexedDB.
 *
 * Returns a discriminated {@link LoadWorldResult}:
 * - `ok` — valid save, fully migrated to the current schema
 * - `empty` — no save key present in the store
 * - `unsupported` — save exists but version > CURRENT_SAVE_VERSION; store NOT mutated
 * - `corrupt` — data present but unreadable (see reason)
 *
 * The caller MUST NOT call deleteWorld(), saveWorld(), or startNewGame()
 * on an `unsupported` result — doing so would destroy the future-version save.
 */
export function loadWorld(): Promise<LoadWorldResult> {
  return openDB().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(SAVE_KEY);
      req.onsuccess = () => {
        db.close();
        const raw = req.result;

        // No record at all
        if (raw === undefined || raw === null) {
          resolve({ status: 'empty' });
          return;
        }

        // Not a plain object
        if (typeof raw !== 'object' || Array.isArray(raw)) {
          resolve({ status: 'corrupt', reason: 'saved data is not a plain object' });
          return;
        }

        // Check for unsupported future version BEFORE any migration
        if (typeof raw.version === 'number' && raw.version > CURRENT_SAVE_VERSION) {
          console.warn(
            `Save version ${raw.version} is newer than ` +
            `current version ${CURRENT_SAVE_VERSION}. ` +
            `Save not loaded — the stored data has NOT been modified.`
          );
          resolve({
            status: 'unsupported',
            saveVersion: raw.version,
            currentVersion: CURRENT_SAVE_VERSION,
          });
          return;
        }

        // Try migration
        const save = migrateSave(raw);
        if (!save) {
          resolve({ status: 'corrupt', reason: 'missing or invalid seed' });
          return;
        }

        resolve({ status: 'ok', save });
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  });
}

export function deleteWorld(): Promise<void> {
  return openDB().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(SAVE_KEY);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  });
}

export function hasSave(): Promise<boolean> {
  return loadWorld().then(r => r.status === 'ok');
}

/**
 * Direct write to a named key without going through the WorldSave schema.
 * Used internally by loadWorld integration tests.
 */
export function rawWrite(key: string, data: unknown): Promise<void> {
  return openDB().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(data, key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  });
}

/**
 * Read raw data by key directly, without any migration/validation.
 * Used by tests to verify store contents are preserved.
 */
export function rawRead(key: string): Promise<unknown> {
  return openDB().then(db => {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => { db.close(); resolve(req.result ?? null); };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  });
}

export function serializeBlockEdits(edits: Map<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, val] of edits) {
    out[key] = val;
  }
  return out;
}

export function deserializeBlockEdits(data: Record<string, number>): Map<string, number> {
  const map = new Map<string, number>();
  for (const key of Object.keys(data)) {
    map.set(key, data[key]);
  }
  return map;
}
