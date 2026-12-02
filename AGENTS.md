# Factorio 2.1 Seed Finder

Desktop application built with Electron, Node.js v22 (`node:sqlite`, `node:zlib`), React 19, TypeScript, and Vite, paired with a persistent headless Factorio 2.1 worker pool.

## Commands
- `npm run dev`: Start Electron in development mode with Vite HMR.
- `npm run build`: Bundle main, preload, and renderer into `out/`.
- `npm run typecheck`: Run TypeScript typechecking for Node and Web targets.
- `npm test`: Run Vitest unit and Factorio 2.1 integration tests.

## Browser Support Policy
**Browser Support:** Desktop target is Electron 35+ (embedded Chromium 134+ with Node 22). Allow Newly Available Baseline features natively; use standard CSS/HTML fallbacks only where Chromium support requires it without external polyfills.
