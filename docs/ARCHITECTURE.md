# Architecture — CodeScope

## Overview
CodeScope is a local-first, single-user modular monolith written in ESM JavaScript. It separates untrusted repository file walking (`apps/import-cli`), HTTP ingress and graph querying (`apps/api`), isolated AST indexing (`apps/indexer`), relational persistence (`packages/db`), and interactive Cytoscape.js visualization (`apps/web`).

## System Diagram
```mermaid
flowchart LR
  CLI["Local Import CLI<br/>(@patchwork/import-cli)"] -->|Bounded POSIX files| API["Fastify API<br/>(@patchwork/api)"]
  UI["React + Cytoscape.js UI<br/>(@patchwork/web)"] -->|REST /api/v1| API
  API -->|Parameterized SQL| DB[("PostgreSQL 16<br/>(@patchwork/db)")]
  Worker["Leased Index Worker<br/>(@patchwork/indexer)"] -->|FOR UPDATE SKIP LOCKED| DB
  Worker -->|TS Compiler AST Parse| Graph["Static Graph & Issues"]
  Graph --> DB
```

## Components
| Component | Package | Responsibility |
|---|---|---|
| **Import CLI** | `apps/import-cli` | Walks an explicit local directory without following symlinks, rejects credential files, enforces size/count limits, and uploads to loopback API only. |
| **API Server** | `apps/api` | Validates requests, computes SHA-256 snapshot hashes, queues index jobs, serves bounded graph queries, computes reverse-BFS impact, and formats text/JSON exports. |
| **Index Worker** | `apps/indexer` | Claims queued or expired-lease jobs, parses JS/TS ASTs via `typescript` (`ts.createSourceFile`), discovers tests, resolves relative/alias imports, and deletes transient staged source bytes on completion. |
| **Database Layer** | `packages/db` | Manages PostgreSQL migrations (`001_initial.sql`, `002_staging_and_leasing.sql`), immutability triggers on terminal snapshots, and parameterized queries. |
| **Shared Contracts** | `packages/contracts` | Defines edge/state vocabularies, path/NFC validation, SHA-256 hashing, import limits, and `AppError` classes. |
| **Web Explorer** | `apps/web` | React + Vite frontend with Cytoscape.js (`GraphExplorer`), node/edge inspectors, impact explanation paths, accessible tables, and export preview. |

## PostgreSQL Schema
- `repositories`: repository metadata (no absolute local paths persisted).
- `snapshots`: immutable content-hashed snapshots (`queued | running | completed | partial | failed`), unique on `(repository_id, content_hash, parser_version)`.
- `indexed_files`: normalized relative POSIX paths, language (`js | ts`), byte count, `is_test`, `parse_state`.
- `graph_edges`: directed `imports` and `test_imports` edges with `direct_static` / `incomplete_context` confidence and AST `evidence_line` / `evidence_column`.
- `index_jobs`: leased job queue with `attempt` count, `lease_until` timestamp, and restart recovery.
- `parse_issues`: sanitized `SYNTAX_ERROR`, `DYNAMIC_IMPORT`, `DYNAMIC_REQUIRE`, and `UNRESOLVED_IMPORT` diagnostics.
- `snapshot_staging_files`: transient source bytes cleared automatically once a job reaches a terminal state.
