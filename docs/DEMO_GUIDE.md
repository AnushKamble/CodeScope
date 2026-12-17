# Demo Guide

## Option A: Self-Contained Offline Demo (No Docker Required)
1. Install and build:
   ```bash
   pnpm install
   pnpm build
   ```
2. Start the offline demo server (Fastify API on `127.0.0.1:3001` + Vite preview on `127.0.0.1:4173` preloaded with `packages/fixtures/sample-repo`):
   ```bash
   pnpm demo
   ```
3. Open `http://127.0.0.1:4173`.
4. Explore the **Interactive Dependency & Impact Graph**:
   - Search `pricing.js` and click `src/pricing.js` to inspect its incoming/outgoing dependencies.
   - In **Impact Explorer**, check `src/math.js` and click **Analyze Impact (1)**.
   - Click `tests/checkout.test.js` in **Impact & Explanation Paths** to highlight the exact `src/math.js -> src/pricing.js -> src/checkout.ts -> tests/checkout.test.js` path.
   - Click **Preview Export** to inspect the advisory test plan.

## Option B: Full PostgreSQL + CLI + Worker Stack
1. Start PostgreSQL (`POSTGRES_PORT=55432` if `5432` is reserved on Windows):
   ```bash
   docker compose up -d postgres --wait
   pnpm migrate
   ```
2. Start the API and indexer worker in separate terminals:
   ```bash
   pnpm --filter @patchwork/api start
   pnpm --filter @patchwork/indexer start
   ```
3. Import a local repository via CLI:
   ```bash
   pnpm --filter @patchwork/import-cli start -- --path packages/fixtures/sample-repo --name sample-repo
   ```
4. Start the web UI (`pnpm dev:web`) and open `http://127.0.0.1:5173`.
