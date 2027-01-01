# Mini World deployment

## Requirements

Node.js 24 and npm were used for the local checks. The application includes a React/Vite frontend and an Express server with WebSockets.

## Build and start

From the project folder, run:

    npm ci
    npm run lint
    npm run build
    npm start

Run `npm run dev` during development; it serves the frontend through Vite middleware with hot reload, so edits appear in the same browser tab without a rebuild or port change. The production launcher serves the built frontend from dist.

`npm start` listens on `127.0.0.1:3191` by default. Development uses port `3188`.

When Apache is enabled with `apache/miniworld.conf.example`, open `http://localhost`. Apache proxies that no-port URL to the same listener and forwards `/ws/` for multiplayer. The backend listener is internal; visitors do not need to change the browser URL.

Copy `.env.example` to `.env` and configure the values for your deployment. Set a unique `MASTER_ADMIN_PIN` before exposing the app publicly. Keep `.env` and the storage folder out of Git.

The server binds to `127.0.0.1` by default, so it is only reachable from the local machine. Set `HOST` explicitly (for example, `0.0.0.0`) only when you intend to expose it to other devices or place it behind a network-facing proxy.

## Using Apache

Run the Node application as a persistent service. Apache can sit in front of it and forward the application traffic, including WebSocket connections at /ws/visitors. The HTTP API is under /api. The Node process can also serve the built frontend from dist.

The application writes uploaded photos and gallery data under storage. Keep this folder persistent across releases and ensure the application process can write to it.

For Apache, copy `apache/miniworld.conf.example` into the Apache sites configuration,
enable `mod_proxy`, `mod_proxy_http`, and `mod_proxy_wstunnel`, then point the
virtual host at the Node process on port 3191. The `/ws/` rule must remain before
the normal `/` proxy rule so multiplayer connections work.

The sample virtual host uses plain HTTP for local/LAN setup. Public publication
requires a real domain, an Apache TLS certificate, and updating `ServerName` and
`ServerAlias`. Keep the Node listener bound to loopback behind Apache.

Create a recoverable storage backup at any time with `npm run backup`. Set
`MINIWORLD_BACKUP_DIR` to choose a separate backup location. Backups contain the
persistent gallery, admin state, and music library; keep them outside the Git repository.

The 3D campus sky now has an automatic day/night cycle. Use the `Sky Auto` control
in the bottom toolbar to cycle between automatic time, fixed daylight, and fixed night
for demonstrations or screenshots.

## Verification

The TypeScript check and Vite production build passed locally. The production server returned HTTP 200 for the homepage, a built JavaScript asset, /api/health and /api/gallery. A local WebSocket connection opened successfully.

A browser-based 3D walkthrough and a real Apache deployment were not tested.

## Multiplayer

Each open page gets its own visitor ID. Multiple tabs can join the same running server. Open the same server URL on each device. On a second device, use the server computer's network address instead of localhost.

Run the local two-visitor regression test with:

    npm run test:multiplayer

This checks distinct visitor IDs, mutual joining, movement messages and disconnect events.

### Persistent music library

Open **Admin Library → Music library**, unlock Master Admin, and upload an
MP3, WAV, OGG, M4A, FLAC or AAC file (up to 100 MB). Uploaded tracks appear in
the DJ dock's Library for all connected visitors. Uploaded audio repeats while
playing. Master Admin can remove individual built-in or uploaded tracks, or use
**Remove all music** to clear both. Removal requires confirmation and persists
across restarts. Built-in tracks are disabled in the library; uploaded files are
deleted from server storage. Upload new songs at any time.

The DJ booth has volume and playback-position sliders. Use **Listen locally**
if the browser has not yet enabled sound. Seeking in shared audio mode changes
the position for connected listeners.

Files and the library manifest are stored in `storage/music` by default.
For deployments, set `MUSEUM_STORAGE_DIR` to a persistent server directory
(or `MUSIC_STORAGE_DIR` for a separate music directory). Keep that directory
across deployments and back it up. Browser refreshes and server restarts do not
remove the songs. Git does not contain uploaded files.
