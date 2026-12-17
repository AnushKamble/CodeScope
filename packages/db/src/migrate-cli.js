import { createPool } from './pool.js';
import { runMigrations } from './migrate.js';

const pool = createPool();
try {
  const applied = await runMigrations(pool);
  console.log(JSON.stringify({ applied }));
} finally {
  await pool.end();
}
