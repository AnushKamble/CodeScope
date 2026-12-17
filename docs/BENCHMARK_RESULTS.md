# Benchmark Results & Methodology

All benchmarks were executed locally with 3 repetitions per workload. Raw JSON outputs are checked into `benchmarks/results/`.

## 1. Backend Indexing & Reverse-BFS Impact Traversal
- **Script:** `pnpm benchmark` (`benchmarks/run.js`)
- **Commit:** `993d954`
- **Environment:** Node `v24.15.0`, Windows 11 (`win32 10.0.26300 x64`), AMD Ryzen 9 8940HX (32 cores), 15.21 GiB RAM
- **Raw JSON:** `benchmarks/results/2026-12-17-993d954.json`

| Metric | Target | Workload | Runs (3x) | Median Result | Status |
|---|---|---|---|---|---|
| **AST Indexing Throughput** | `< 10 s` | 1,000 synthetic TS files (3,000 LOC), in-memory | `84.53 ms`, `26.37 ms`, `22.42 ms` | **`26.37 ms`** (`37,921.9 files/s`) | Achieved (in-memory only) |
| **Impact Query Latency (p95)** | `<= 250 ms` | 100 reverse-BFS queries on 10,000-node / 99,990-edge graph | `47.20 ms`, `45.10 ms`, `48.22 ms` | **`47.20 ms`** | Achieved (in-memory only) |
| **Fixture Quality** | `100%` on supported cases | `packages/fixtures/sample-repo` (8 files) | `expectedCaseMatch: true` (3/3) | **`100%`** | Achieved (synthetic fixture) |
| **Parser Coverage** | Reported | `packages/fixtures/sample-repo` (8 files) | `7` clean, `1` partial (`src/dynamic.js`), `0` error | **`7 / 8` clean** | Measured |
| **Determinism** | Identical outputs | 3 repeated index + impact runs on `sample-repo` | Identical hashes/edges/tests | **`deterministic: true`** | Achieved |
| **DB Write / Query Latency** | Establish baseline | End-to-end 1k/10k Postgres persistence | — | **Not measured** | Unmeasured |

## 2. Cytoscape.js Visualization Benchmark
- **Script:** `pnpm benchmark:viz` (`benchmarks/viz-benchmark.mjs`)
- **Commit:** `3786009`
- **Environment:** Headless Chrome `158.0.8127.108` via Playwright, `1280x800` viewport, `breadthfirst` directed layout (`animate: false`), Windows 11 x64, Ryzen 9 8940HX, 15.21 GiB RAM
- **Workload:** Deterministic synthetic graph with **1,000 nodes** (900 source + 100 test) and **5,000 edges**
- **Raw JSON:** `benchmarks/results/viz-2026-12-17-3786009.json`

| Metric | Target | Runs (3x) | Median Result | Status |
|---|---|---|---|---|
| **Graph Initialization** (`cytoscape(...)`) | — | `367.20 ms`, `374.10 ms`, `355.40 ms` | **`367.20 ms`** | Measured |
| **Layout + Fit** (`breadthfirst`) | — | `181.80 ms`, `180.00 ms`, `186.50 ms` | **`181.80 ms`** | Measured |
| **First Usable Render** (`init + layout`) | `<= 2,000 ms` | `549.00 ms`, `554.10 ms`, `541.90 ms` | **`549.00 ms`** | Achieved |
| **Filter Toggle** (`showTests: false` via `cy.batch`) | Interactive | `7.20 ms`, `7.20 ms`, `6.90 ms` | **`7.20 ms`** | Achieved |
| **Neighborhood Select & Highlight** (`cy.batch`) | Interactive | `14.20 ms`, `14.10 ms`, `14.90 ms` | **`14.20 ms`** | Achieved |
| **Browser JS Heap** (`usedJSHeapSize`) | Practical | `42.63 MiB`, `42.63 MiB`, `40.15 MiB` | **`42.63 MiB`** | Measured |
