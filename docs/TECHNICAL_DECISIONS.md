# Technical Decisions

1. **TypeScript Compiler API (`ts.createSourceFile`) without Code Execution:**
   Uses `typescript@^5.8.3` purely as an in-memory syntax parser inside `apps/indexer`. No `ts.createProgram` filesystem crawling, no `eval`, and no package script execution.
2. **ESM JavaScript Implementation:**
   All workspace apps and packages are implemented in ESM JavaScript (`"type": "module"`), while analyzing both `.js`/`.jsx`/`.mjs`/`.cjs` and `.ts`/`.tsx`/`.mts`/`.cts` target repositories.
3. **PostgreSQL Relational Graph + Immutability Triggers:**
   Stores `indexed_files` and `graph_edges` in PostgreSQL rather than adding a separate graph database (e.g., Neo4j). Database triggers prevent mutating terminal snapshots or their child rows, and `snapshot_staging_files` are deleted as soon as indexing finishes.
4. **Leased Job Queue in PostgreSQL:**
   Uses `FOR UPDATE SKIP LOCKED` with `lease_until` timestamps so crashed workers recover cleanly without introducing Redis or Kafka.
5. **Cytoscape.js via Direct React `useRef` / `useEffect` Lifecycle:**
   Avoids wrapper libraries; initializes one Cytoscape instance per mount, batches element/class updates with `cy.batch()`, and destroys listeners/instances on unmount.
6. **Advisory-Only Semantics:**
   Static analysis cannot observe dynamic runtime dispatch; unsupported constructs and syntax errors are surfaced explicitly, and unselected tests are never labeled safe to skip.
