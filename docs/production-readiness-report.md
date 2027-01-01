# Miniworld production-readiness report

## Result

The production runtime is ready for the tested two-visitor LAN scenario. Public publication is not configured or verified yet: it still requires a real domain, TLS at Apache, and production environment settings.

## Verification

- Separate visitor IDs and profiles are created for separate browser documents.
- Movement and animation state are broadcast at a bounded rate.
- Shared DJ state, DJ effects, sky mode, Lucky, vehicle state, social state, and Ferris wheel occupancy are server-authoritative.
- Reconnecting a visitor replaces its stale socket cleanly.
- Per-socket message rate limiting protects the server from runaway clients.
- Production stress test sustained 100 movement updates, synchronized DJ and sky events, reconnected a visitor, and confirmed the server stayed alive.
- Production startup defaults to `127.0.0.1:3191`; Apache's HTTP and WebSocket proxy targets use the same port. Development remains on port `3188`.
- A production-start smoke test returned HTTP `200` for both `/` and `/api/health`.

## Test suite

All 13 checks passed: Ferris wheel, DJ audio zone, multiplayer, music upload/persistence, nightclub layout, park paths, sculpture sightline, shared Lucky, shared sky, shared DJ, two-person Ferris wheel seats, and production stress/reconnect.

TypeScript normal and strict unused-code checks passed. The production Vite build passed. The server health endpoint returned `200`.

## Low-end optimization

Auto graphics detection selects a lightweight profile for entry-level integrated GPUs and low-memory systems. It reduces render resolution, disables expensive shadow/post-processing passes, lowers environment-map and photo resolution, shortens distant detail ranges, and reduces wildlife animation cost. Adaptive quality lowers DPR or tier after sustained slow frames and recovers gradually after sustained fast frames.

The `MuseumScene` is lazy-loaded. The production build still reports a `vendor-three` chunk of about 1,025 kB raw / 300 kB gzip against the 900 kB warning threshold; the warning is retained rather than hidden by raising the threshold.

## Known limitation

Before public exposure, set a unique `MASTER_ADMIN_PIN`, replace the sample Apache host names with the production domain, and configure a valid TLS certificate. The exact FPS depends on the visitor's GPU, browser, window size, and background applications. The runtime adaptive FPS governor is enabled; a physical low-end device should still be checked with the in-world performance panel. Three.js is the largest browser dependency, but the scene contains no large imported 3D model files.
