# Gameplay Repair Roadmap

## Audit Commit: 6627cf6 (main, pushed to origin/main)

## Confirmed Failures

1. Zombies/Spiders/Skeletons cannot damage player (instanceof HostileMob gate)
2. Skeleton arrows not in scene, not hit-checked, use `as any` hack
3. Entity drops hardcoded to PassiveMob→PLANKS, HostileMob→COAL
4. Dual spawn systems active (SpawnManager + legacy spawnEntityNearPlayer)
5. Squid cannot spawn (spawn finder rejects water)
6. Villager trading unreachable (no UI, no input binding)
7. Ground-launched fireworks absent
8. Firework visuals/trail/explosion/cleanup absent
9. Camera collision absent
10. Night spawning not time-gated
11. Daylight burning absent
12. Camera mode and glider-equipped state not persisted
13. Save schema still at v2
14. Glide stall is minimum speed clamp only
15. High-speed terrain impact absent
16. Many systems have no automated tests

## Repair Phases

- Phase 1: ✅ DONE (commit 96d5343) — entity combat unified, drops fixed, dual spawn removed, projectiles managed
- Phase 2: ✅ DONE — zombie/spider/skeleton attacks via unified combat, skeleton arrow manager
- Phase 3: ✅ DONE (commit 15ec932) — spawnMode land/water, aquatic spawn path, food items, drops
- Phase 4: ✅ DONE (commit 06e3b02) — night spawning gate, daylight burning
- Phase 5: ✅ DONE (commit bd1b982) — villager trade UI, right-click interaction
- Phase 6: ✅ DONE (commit d482b3d) — rocket boost particles, ground launch, explosion
- Phase 7: ✅ DONE (commit 280852d) — camera collision, ChunkManager reference
- Phase 8: ✅ DONE (commit 48362ae) — save v3, gliderEquipped/cameraMode persisted, stall model, timeOfDay saved
- Phase 9: ✅ DONE (commit dbebaeb) — 9 regression tests for save v3, spawning, drops
- Phase 10: ✅ DONE (commit b1fdc59) — build, all 163 unit tests and 10 e2e tests passing, TypeScript clean
- Phase 11: ✅ DONE — glider horizontal high-speed impact with substep collision, damage formula, impact flash, entity mesh fix, DebugAPI extensions, 223 unit tests, 20 e2e tests passing
- Phase 12: ✅ DONE (commits fff604b, 3c542a1, a804b93, 90fbee3, 3c5570f)
  - Repair 1: Camera toggle moved from F5 to V (KeyV)
  - Repair 2: WATER/LAVA marked fluid=true, mineableWithNormalTool=false, isMineable/isPlaceable guards in raycast and break
  - Repair 3: Pool-floor swim-up via bodyInWater+grounded check, SWIM_UP_VELOCITY impulse, canUseSwimControls for grounded swimmers
  - Repair 4: Deep lava only replaces cave air (not stone), surface lava pools (|x|,|z| > 25) added
  - Repair 5: CRAFTING_TABLE, FURNACE, GLASS, TORCH added to BlockRegistry + TextureAtlas; registry validation tests
  - Repair 6: tryRestorePointerLock, click-to-resume handler, inventory close→pointer-lock recovery
  - Repair 7: lastDamageTaken/lastDamageSource tracking on PlayerCollision + DebugAPI
  - 258 unit tests (12 files), 31 E2E tests (3 files), build clean
