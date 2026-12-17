import { PARSER_VERSION } from '@patchwork/contracts';

export function getWorkerInfo() {
  return {
    service: 'patchwork-indexer',
    parserVersion: PARSER_VERSION,
    status: 'ready'
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(getWorkerInfo()));
}
