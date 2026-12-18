# CodeScope

**See what a change touches. Choose tests with evidence.**

CodeScope is a local-first, single-user JavaScript/TypeScript static dependency and test-impact explorer. It parses repository ASTs with the TypeScript Compiler API without executing untrusted code, stores immutable content-hashed dependency graphs in PostgreSQL, traces reverse-BFS impact paths to candidate tests, and visualizes dependencies and explanation paths in an interactive **Cytoscape.js** explorer.

![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Cytoscape.js](https://img.shields.io/badge/Cytoscape.js-3-F7B500)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)

> Repository: [github.com/AnushKamble/CodeScope](https://github.com/AnushKamble/CodeScope) · **Local-first MVP** (no public unauthenticated hosting)

<p align="center">
  <img src="docs/screenshots/03-graph-explorer.png" alt="CodeScope Dedicated 3-Pane Cytoscape Graph Explorer" width="960" />
</p>

## Table of Contents

- [Screenshots & Visual Preview](#screenshots--visual-preview)
- [Problem Statement & Motivation](#problem-statement--motivation)
- [Features](#features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [How It Works](#how-it-works)
- [Benchmarks & Engineering Performance](#benchmarks--engineering-performance)
- [Getting Started](#getting-started)
- [Usage Guide](#usage-guide)
- [Testing](#testing)
- [Security & Reliability](#security--reliability)
- [Limitations & Future Improvements](#limitations--future-improvements)
- [Project Structure](#project-structure)
- [Contributing & License](#contributing--license)

---

## Screenshots & Visual Preview

All screenshots below were captured from the running CodeScope application analyzing the checked-in `sample-repo` fixture (`8` files, `6` resolved edges, `1` dynamic import warning).

| Workspace Home (`/`) | Impact Analysis Workflow (`.../impact`) |
|---|---|
| ![Workspace Home](docs/screenshots/01-workspace-home.png) | ![Impact Analysis Workflow](docs/screenshots/02-impact-analysis.png) |
| *Persistent sidebar navigation, recent repositories, snapshot status, and CLI onboarding.* | *Step-by-step changed-file selection, affected modules, candidate tests, evidence paths, and export.* |

| Analysis Diagnostics (`.../diagnostics`) | Snapshot History (`.../history`) |
|---|---|
| ![Analysis Diagnostics](docs/screenshots/04-diagnostics.png) | ![Snapshot History](docs/screenshots/05-snapshot-history.png) |
| *Categorized `DYNAMIC_IMPORT`, unresolved import, and syntax diagnostics with severity/category filters.* | *Immutable content-hashed snapshot records, file/byte totals, parser version, and job outcomes.* |

---

## Problem Statement & Motivation

In unfamiliar JavaScript and TypeScript codebases, developers face a tradeoff after modifying a module:
- **Grep-based guessing** misses transitive imports and re-exports.
- **Running the entire test suite** slows down local feedback loops.
- **Opaque test-selection tools** often hide what they failed to parse, creating false confidence.

CodeScope addresses this by building an **explainable, AST-derived dependency graph** and surfacing **every reason path** from a changed file to a candidate test—while explicitly reporting syntax errors, dynamic imports, and unresolved specifiers so developers know where static analysis stops.

---

## Features

### Static AST Analysis & Safe Ingestion
- **Zero-Execution Parsing:** Parses `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, and `.cts` files via `typescript` (`ts.createSourceFile`) without running `eval`, package scripts, or `ts.createProgram` filesystem crawls.
- **Static & Dynamic Construct Tracking:** Extracts ESM `import`, side-effect `import`, `export ... from`, and string-literal `require()`, while recording `DYNAMIC_IMPORT`, `DYNAMIC_REQUIRE`, `UNRESOLVED_IMPORT`, and sanitized `SYNTAX_ERROR` diagnostics with line/column locations.
- **Configurable Test Discovery & Alias Resolution:** Identifies tests by directory (`test/`, `tests/`, `__tests__/`) and suffix (`.test.*`, `.spec.*`) conventions; resolves relative paths, extensionless/index imports, TS-to-JS ESM mappings, and `@/` / `~/` aliases.

### Reverse-BFS Impact & Advisory Explanations
- **Deterministic Reverse Reachability:** Traverses incoming edges from modified files to reachable test nodes with cycle handling (`visited` set) and multi-file union deduplication.
- **Evidence-Linked Recommendations:** Every recommended test includes its exact import chain (`path[]` and `edgeKinds[]`) and categorical uncertainty (`direct_static` or `incomplete_context`).
- **Advisory Test Plan Export:** Exports deterministic `.txt` and `.json` test plans containing the snapshot SHA-256 hash, changed files, evidence paths, and explicit advisory disclaimer.

### Interactive Cytoscape.js Graph Explorer
- **Directed Graph Visualization:** Renders source files (circles), test files (diamonds), `imports` (solid), `test_imports` (dashed), and impact overlays using deterministic `breadthfirst` (default), `cose`, or `concentric` layouts.
- **Search, Filtering & Neighborhoods:** Live search by name/path/extension, non-mutating node/edge/impact/uncertainty filters, zoom/fit/reset controls, hover tooltips, node & edge click inspectors, and neighborhood modes (`All Neighbors`, `Dependencies`, `Dependents`, `Connected Tests`).

### Reliability & Database Integrity
- **Immutable Content-Hashed Snapshots:** SHA-256 over sorted normalized POSIX paths and file bytes; PostgreSQL triggers reject mutations on terminal snapshots and their child records.
- **Leased Job Queue:** `FOR UPDATE SKIP LOCKED` with `lease_until` expiration enables crashed indexer workers to recover queued or stale `running` jobs; transient staged source bytes are deleted upon completion.

---

## Technology Stack

| Category | Technology | Purpose in CodeScope |
|---|---|---|
| **Frontend** | React 19, Vite 6, Cytoscape.js 3 | Responsive dark-themed UI, interactive directed graph canvas, node/edge inspectors, and accessible fallback tables. |
| **Backend** | Node.js 22+ (ESM), Fastify 5 | Loopback REST API (`/api/v1`), request validation, security headers, bounded graph slicing, reverse-BFS impact engine, and export formatting. |
| **Static Analysis** | TypeScript Compiler API (`typescript@^5.8.3`) | In-memory AST parsing (`ts.createSourceFile` + `ts.forEachChild`) for JS/TS files without code execution. |
| **Database** | PostgreSQL 16, `pg` | Relational persistence for snapshots, files, edges, parse issues, leased jobs, and immutability triggers. |
| **Infrastructure** | Docker Compose, pnpm Workspaces | Local PostgreSQL 16 containerization (`docker-compose.yml`) and monorepo workspace management. |
| **Testing & Tooling** | Vitest 3, Playwright, ESLint 9 | Unit/API/Postgres integration tests, headless Chrome E2E verification, and linting. |

---

## System Architecture

```mermaid
flowchart LR
  CLI["Local Import CLI<br/>(@patchwork/import-cli)"] -->|Bounded POSIX files| API["Fastify API<br/>(@patchwork/api)"]
  UI["React + Cytoscape.js UI<br/>(@patchwork/web)"] -->|REST /api/v1| API
  API -->|Parameterized SQL| DB[("PostgreSQL 16<br/>(@patchwork/db)")]
  Worker["Leased Index Worker<br/>(@patchwork/indexer)"] -->|FOR UPDATE SKIP LOCKED| DB
  Worker -->|TS Compiler AST Parse| Graph["Static Graph & Issues"]
  Graph --> DB
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md) for schema details and architectural rationale.

---

## How It Works

```mermaid
sequenceDiagram
  participant CLI as Import CLI
  participant API as Fastify API
  participant DB as PostgreSQL
  participant Worker as Indexer Worker
  participant UI as Cytoscape Explorer

  CLI->>CLI: Walk repo (reject symlinks, .env, >10k files / 50 MiB)
  CLI->>API: POST /api/v1/repositories/:id/snapshots
  API->>DB: Compute SHA-256 hash, insert snapshot + job + staging bytes
  Worker->>DB: Claim queued or expired-lease job (SKIP LOCKED)
  Worker->>Worker: Parse AST (ts.createSourceFile), resolve imports & tests
  Worker->>DB: Save edges/issues, mark terminal state, delete staging bytes
  UI->>API: GET /snapshots/:id/graph + POST /snapshots/:id/impact
  API-->>UI: Bounded nodes/edges + reverse-BFS recommendations & paths
  UI->>UI: Render Cytoscape graph, impact overlays & explanation path
```

---

## Benchmarks & Engineering Performance

All benchmarks were measured locally across **3 repetitions** (median reported). Full methodology and raw JSON files are in [docs/BENCHMARK_RESULTS.md](docs/BENCHMARK_RESULTS.md).

### Backend AST Indexing & Impact Traversal
*Node `v24.15.0` · Windows 11 x64 · AMD Ryzen 9 8940HX (32 cores) · 15.21 GiB RAM · Commit `993d954`*

| Metric | Target | Workload | Measured Median | Status |
|---|---|---|---|---|
| **AST Indexing Throughput** | `< 10 s` | 1,000 synthetic TS files (3,000 LOC), in-memory | **`26.37 ms`** (`37,921.9 files/s`) | Achieved *(DB writes unmeasured)* |
| **Impact Query Latency (p95)** | `<= 250 ms` | 100 reverse-BFS queries, 10k nodes / 99,990 edges | **`47.20 ms`** | Achieved *(DB load unmeasured)* |
| **Fixture Quality & Determinism** | `100%` supported | `sample-repo` (8 files, 3 runs) | **`100%` match · `deterministic: true`** | Achieved *(synthetic corpus)* |
| **End-to-End 1k Postgres Index Job** | `< 10 s` | 1k TS files (`1,097` edges), `postgres:16.16` | **`3,565.20 ms`** (upload `2,949.41 ms`) | Achieved |
| **End-to-End Impact API (p95)** | `<= 250 ms` | 20 queries/run against `postgres:16.16` | **`63.19 ms`** (median `33.69 ms`) | Achieved |

### Cytoscape.js Visualization (1,000 Nodes / 5,000 Edges)
*Headless Chrome `158.0.8127.108` via Playwright · `breadthfirst` directed layout (`animate: false`) · Commit `3786009`*

| Metric | Target | Measured Median (3x) | Status |
|---|---|---|---|
| **Graph Initialization** (`cytoscape(...)`) | — | **`367.20 ms`** | Measured |
| **Layout + Fit** (`breadthfirst`) | — | **`181.80 ms`** | Measured |
| **First Usable Render** (`init + layout`) | `<= 2,000 ms` | **`549.00 ms`** | Achieved |
| **Filter Toggle** (`showTests: false` via `cy.batch`) | Interactive | **`7.20 ms`** | Achieved |
| **Neighborhood Highlight** (`cy.batch`) | Interactive | **`14.20 ms`** | Achieved |
| **Browser JS Heap** (`usedJSHeapSize`) | Practical | **`42.63 MiB`** | Measured |

---

## Getting Started

### Prerequisites
- **Node.js** `>= 22.0.0` and **pnpm** `>= 10.0.0`
- **Docker Desktop** (only required for PostgreSQL persistence; the offline demo runs without Docker)

### Installation
```bash
git clone https://github.com/AnushKamble/CodeScope.git
cd CodeScope
pnpm install
cp .env.example .env
```

### Option A: Self-Contained Offline Demo (No Docker Required)
```bash
pnpm build
pnpm demo
```
Open **`http://127.0.0.1:4173`** (Fastify API runs on `127.0.0.1:3001`, preloaded with `packages/fixtures/sample-repo`).

### Option B: Full PostgreSQL + Worker + CLI Stack
```bash
# On Windows, if port 5432 is reserved by WinNAT/Hyper-V, set POSTGRES_PORT=55432
docker compose up -d postgres --wait
pnpm migrate

# Start API & Indexer Worker (in separate terminals)
pnpm --filter @patchwork/api start
pnpm --filter @patchwork/indexer start

# Import a local repository
pnpm --filter @patchwork/import-cli start -- --path packages/fixtures/sample-repo --name sample-repo

# Start the React UI
pnpm dev:web
```
Open **`http://127.0.0.1:5173`**. See [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) for a step-by-step walkthrough.

---

## Usage Guide

1. **Select a Repository & Snapshot:** Pick a repository and snapshot from the left rail (or paste a Snapshot UUID).
2. **Explore the Dependency Graph:** Use the top Cytoscape canvas to pan, zoom, drag nodes, search by file name/path/extension, or toggle node/edge filters.
3. **Inspect Nodes & Edges:** Click any node or edge to view incoming/outgoing dependencies, associated tests, AST line/column evidence, or unresolved imports.
4. **Analyze Test Impact:** In **Impact Explorer**, check modified files (e.g., `src/math.js`) and click **Analyze Impact**. Modified (`red`), affected (`amber`), and recommended test (`purple`) nodes highlight automatically.
5. **Trace Explanation Paths & Export:** Click any recommended test in **Impact & Explanation Paths** to isolate its import chain on the graph, then preview or download the `.txt`/`.json` advisory test plan.

---

## Testing

| Suite | Command | Scope | Verified Result |
|---|---|---|---|
| **Lint** | `pnpm lint` | ESLint 9 across all JS/JSX workspaces | **Passed** (`0` errors) |
| **Unit & API** | `pnpm test` | Path/hash/limits, CLI walker & Git diff, AST parser, worker leases, impact/compare/export, Fastify security, router | **48/48 passed** (`12` files) |
| **PostgreSQL Integration** | `pnpm test:integration` | Live `postgres:16-alpine` migrations, deduplication, immutability triggers, lease recovery | **2/2 passed** (`1` file) |
| **End-to-End** | `pnpm test:e2e` | Playwright + Chrome: multi-page flow, graph search/filters/lessons/propagation, 404/error states, 320–1440px | **3/3 passed** |
| **Production Build & Audit** | `pnpm build` / `pnpm audit --prod` | Vite bundle & production dependency vulnerability check | **Passed** (`0` prod vulns) |

---

## Security & Reliability

- **Untrusted Repository Isolation:** Never executes repository code, shell commands, or `package.json` scripts; parser tests verify zero execution side effects and zero outbound `fetch` calls.
- **Ingress & Path Defenses:** Rejects `..` traversal, encoded separators (`%2e`/`%2f`/`%5c`), NUL bytes, symlinks, credential files (`.env`, `.ssh`, `.npmrc`), and Unicode NFC/NFD collisions; enforces `10,000` files / `1 MiB` per file / `50 MiB` total caps.
- **Loopback-Only MVP:** Binds to `127.0.0.1` with strict security headers (`nosniff`, `DENY`, `no-referrer`, `default-src 'none'`, `no-store`) and parameterized SQL queries. **Not intended for public unauthenticated hosting.**

---

## Limitations & Future Improvements

### Current Limitations
- **Advisory Only:** Static AST imports cannot observe dynamic `import(expr)`, reflection, dependency injection, or runtime test hooks. **Unselected tests must never be assumed safe to skip.**
- **Local Single-User Scope:** No authentication, multi-tenant isolation, or TLS (prohibited from public hosting without a security redesign).
- **Large Graphs:** Graph endpoint bounds views (`maxNodes` default `200`, max `1000`) with truncation banners; no separate Cytoscape minimap plugin is installed.

### Planned Improvements
- Git worktree diff input for pinned local repositories.
- Additional language parser adapters (e.g., Python) behind the existing parser interface.
- End-to-end PostgreSQL benchmark suite for 1k/10k-file persistence throughput.

---

## Project Structure

```text
CodeScope/
├── apps/
│   ├── api/            # Fastify REST API, reverse-BFS impact engine, export formatter
│   ├── import-cli/     # Safe local directory walker & loopback snapshot uploader
│   ├── indexer/        # Leased worker, TypeScript Compiler AST parser, resolver
│   └── web/            # React + Vite UI, Cytoscape.js GraphExplorer, Playwright E2E
├── packages/
│   ├── contracts/      # Shared vocabularies, path/NFC validation, SHA-256 hashing, limits
│   ├── db/             # PostgreSQL pool, SQL migrations (001, 002), parameterized store
│   └── fixtures/       # Pinned sample repository with cycles, TS/JS & dynamic imports
├── benchmarks/         # Backend (run.js) & Cytoscape (viz-benchmark.mjs) benchmarks + JSON
├── docs/               # Architecture, benchmarks, demo guide, decisions & screenshots
└── scripts/            # Offline demo launcher & Playwright screenshot capture
```

---

## Contributing & License

- **Contributing:** Run `pnpm lint`, `pnpm test`, `pnpm build`, and `pnpm test:e2e` before opening a pull request.
- **License:** No license file has been established in this repository yet. All rights reserved by the repository owner until a license is explicitly added.
