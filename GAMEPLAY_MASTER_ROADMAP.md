# Gameplay Master Roadmap

## Phase 1 — Inventory / Pointer-Lock State Machine (DONE)
- **Goal:** Decouple UI state from `document.pointerLockElement` so the inventory (E key) and pointer-lock (escape) work independently.
- **Solution:** `GameState` enum (Title=0, PlayingLocked=1, UiOpen=2, AwaitingResume=3), `inputDisabled` flag on PlayerController, click-to-resume overlay.
- **Files:** `src/game/GameState.ts`, `src/game/Game.ts`, `src/player/PlayerController.ts`, `tests/game-state.test.ts`

## Phase 2 — Fall Damage Calibration (DONE)
- **Goal:** Smooth, fair fall damage with water/lava landing protection.
- **Solution:** `SAFE_FALL_DISTANCE=3.5`, `FALL_DAMAGE_PER_BLOCK=1.0`, `MAX_FALL_DAMAGE=20`. Fluid contact cancels fall tracking. Collision-glitch detection.
- **Files:** `src/player/PlayerCollision.ts`, `tests/damage-source.test.ts`

## Phase 3 — Water-Edge Exit Assistance (DONE)
- **Goal:** Let the player climb onto a shore from the water without getting stuck.
- **Solution:** When body-in-water + grounded + Space held + moving toward shore with valid 1-block climb spot, apply upward impulse + forward assist. Cooldown prevents re-trigger.
- **Files:** `src/player/PlayerCollision.ts`, `src/player/WaterPhysics.ts`, `tests/water-physics.test.ts`

## Phase 4 — Third-Person Interaction (DONE)
- **Goal:** Let the player interact with blocks (mine, place, attack entities) in third-person mode.
- **Solution:** Changed `BlockInteraction.raycast()` and `findTargetEntity()` to use `player.getEyePosition()` instead of `camera.position.clone()`. In third-person the camera is behind, but the player's eye position is the correct ray origin. `HandRenderer` already hides the hand model in third-person.
- **Files:** `src/player/BlockInteraction.ts`

## Phase 5 — Movement Controls (DONE)
- **Goal:** R = sprint, Shift = crouch, bunny-hop, air-strafe.
- **Solution:** `isSprintPressed()` now checks `KeyR` instead of `ShiftLeft/Right`. Crouch (Shift) applies `CROUCH_SPEED_MULTIPLIER=0.4` when grounded. Air strafe accelerates toward wish direction capped at ground speed. Bunny hop preserves horizontal momentum through jumps.
- **Files:** `src/player/PlayerController.ts`, `src/player/PlayerCollision.ts`

## Phase 6 — Purple Terrain Texture Fix (DONE)
- Already resolved in Repair 5. All terrain block types (GRASS, DIRT, STONE, WOOD, LEAVES, SAND, ores, fluids) have registered texture entries. `getBlockProps` defaults to the block's lowercase name as the texture name, and all corresponding textures exist in `TextureAtlas.generateTextures()`. WOOD uses correct texture 'wood'. No further changes needed.
- **Files:** `src/world/TextureAtlas.ts`, `src/world/BlockRegistry.ts` (already correct)

## Phase 7 — Time Controls / Sun / Moon / Clouds (DONE)
- **Goal:** Day/night cycle with visual sun/moon sprites, cloud layer, T key for time query.
- **Solution:** Sun and moon sprites orbit on opposite sides (sprite based on canvas-generated textures with radial gradients). Cloud layer: 8 sprites at y=80 with gentle drift animation. T key shows action bar message with time of day (e.g. "Day — 10:00 AM"). Light/sky color updates per existing `updateDayNight`.
- **Files:** `src/game/Game.ts`

## Phase 8 — Passive Mob Visibility (DONE)
- Already implemented. Spawn rules exist for pig, cow, chicken (via `Animals.ts`). `SpawnManager` handles timer-based spawning with land/water/any modes. Passive mobs have wander AI and flee behavior. No further changes needed.
- **Files:** `src/entities/SpawnManager.ts`, `src/entities/Animals.ts`, `src/entities/PassiveMob.ts`, `src/game/Game.ts` (rules)

## Phase 9 — Elytra / Flight (DONE)
- Already implemented. `GlidePhysics.ts` provides `canActivateGlide`, `shouldStopGlide`, `applyGlidePhysics`, `applyRocketBoost`. Game.ts has toggle (F key), activation (Space while falling), rocket boost (R key), impact damage (PlayerCollision glider impact), save/load of `gliderEquipped` state. No further changes needed.
- **Files:** `src/player/GlidePhysics.ts`, `src/player/PlayerCollision.ts` (impact), `src/game/Game.ts` (toggle/controls)

## Phase 10 — Fluid Flow — SAFETY REWRITE (DONE)
- **Goal:** Safe, bounded water and lava flow without runaway chain reactions.
- **Solution:** Complete rewrite of `FluidFlow` with:
  - `ENABLE_FLUID_FLOW = false` (master switch, disabled by default)
  - **Static fluids**: terrain-generated WATER/LAVA blocks never spread
  - **Source model**: only player-placed source blocks (level 0) propagate
  - **Flowing fluid NEVER creates new sources** — chain reaction eliminated
  - Deduplicated coordinate-keyed queue with hard cap (10,000 entries)
  - Per-frame budget (64 cells processed per tick)
  - Distance culling: chunks >6 from player are paused
  - Bounded spread: max 4 horizontal range, max 4 flow levels
  - Emergency `cleanupRunawayFluids()` recovery path
  - `onChunkGenerated` callback marks all terrain fluids as static
  - Chunk rebuild batching: at most one mesh rebuild per chunk per tick
  - All existing 312 tests pass, clean TypeScript, clean build
- **Files:** `src/world/FluidFlow.ts` (rewrite), `src/game/Game.ts`, `src/world/ChunkManager.ts`, `tests/fluid-flow.test.ts`

## Phase 11 — Three-Player LAN Multiplayer (DONE)
- **Goal:** Host/join via LAN, three simultaneous players, shared world.
- **Solution:** Standalone WebSocket server (`server/server.mjs`) relays position/block-change/seed data among up to 3 clients. `MultiplayerManager` client (`src/multiplayer/`) connects via WebSocket, handles server join/ack/state-relay/leave protocol. `RemotePlayer` renders a simple humanoid mesh with nametag for each remote player, interpolating received positions. Block edits are relayed to all peers. Game.ts integration: multiplayer state sync sent at 20 Hz from the game loop, `onBlockEdit` callbacks relay changes, `onRemoteBlockEdit` callback applies received edits. Title-screen UI: Name input, server address input, Host/Join/Disconnect buttons. TypeScript defines shared protocol messages. All 281 unit tests pass, clean build.
- **Files:** `server/server.mjs` (new), `src/multiplayer/types.ts` (new), `src/multiplayer/MultiplayerManager.ts` (new), `src/multiplayer/RemotePlayer.ts` (new), `src/game/Game.ts`, `index.html`, `package.json`
