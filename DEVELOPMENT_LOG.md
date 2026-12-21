# Development Log

## Milestone A — Playable Core (2026-06-18)

### Setup
- Initialized Vite + TypeScript project
- Installed Three.js, simplex-noise, Playwright, Vitest

### World
- 16×16×128 chunks with Uint8Array storage
- Simplex noise terrain with plains, hills, mountains
- Connected cave systems using 3D noise
- Ore distribution (coal, iron, gold, diamond)
- Bedrock layer at y=0
- Exposed-face mesh generation (~20k vertices per chunk)

### Rendering
- Fixed CanvasTexture → DataTexture for SwiftShader compatibility
- Procedural pixel-art texture atlas (256×256)
- Sky blue background with distance fog
- Ambient + directional lighting with MeshLambertMaterial

### Player
- First-person camera with pointer lock
- WASD movement, jumping, sprinting
- AABB collision against voxel terrain
- Gravity and ground detection
- Safe spawn above terrain

### Interaction
- DDA voxel traversal raycasting
- Block outline on target
- Left-click hold for progressive breaking
- Right-click placement with player overlap protection
- Neighboring chunk rebuilds for boundary edits

### UI
- Centered crosshair
- 9-slot hotbar at bottom center
- Number key and mouse wheel selection
- Inventory screen (E)
- Title screen with New World / Continue

## Milestone B — World Expansion (2026-06-18)

### Trees
- Oak-style tree generation with log trunks and layered leaf canopies
- Deterministic placement using position-based simplex noise
- Tree spacing checks to prevent overcrowding
- 113+ log blocks and 1077+ leaf blocks in initial spawn area

### Terrain
- Plains, hills, mountains biome distribution
- Connected cave networks via dual 3D noise thresholds
- Ore veins at appropriate depths (coal, iron, gold, diamond)
- Negative coordinate handling verified

## Milestone C — Inventory and Crafting (2026-06-18)

### Tools
- Tool-based mining speed multipliers
- Wooden (2x), Stone (4x), Iron (6x) pickaxes for stone/ores
- Tool-appropriate block targeting

### Inventory
- Item stack merging and splitting
- Pickups from broken blocks
- Inventory UI with crafting grid
- Hotbar rendering with texture atlas icons
- Serialization for save/load

### Crafting
- Log → Planks (4), Wood → Planks (4)
- Planks → Sticks (4)
- Planks + Sticks → Wooden Pickaxe
- Cobblestone + Sticks → Stone Pickaxe
- Iron Ingot + Sticks → Iron Pickaxe

## Milestone D — Survival and Creatures (2026-06-18)

### Survival
- 20 health points, 20 hunger points with UI bars
- Fall damage (3+ blocks, 2 damage per block beyond 3)
- Health regeneration at 4s intervals when hunger ≥ 18
- Hunger depletion every 30s, starvation damage at 0 hunger
- Death at 0 health, respawn with full stats

### Day/Night Cycle
- ~10 minute full cycle
- Dynamic sun position and light intensity
- Sky color transitions from blue to dark
- Ambient and directional light adjustment

### Creatures
- **Passive Mob**: Blocky creature with body, head, legs, ears
  - Wanders randomly, flees when player is within 5 blocks
  - Drops planks on death (1-3)
- **Hostile Mob**: Blocky creature with red eyes
  - Detects player within 12 blocks
  - Pursues and jumps to reach player
  - Attacks for 3 damage at 1.8 block range
  - Drops coal on death (1-3)
- Shared entity physics and collision system

### Testing
- 42 unit tests (chunk coords, block registry, inventory)
- 10 Playwright e2e tests all passing
- Debug API exposed for test automation

### Known Limitations
- No greedy meshing (face-by-face, ~20k verts/chunk)
- Mesh building on main thread (can cause frame drops)
- Crafting grid uses manual item placement

## Phase 11 — Swimming & Water Physics (2026-06-19)

### Design

Added real water interaction replacing the previous visual-only water.

### Swimming Architecture

**New module**: `src/player/WaterPhysics.ts` — pure, testable functions for water detection, state computation, and physics.

**Water detection**: Samples a 3×3 grid at three vertical levels (feet, body, head/camera) using the existing `ChunkManager.getBlock()`. At least 2 of 9 samples must be water per level. Works across chunk boundaries and negative coordinates.

**Water state**: `computeWaterState()` returns:
- `feetInWater` — at least one foot-level sample is water
- `bodyInWater` — torso level submerged
- `headUnderwater` — camera/eye level is submerged
- `submersion` — 0 (dry) to 1 (fully underwater)
- `isSwimming` — body submerged AND not grounded AND not standing on terrain

Surface hysteresis: once swimming, submersion must drop below 0.25 before clearing the swim state. Prevents rapid toggling at the surface.

### Physics Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `WATER_GRAVITY` | 4.0 m/s² | Reduced gravity underwater |
| `WATER_VERTICAL_DRAG` | 0.80/s | Vertical velocity retention |
| `WATER_HORIZONTAL_DRAG` | 0.70/s | Horizontal velocity retention |
| `SWIM_MAX_SPEED` | 3.0 m/s | Max horizontal swim speed |
| `SWIM_UP_VELOCITY` | 5.0 m/s | Upward swim force (Space held) |
| `SWIM_DOWN_VELOCITY` | 3.0 m/s | Downward swim force (Shift held) |
| `SWIM_MAX_VERTICAL_SPEED` | 4.0 m/s | Vertical speed cap |
| `WADE_SPEED_MULTIPLIER` | 0.75× | Speed when wading (feet only) |

### Movement Integration

In `PlayerCollision.update()`:
1. Compute water state before any physics
2. Apply reduced gravity (WATER_GRAVITY vs normal)
3. Apply wading speed penalty
4. Block land jump when body is in water
5. Apply water drag + swim acceleration + speed caps
6. Space = swim up when submerged; Shift = swim down when submerged
7. Collision against solid terrain remains unchanged — water is non-solid
8. Entering water from a fall smoothly decelerates (drag applied each frame)

### Input Changes

- `Space` while grounded + dry = land jump (unchanged)
- `Space` while submerged = swim up (new)
- `Shift` while grounded = sprint (unchanged)
- `Shift` while submerged = swim down / crouch (new)

### Underwater Overlay

A full-screen `#underwater-overlay` div (semi-transparent blue, `rgba(0,56,112,0.22)`) toggles via `classList.add('active')` when `headUnderwater` is true. Removed immediately on surfacing.

### Files Changed

- `src/player/WaterPhysics.ts` — **NEW** — water detection, state, physics constants, swim logic
- `src/player/PlayerCollision.ts` — Import water physics; compute state, apply gravity/drag/jump/swim each frame
- `src/player/PlayerController.ts` — Add `isSwimming`/`headUnderwater` to PlayerState; `isSwimUpPressed()`/`isCrouchPressed()` helpers
- `src/game/Game.ts` — `updateUnderwaterOverlay()` called each frame
- `index.html` — `#underwater-overlay` div with CSS

### Tests Added (`tests/water-physics.test.ts`)

29 tests covering:
- `isWaterAt()` — positive, negative, chunk boundaries, AIR, STONE, out-of-bounds
- `computeWaterState()` — dry, fully submerged, feet-only, head-only, grounded+submerged
- `getEffectiveGravity()` — normal vs water gravity
- `canLandJump()` — grounded+dry, grounded+wet, airborne
- `getWaterSpeedMultiplier()` — dry, wading, swimming
- `applyWaterPhysics()` — no-op when dry, horizontal drag, speed cap, swim up, swim down (only when isSwimming), crouch swim-down, surfacing restores normal physics, vertical cap, stable across dt values
- Hysteresis — surface transition doesn't rapidly toggle

### Test Results

| Suite | Tests | Status |
|-------|-------|--------|
| Unit (Vitest) | **116** (87 prior + 29 new) | ✅ All passing |
| E2E (Playwright) | 10 | ✅ All passing |
| TypeScript | — | ✅ No errors |
| Vite build | — | ✅ Clean |

### Known Limitations
- Water detection samples a 3×3 grid per level — works well for blocks but may miss thin water slices
- No oxygen/drowning mechanic (water is not hazardous)
- No swimming animation for the first-person hand
- Shift is overloaded: sprint on land, swim down in water. Sprint is disabled while swimming
- Underwater overlay is a simple CSS tint, not a shader effect
- No water surface VFX (bubbles, splashes, ripples)

## Phase 10 — Block Edit Persistence (2026-06-19)

### Design

Player block edits (placements and removals) are persisted in IndexedDB using a flat `blockEdits` Map stored by world coordinate key (`"x,y,z"` → blockId). Only player-made changes are stored — the procedural terrain regenerates from seed.

**Data flow:**
1. `BlockInteraction.placeBlock()` / `.update()` (break) → `ChunkManager.setBlock()` modifies in-memory chunk
2. New `onBlockEdit` callback → `Game.recordBlockEdit()` stores the final block state in `this.blockEdits` Map
3. Debounced save (~2s after last edit) persists via `serializeBlockEdits` → `saveWorld()`. 30s periodic timer as fallback.
4. On chunk generation (`ChunkManager.getOrCreateChunk`), saved edits within the chunk's world bounds are reapplied via `applyEditsToChunk()`

**Save triggers (3 layers):**
- **2s debounce**: `scheduleDebouncedSave()` after each edit creates/resets a 2s timer
- **30s fallback**: Periodic `setInterval` catches any dirty state not yet saved
- **visibilitychange**: Flushes dirty state when the page is hidden (tab switch, minimize)
- No `beforeunload` — async IndexedDB writes are not guaranteed to complete. The 2s debounce means most edits are saved well before page close.

**Immediate save on New World**: `startNewGame()` calls `deleteWorld()` + `saveGameImmediate()` so the old world with its edits is atomically replaced before the 2s/30s timers fire.

**World identity isolation**: The `WorldSave` document contains both `seed` and `blockEdits`. They travel together in the single `'world'` IndexedDB key. Starting a new world deletes and replaces the entire save document. Loading restores the seed and its associated edits as a unit. Edits cannot leak between different seeds because the save is wholly replaced.

**Reset/delete**: `deleteWorld()` removes the saved `'world'` key from IndexedDB. `loadWorld()` returns null after deletion. `startNewGame()` calls `deleteWorld()` immediately before writing the new save.

### Save Schema Version

Schema version **2**. Migration policy documented in `WorldStorage.ts`:

| Raw version | Behavior |
|-------------|----------|
| `>2` (positive integer) | **Rejected** — returns `UnsupportedVersion` marker, `loadWorld()` returns null, stored data is NEVER mutated |
| `<=2, >=0`, missing, NaN, string, negative | **Legacy** — normalized to v2 schema with safe defaults |
| null/undefined raw blob, missing seed | Returns null |

`migrateSave()` is wired into `loadWorld()` — every save passes through validation before consumers see it.

### Files Changed

- `src/world/WorldStorage.ts` — Added `CURRENT_SAVE_VERSION = 2`, `coordToKey()`, `keyToCoord()`, `migrateSave()` with future-version rejection, `UnsupportedVersion` type, `rawWrite()` for test support. `loadWorld()` now runs `migrateSave()` inline.
- `src/world/ChunkManager.ts` — Added `blockEdits` field, `applyEditsToChunk()` called after terrain generation
- `src/game/Game.ts` — Added `recordBlockEdit()`, `scheduleDebouncedSave()`, `saveGameImmediate()`, wired `onBlockEdit` callback, `startNewGame()` atomically deletes+replaces save, `visibilitychange` handler, retry-on-failure in `saveGame()`
- `src/player/BlockInteraction.ts` — Added `onBlockEdit` callback, calls it after every `setBlock()` (break + place)
- `package.json` — Added `fake-indexeddb` dev dependency for integration tests

### Tests Added (`tests/world-storage.test.ts`)

**45 tests total** (33 unit + 12 IndexedDB integration):

**Unit tests** (33):
- `coordToKey`/`keyToCoord` round-trip (positive, negative, chunk boundaries, malformed)
- `serializeBlockEdits`/`deserializeBlockEdits` round-trip
- `migrateSave`: v1→v2, v2 passthrough, missing version, malformed fields, NaN version, string version, negative version, **future version rejection (fail closed)**, full field preservation
- Scenarios: place, break, overwrite, multi-coordinate, seed isolation, chunk reapply, malformed keys, reset/delete, schema identity, deterministic serialization

**IndexedDB integration tests** (12, via `fake-indexeddb`):
- `loadWorld()` returns null when no save exists
- `saveWorld()` → `loadWorld()` round-trip (full v2 save)
- Raw v1 written to IndexedDB → `loadWorld()` migrates to v2
- v1 with existing blockEdits preserved through migration
- **Future version (99) rejected, data NOT mutated in store**
- Malformed data (no seed) → null
- Corrupted data (string instead of object) → null
- `deleteWorld()` removes save → `loadWorld()` returns null
- New world overwrite: save A → save B → verify A's edits gone, B's data intact
- Rapid save cycles maintain consistency

### Test Results

| Suite | Tests | Status |
|-------|-------|--------|
| Unit (Vitest) | **87** (42 original + 45 new) | ✅ All passing |
| E2E (Playwright) | 10 | ✅ All passing |
| TypeScript | — | ✅ No errors |
| Vite build | — | ✅ Clean |

### Known Limitations
- Edits stored in flat map (not per-chunk); acceptable for moderate edit counts
- No compression or cleanup of redundant edits (e.g., re-placing original block type)
- `beforeunload` NOT used (unreliable for async IndexedDB); 2s debounce covers most close/refresh scenarios
- Single save slot — one world at a time
- Debounce timer is in-memory only; if the browser process is killed, edits from the last ~2s may be lost

## Bug Fixes & Polish (2026-06-18)

### Phase 1: W/S Movement Direction (FIXED)
- **Bug**: W moved backward, S moved forward — input signs were inverted
- **Root cause**: `getInputDirection()` had W set `dir.z -= 1` and S set `dir.z += 1`
- **Fix**: Swapped signs: W now sets `dir.z += 1` (positive along input axis, converted by forward vector to -Z at yaw=0)
- **Verified**: Playwright test confirmed W decreases Z (forward), S increases Z (backward)

### Phase 2: Block Outline Alignment (FIXED)
- **Bug**: Selection outline appeared half a block offset from the targeted block
- **Root cause**: Outline position was set to voxel corner (min coords) instead of center
- **Fix**: Outline now positioned at `(x+0.5, y+0.5, z+0.5)` — block center
- **Additional**: Outline geometry resized to 1.002 for z-fighting prevention, depthWrite disabled

### Phase 4: Block Placement Reliability (FIXED)
- **Bug**: Placement used hardcoded PLANK block, ignored hotbar selection
- **Fix**: Placement now uses selected hotbar item, checks isItem flag, checks occupied cells
- **Additional**: Right-click now handled on mousedown for faster response
- **Additional**: Context menu prevention with capture phase

### Phase 5: Creature Combat (FIXED)
- **Bug**: Hostile creatures never attacked the player
- **Root cause 1**: `HostileMob.update()` had `return` after setting attack cooldown, skipping physics
- **Root cause 2**: Attack cooldown was set in update() but `canAttack()` checked cooldown ≤ 0 immediately after
- **Fix**: Removed early return, moved attack cooldown reset to Game.ts external check
- **Bug**: Player couldn't attack creatures
- **Fix**: Added entity targeting via ray-sphere intersection, left-click attacks entities within 4-block range
- **Added**: Player attack deals 4 damage with knockback, 0.4s cooldown

### Phase 6: Water and Oceans (ADDED)
- **Added**: Water generation below sea level (y=44)
- **Added**: Sand shorelines near water
- **Added**: Blue procedural water texture with wave patterns
- **Added**: Water block definition (transparent, non-solid)

### Phase 8: First-Person Hand (ADDED)
- **Added**: Blocky hand/arm model attached to camera
- **Added**: Walk bob animation
- **Added**: Mining swing animation
- **Added**: Held item display updates with hotbar selection
- **Added**: Idle sway animation


## Phase 12 — Glider Impact & Full Test Coverage (2026-06-19)

### Design

Remaining gameplay repairs across five parts.

**Part A — Glider Terrain Impact:**
- `PlayerCollision.updateGliding()` uses substep collision with `GLIDER_SUBSTEP_DISTANCE=0.4`, `MAX_GLIDER_SUBSTEPS=20` for anti-tunneling
- `onGliderCollision()` classifies: safe landing (vSpeed ≤ 3, hSpeed ≤ 8), ceiling (no damage), damage formula `min(floor(speed-8)/2 + 1, 10)` capped at 10
- Single collision per frame via `hitSomething` guard
- Impact flash overlay in `Game.updateImpactFlash()`

**Part B — Comprehensive Tests:**
- `tests/glider-impact.test.ts` (33 tests): terrain impact, damage scaling, stall, activation, anti-tunneling
- `tests/combat-drops.test.ts` (27 tests): combat AI, skeleton projectiles, entity drops, spawn, villager trading, daylight

**Part C — E2E (10 tests):** F5 cycling, trade UI, debug state, save/load, spawnEntity, addItem, setBlock, glider

**Part D — Validation:** TypeScript 0 errors, 223/223 unit tests, build clean, 20/20 E2E

**Part E — 3 commits + roadmap update**

### Entity Fix
- Entity constructor null-check fallback for `createMesh()` prevents abstract class crashes in E2E

### DebugAPI Extensions
- Added `spawnEntity`, `saveGame`, `loadGame`, `addItemToInventory`, `setBlock`
- `spawnEntity` supports zombie and skeleton with try/catch

### Test Results

| Suite | Tests | Status |
|-------|-------|--------|
| Unit (Vitest) | **258** (12 files) | ✅ All passing |
| E2E (Playwright) | **31** (3 files) | ✅ All passing |
| TypeScript | — | ✅ No errors |
| Vite build | — | ✅ Clean |

## Phase 13 — Gameplay Stabilization Pass (2026-06-19)

### Repairs (7 player-reported issues)

**Repair 1 – Camera toggle (F5→V):**
- `KeyV` + debounce replaces `F5`, browser can no longer intercept as page-refresh.
- `cameraLastToggle` / `CAMERA_DEBOUNCE` renamed from F5 conventions.

**Repair 2 – Fluid mining protection:**
- `BlockProps` extended with `fluid`, `mineableWithNormalTool`, `placeable`.
- WATER/LAVA: fluid=true, mineableWithNormalTool=false, placeable=false.
- `isMineable()` guard in `BlockInteraction.raycast()` — DDA traverses through fluids.
- `isPlaceable()` guard in `BlockInteraction.placeBlock()` — rejects fluids and items.
- `isMineable()` guard in break path resets state for non-mineable blocks.

**Repair 3 – Swim up from pool floor:**
- `getEffectiveGravity` uses `bodyInWater` (not `isSwimming`), so grounded water players get reduced gravity.
- Space handler extended: `canLandJump` for normal jump; `bodyInWater && grounded` triggers `SWIM_UP_VELOCITY` impulse.
- Player disengages from ground and enters water column.

**Repair 4 – Lava discoverability:**
- Deep lava: replaces only `BlockType.AIR` (cave space), not `STONE` — preserves ores.
- `generateSurfaceLavaPools(chunk)`: 1–2 block deep pools outside 25-block spawn safe-zone.
- Deterministic per-seed using existing `oreNoise`/`caveNoise` functions, ~2% of eligible tiles.

**Repair 5 – Magenta blocks (missing definitions):**
- CRAFTING_TABLE, FURNACE, GLASS, TORCH: `defineBlock()` entries added with correct props.
- Matching textures: `crafting_table_top`, `crafting_table_side`, `furnace_side`, `furnace_top`, `torch`.
- Registry validation proves every enum value has non-empty props and textures.

**Repair 6 – Pointer-lock recovery:**
- `tryRestorePointerLock()`: unified method checking inventory, trade UI, title screen.
- Escape callback closes inventory first, then restores lock.
- `setInventoryToggleCallback` handles all pointer-lock states.
- Click-to-resume handler binds to document.

**Repair 7 – Damage-source tracking:**
- `lastDamageTaken`/`lastDamageSource` public fields on `PlayerCollision`.
- Wired: fall damage, hazard (lava/burning), entity melee, arrow hits.
- Exposed via `DebugAPI`. Respawn clears `fallStartY`, `burnState`, `lastAttackTime`.

### Tests
- `tests/block-registry-validation.test.ts` — 27 tests for isPlaceable/isMineable/texture coverage
- `tests/damage-source.test.ts` — 20 tests for fall/hazard/impact/hunger/respawn
- E2E: `e2e/gameplay-stabilization.spec.ts` — 16 regression tests covering all 7 repairs
