# Mini World deployment

## Requirements

Node.js 24 and npm were used for the local checks. The application includes a React/Vite frontend and an Express server with WebSockets.

## Build and start

From the project folder, run:

    npm ci
    npm run lint
    npm run build
    npm start

The server defaults to port 3000. Set the PORT environment variable to use another port. The production launcher serves the built frontend from dist.

Copy .env.example to .env if you need the optional application settings. Fill in the values for your deployment. Keep .env and the storage folder out of Git.

## Using Apache

Run the Node application as a persistent service. Apache can sit in front of it and forward the application traffic, including WebSocket connections at /ws/visitors. The HTTP API is under /api. The Node process can also serve the built frontend from dist.

The application writes uploaded photos and gallery data under storage. Keep this folder persistent across releases and ensure the application process can write to it.

## Verification

The TypeScript check and Vite production build passed locally. The production server returned HTTP 200 for the homepage, a built JavaScript asset, /api/health and /api/gallery. A local WebSocket connection opened successfully.

A browser-based 3D walkthrough and a real Apache deployment were not tested.

## Multiplayer

Each open page gets its own visitor ID. Multiple tabs can join the same running server. Open the same server URL on each device. On a second device, use the server computer's network address instead of localhost.

Run the local two-visitor regression test with:

    npm run test:multiplayer

This checks distinct visitor IDs, mutual joining, movement messages and disconnect events.
