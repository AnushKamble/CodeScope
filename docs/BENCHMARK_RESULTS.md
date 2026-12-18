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

## 3. End-to-End PostgreSQL + Fastify API + Leased Worker Benchmark (1,000 Files)
- **Script:** `pnpm benchmark:e2e` (`benchmarks/e2e-benchmark.mjs`)
- **Commit:** `5de6702`
- **Environment:** Node `v24.15.0`, PostgreSQL `16.16` (Docker Compose), Windows 11 x64, AMD Ryzen 9 8940HX (32 cores), 15.21 GiB RAM
- **Workload:** 1 warmup + 3 measured runs on a deterministic 1,000-file synthetic TS repository (`1,097` resolved edges, `20` impact API queries per run)
- **Raw JSON:** `benchmarks/results/e2e-2026-12-18-5de6702.json`

| Metric | Target | Runs (3x) | Median Result | Status |
|---|---|---|---|---|
| **Upload & PostgreSQL Persist** (`POST /snapshots`) | — | `3101.46 ms`, `2949.41 ms`, `2914.19 ms` | **`2,949.41 ms`** | Measured |
| **Leased Index Job** (`processNextJob` AST + DB + cleanup) | `< 10 s` | `3601.94 ms`, `3565.20 ms`, `3501.98 ms` | **`3,565.20 ms`** | Achieved |
| **Graph Retrieval API** (`GET /graph?maxNodes=500`) | — | `26.41 ms`, `24.97 ms`, `21.32 ms` | **`24.97 ms`** | Measured |
| **Impact API (median / p95)** (`POST /impact`) | `p95 <= 250 ms` | p95: `80.67 ms`, `63.19 ms`, `62.49 ms` | **`33.69 ms` / `63.19 ms`** | Achieved |
| **PostgreSQL DB Size** (4×1k snapshots before cleanup) | — | — | **`12.97 MiB`** (`13,597,719` bytes) | Measured |
