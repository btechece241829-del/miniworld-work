# Miniworld production-readiness report

## Result

The current build is production-ready for the tested two-visitor LAN scenario. Two visitors can share the same ground, see each other, move independently, use shared world controls, and reconnect without taking down the server.

## Verification

- Separate visitor IDs and profiles are created for separate browser documents.
- Movement and animation state are broadcast at a bounded rate.
- Shared DJ state, DJ effects, sky mode, Lucky, vehicle state, social state, and Ferris wheel occupancy are server-authoritative.
- Reconnecting a visitor replaces its stale socket cleanly.
- Per-socket message rate limiting protects the server from runaway clients.
- Production stress test sustained 100 movement updates, synchronized DJ and sky events, reconnected a visitor, and confirmed the server stayed alive.

## Test suite

All 13 checks passed: Ferris wheel, DJ audio zone, multiplayer, music upload/persistence, nightclub layout, park paths, sculpture sightline, shared Lucky, shared sky, shared DJ, two-person Ferris wheel seats, and production stress/reconnect.

TypeScript normal and strict unused-code checks passed. The production Vite build passed. The server health endpoint returned `200`.

## Low-end optimization

Auto graphics detection selects a lightweight profile for entry-level integrated GPUs and low-memory systems. It reduces render resolution, disables expensive shadow/post-processing passes, lowers environment-map and photo resolution, shortens distant detail ranges, and reduces wildlife animation cost. Adaptive quality lowers DPR or tier after sustained slow frames and recovers gradually after sustained fast frames.

## Known limitation

The exact FPS depends on the visitor's GPU, browser, window size, and background applications. The runtime adaptive FPS governor is enabled; a physical low-end device should still be checked with the in-world performance panel. Three.js is the largest browser dependency, but the scene contains no large imported 3D model files.
