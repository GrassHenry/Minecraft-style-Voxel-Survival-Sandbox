# Test Report

**Date:** 2026-06-19

## Summary

| Suite | Tests | Passed | Failed | Exit Code |
|-------|-------|--------|--------|-----------|
| Unit (Vitest) | 223 | 223 | 0 | 0 |
| E2E (Playwright) | 20 | 20 | 0 | 0 |
| TypeScript | — | — | — | 0 |
| Vite Build | — | — | — | 0 |

## Unit Tests

**Command:** `vitest run` — Exit code: 0

### Test Files

- `tests/chunk.test.ts` — 12 tests
  - World-to-chunk coordinate conversion (positive, negative, edge cases)
  - Chunk block operations (get/set, height map, dirty flag)
  - Out-of-bounds access returns AIR

- `tests/block-registry.test.ts` — 9 tests
  - Block properties (solid/transparent, names, hardness)
  - Ore drops (stone→cobblestone, coal_ore→coal, etc.)
  - Item-only blocks are not solid
  - Tool requirements

- `tests/inventory.test.ts` — 21 tests
  - ItemStack: creation, merge, split, overflow, serialization
  - Inventory: add/remove/swap, multi-slot distribution, serialization

- `tests/water-physics.test.ts` — 29 tests
  - Water detection (positive, negative, chunk boundaries, AIR, STONE, out-of-bounds)
  - Water state computation (dry, submerged, feet-only, head-only, grounded+submerged)
  - Gravity, swim up/down, drag, speed caps, hysteresis

- `tests/world-storage.test.ts` — 45 tests
  - coordToKey/keyToCoord round-trip, serialize/deserialize block edits
  - migrateSave: v1→v2, v2 passthrough, future version rejection
  - IndexedDB integration: save/load round-trip, migration, corruption, delete

- `tests/glider-impact.test.ts` — 33 tests
  - Terrain impact (wall, ceiling, safe landing, water cancel, anti-tunneling)
  - Damage formula scaling
  - Stall mechanics (descent rate, speed floors, climb stall)
  - Activation rules (grounded, no glider, water, already gliding)

- `tests/combat-drops.test.ts` — 27 tests
  - Hostile combat (AIController cooldown, pursuit, dead entity)
  - Skeleton projectiles (arrow registration, lifetime, hit detection)
  - Entity drops (zombie, skeleton, spider, animals, range validation)
  - Spawn rules (SpawnManager, setup, night detection)
  - Villager trading (success, fail, full inventory, cooldown)
  - Daylight burning (exposure, block shield, water extinguish)

## E2E Tests

**Command:** `npx playwright test` — Exit code: 0

**Environment:** Chromium headless, SwiftShader WebGL, 1280×720 viewport
**Runtime:** ~4.7 minutes

### Test Cases

| # | Test | Status |
|---|------|--------|
| 1 | Page loads without errors | ✓ |
| 2 | Canvas renders with visible content | ✓ |
| 3 | Hotbar slot selection works | ✓ |
| 4 | Player spawns above terrain and becomes grounded | ✓ |
| 5 | Debug API is exposed | ✓ |
| 6 | Debug API getBlock returns correct values | ✓ |
| 7 | Block breaking via debug API removes block | ✓ |
| 8 | Block placement via debug API adds block | ✓ |
| 9 | Negative coordinates work | ✓ |
| 10 | Player teleport works | ✓ |
| 11 | F5 cycles camera through 3 modes | ✓ |
| 12 | Villager trade UI element exists | ✓ |
| 13 | Debug API exposes player state | ✓ |
| 14 | Save and load game via debug API | ✓ |
| 15 | Spawn hostile entity function exists | ✓ |
| 16 | Spawn skeleton function exists | ✓ |
| 17 | Add items to inventory | ✓ |
| 18 | setBlock via debug API creates wall | ✓ |
| 19 | Player glider toggle works | ✓ |
| 20 | Teleport preserves game stability | ✓ |
