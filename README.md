<div align="center">

<img src="docs/assets/hero-banner.svg" alt="Factorio 2.1 Seed Finder Banner" width="100%" />

<p>
  <a href="https://github.com/Thermos3198/FactorioSeedFinder/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/Thermos3198/FactorioSeedFinder/ci.yml?style=for-the-badge&logo=githubactions&label=CI&color=5db85b" alt="CI Status" />
  </a>
  <img src="https://img.shields.io/badge/Factorio-2.1%20Space%20Age-d9821b?style=for-the-badge" alt="Factorio 2.1 Space Age" />
  <img src="https://img.shields.io/badge/Electron-35%2B-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 35+" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.7" />
  <img src="https://img.shields.io/badge/Node.js-22%20(WAL%20SQLite)-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node 22 SQLite" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-ffc45d?style=for-the-badge" alt="MIT License" />
  </a>
</p>

<p>
  <strong>High-throughput desktop seed finder for Factorio 2.1 &amp; Space Age.</strong><br/>
  Combines zero-chunk C++ noise prescreening with parallel headless Factorio 2.1 workers, Dinic min-cut defense analysis, and an interactive 5-planet inspector.
</p>

<p>
  <a href="#why-factorio-21-needs-this">Why 2.1</a> •
  <a href="#two-stage-hybrid-engine">Architecture &amp; Benchmarks</a> •
  <a href="#multi-planet-scoring-metrics">5-Planet Metrics</a> •
  <a href="#features">Features</a> •
  <a href="#getting-started">Getting Started</a>
</p>

<br/>

<img src="docs/assets/app-preview.jpg" alt="Factorio 2.1 Seed Finder Interface" width="960" />

</div>

---

## Why Factorio 2.1 Needs This

Finding a great seed in **Factorio 2.1 Space Age** breaks traditional preview-only scripts in two ways:

1. **Speed vs. RNG Reality:** Full bitmap renders bottleneck on CPU, yet lightweight heightmap guesses miss localized RNG placement—such as low-yield pumpjacks landing on field margins, enemy spawners within 2.1 acid-spew range of oil, trees choking your starter iron drills, or adjacent ore patches colliding into mixed-belt headaches.
2. **One Seed Controls Five Planets:** Nauvis is only the start. A single 32-bit seed simultaneously determines whether Vulcanus gives a safe starting plateau before hitting Demolishers, whether Fulgora connects islands cleanly by elevated rail, whether Gleba avoids brutal spoilage distances between Yumako and Jellynut marshes, and whether Aquilo clusters starter ice & fluids.

**Factorio 2.1 Seed Finder** solves both by running a hybrid **Noise + Headless Engine Pipeline** against your actual local Factorio 2.1 binary.

---

## Two-Stage Hybrid Engine

<div align="center">
  <img src="docs/assets/pipeline-diagram.svg" alt="Two-Stage Hybrid Engine Pipeline" width="100%" />
</div>

- **Stage 1 — Zero-Chunk C++ Noise Filter:** Reuses persistent 0-chunk surfaces via Factorio 2.1's `calculate_tile_properties` API (`game.speed = 100`, pre-calibrated planetary seed deltas) to reject drowned spawns, zero-oil rolls, flooded Fulgora seas, and distant Gleba marshes before chunk generation begins.
- **Stage 2 — Headless Factorio 2.1 Pool:** Evaluates bounded surfaces in fused 24-seed RCON batches across up to 16 parallel workers, checks fast In-Lua entity gates first to abort off-world generation early on Nauvis failures, and offloads graph solving + preview compression into Node `worker_threads`.
- **Two-Tier Preview Resolution:** Bulk scans extract fast `step = 4` grids and automatically hydrate Top-25 / pinned / selected seeds to crisp `step = 2` terrain & `1×1` ore silhouettes stored in WAL SQLite.

### Measured Scan Throughput (8 Workers on Ryzen 7 5700X, All 5 Planets)

| Workload / Archetype | Legacy Stage-2 Only | Hybrid Pipeline (Stage 1 + Bounded Batches) | Speedup |
| :--- | :---: | :---: | :---: |
| **Space Age Rush (Balanced)** (`500` seeds) | `1.5 seeds/s` | **`21.0 seeds/s`** (`23.81s`) | **14× faster** |
| **Fortress Peninsula** (`500` seeds, `Enc ≥ 45%`) | `1.5 seeds/s` | **`667.8 seeds/s`** (`0.75s`) | **445× faster** |

---

## Multi-Planet Scoring Metrics

| Surface | Key Telemetry & Analysis | Why It Matters in 2.1 |
| :--- | :--- | :--- |
| **Nauvis** | Dinic max-flow **choke wall tiles** & water/cliff enclosure %, grass/forest **pollution absorption/s**, oil **yield %** & **nest clearance**, starter **ore tree cover %**, **mixed/touching ore tiles** | Spawners spew acid when walled off; clean starter patches & acid-safe oil matter for Deathworld and *Keeping Your Hands Clean*. |
| **Vulcanus** | Lava- & territory-free **safe plateau area**, distance to **Coal + Calcite + Sulfuric Acid** triad, acid vent yield %, closest **Tungsten** Demolisher tier | Prevents cramped landings or early forced Small/Medium Demolisher fights before artillery tech. |
| **Fulgora** | Largest contiguous plateau area, **rail-linked area** (shallow oil + `≤ 16`-tile deep-oil spans), reachable **Vaults**, total Scrap | Eliminates disconnected postage-stamp islands and heavy early Foundation tax. |
| **Gleba** | Shortest **Yumako ↔ Jellynut** fertile soil distance, **dry corridor ratio**, nearby Stone, **Pentapod egg-raft clearance** | Directly cuts spoilage travel time across early agricultural belts. |
| **Aquilo** | Clustered natural **snow/ice area**, core landing density, **MST pipe span** linking Spawn + Crude Oil + Lithium Brine + Fluorine | Minimizes fragile Ice Platform & Heat Pipe sprawl on arrival. |

---

## Features

- **Playstyle Archetypes & Custom Formula Builder:** One-click profiles (*Space Age Rush*, *Deathworld & Keeping Hands Clean*, *Fortress Peninsula*, *Megabase Flatland*, *100% Speedrun*) with hard pass/fail gates, shareable JSON recipes, and instant SQLite re-ranking across all scanned seeds.
- **Interactive 5-Planet Map Inspector:** Full-bleed pan/zoom canvas with `1×1` ore silhouettes, forest canopy shading, mixed-ore `⚠` markers, Demolisher territory polygons, choke wall overlays, and draggable blueprint collision testing (`48×48 Mall`, `100×100 City Block`, `128×128 Rail Grid`, or any pasted `0eN...` blueprint string).
- **Seamless 2.1 Exchange String I/O:** Paste any Factorio 2.1 `>>>...<<<` string to lock frequency, size, richness, cliff, and enemy sliders, then copy valid per-seed exchange strings straight back into New Game.
- **Friendly Onboarding & Factorio Tooltips:** Built-in Welcome quick-start, hover/focus Top-Layer tooltips on controls & metrics, collapsible map legend, and a 4-tab Field Manual (`?`).
- **Custom Mod Directory Support:** Toggle `--mod-directory` in Settings to scan overhauls and `PlanetsLib` custom planets with automatic fallback when vanilla noise definitions don't apply.
- **Pinboard & Side-by-Side Diff:** Star 2–4 finalists to compare 6-axis radar charts and signed metric deltas across all planets.

---

## Getting Started

### Prerequisites
- **Node.js v22+** (uses built-in `node:sqlite` and `node:zlib`)
- **Local Factorio 2.1+** desktop installation (auto-detected on Windows/Steam, or configured manually in **Settings**)

### Install & Run

```bash
# Install dependencies
npm install

# Launch Electron desktop app in dev mode (Vite HMR)
npm run dev
```

### Build & Test Commands

```bash
# Typecheck Node (main/preload/worker) and Web (renderer) targets
npm run typecheck

# Bundle production main, worker_threads analyzer, preload, and renderer into out/
npm run build

# Run Vitest unit + headless Factorio 2.1 integration tests
npm test
```

---

## Project Structure

- [`src/shared/`](src/shared/) — Shared telemetry types, CRC32 / Exchange String / Blueprint codecs, archetypes & evaluator
- [`src/main/`](src/main/) — Electron main process, RCON client, worker pool, `worker_threads` spatial analyzer (`Dinic` min-cut, multi-planet clustering), WAL SQLite store, and progressive scan coordinator
- [`src/renderer/`](src/renderer/) — React 19 + Vite UI inspired by Factorio's native interface
- [`resources/factorio-probe/`](resources/factorio-probe/) — Persistent headless scenario probe (`control.lua`)
- [`test/`](test/) — Codec, spatial graph, SQLite re-ranker, coordinator transition state machine, and live Factorio 2.1 integration tests

---

## License

Released under the [MIT License](LICENSE).
