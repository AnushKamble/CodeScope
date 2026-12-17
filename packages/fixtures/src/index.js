import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const FIXTURES_DIR = path.resolve(__dirname, '..');
export const SAMPLE_REPO_DIR = path.join(FIXTURES_DIR, 'sample-repo');
