# Minecraft-style Voxel Survival Sandbox

A fully playable browser-based Minecraft-style voxel survival sandbox built autonomously by DeepSeek as an AI coding experiment. Features procedural terrain generation, block building, crafting, day/night cycles, creatures, combat, water, and save/load — all running in the browser with TypeScript, Three.js, and Vite.

> **Disclaimer:** This is an unofficial fan project created as an AI coding benchmark. It is not affiliated with, endorsed by, or associated with Mojang Studios, Microsoft, or the official Minecraft franchise. No proprietary Minecraft assets, textures, sounds, source code, or names are used. All textures are procedurally generated, all creatures are original blocky designs, and the codebase is entirely original.

## Quick Start

```bash
npm install
npm run dev
```

Open **http://localhost:5173** in your browser. Click **New World** to start.

## Implemented Features

### World
- Procedural terrain: plains, hills, mountains, beaches, and valleys
- Deterministic seeded generation using SimplexNoise
- 16×16×128 chunks streamed around the player
- Connected underground cave systems
- Ore distribution: coal, iron, gold, diamond
- Tree generation: oak-style with logs and leaf canopies
- Oceans and lakes with water rendering

### Player
- First-person camera with pointer lock
- WASD movement relative to camera facing direction
- Jumping, sprinting, gravity
- AABB collision against voxel terrain
- Step-safe movement and ground detection
- First-person blocky hand with held item and animation

### Building
- DDA voxel raycast targeting
- Block selection outline (centered, z-fighting safe)
- Left-click hold for progressive block breaking
- Tool-based mining speed (wooden/stone/iron pickaxes)
- Right-click block placement on targeted face
- Player-overlap placement rejection
- Occupied-cell placement rejection
- Chunk-boundary edit support

### Inventory & Crafting
- 36-slot inventory with 9-slot hotbar
- Stack merging, splitting, and count display
- Number key and mouse-wheel slot selection
- Crafting grid with recipes: planks, sticks, pickaxes
- Block pickups from mining
- Inventory screen (E key)

### Survival
- 20 health points with UI hearts bar
- 20 hunger points with UI food bar
- Fall damage (3+ block falls)
- Health regeneration when hunger is high
- Hunger depletion and starvation damage
- Death and safe respawn

### Creatures
- Passive creature: blocky animal, wanders, flees when approached
- Hostile creature: blocky monster, detects player (12 blocks), pursues, attacks
- Player can attack creatures (4-block reach, damage + knockback)
- Creatures drop items on death
- Entity physics and collision

### World Systems
- Day/night cycle (~10 minutes) with dynamic sky and lighting
- Water generation at sea level with sand beaches
- Fog matching sky color

### Saving
- IndexedDB save/load
- Title screen with New World and Continue buttons
- Persists seed, player position, inventory, health, hunger

### Debug API
- `window.__GAME_DEBUG__` for automated testing
- Readable player state, chunk data, scene access
- Teleport, block edit, entity spawn helpers

## Controls

| Action | Input |
|--------|-------|
| Look | Mouse (click game to lock) |
| Move | W A S D |
| Jump / Swim up | Space |
| Sprint | Shift |
| Mine / Attack | Left Mouse (hold) |
| Place block | Right Mouse |
| Inventory | E |
| Hotbar slot | 1–9 keys |
| Scroll hotbar | Mouse Wheel |
| Release cursor | Escape |

## Build & Test

```bash
npm run build        # TypeScript + Vite production build
npm test             # 42 unit tests (Vitest)
npm run test:e2e     # 10 Playwright end-to-end tests
```

### Test Results

| Suite | Tests | Status |
|-------|-------|--------|
| Unit (Vitest) | 42 | ✅ All passing |
| E2E (Playwright) | 10 | ✅ All passing |
| TypeScript | — | ✅ No errors |
| Vite build | — | ✅ Clean |

## Architecture

```
src/
  main.ts                Entry point
  game/
    Game.ts              Main loop and orchestration
  world/
    BlockRegistry.ts     Block types and properties
    Chunk.ts             16×16×128 chunk storage
    ChunkManager.ts      Chunk streaming and mesh management
    TerrainGenerator.ts  Noise-based terrain, trees, caves
    MeshBuilder.ts       Exposed-face mesh generation
    TextureAtlas.ts      Procedural pixel-art textures
    WorldStorage.ts      IndexedDB persistence
  player/
    PlayerController.ts  Input, camera, look
    PlayerCollision.ts   AABB voxel collision
    BlockInteraction.ts  Raycast, mining, placement, combat
  inventory/
    Inventory.ts         Slot-based storage
    ItemStack.ts         Stack merging/splitting
    Crafting.ts          Recipe matching
  entities/
    Entity.ts            Base entity with physics
    PassiveMob.ts        Wandering creature
    HostileMob.ts        Hostile creature with AI
  ui/
    Hotbar.ts            Bottom-center hotbar
    InventoryUI.ts       Full inventory screen
    HandRenderer.ts      First-person held item
  debug/
    DebugAPI.ts          Test automation helpers
```

## Known Limitations

- Block edits are not persisted across save/load (world regenerates from seed)
- Mesh building runs synchronously on the main thread (~20k vertices per chunk)
- No greedy meshing optimization
- Water is visual only (swimming physics not yet implemented)
- Crafting requires manual item placement from inventory into the grid
- Some keyboard-based Playwright tests may flake in headless mode due to pointer lock

## License

MIT
