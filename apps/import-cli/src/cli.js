import { IMPORT_LIMITS } from '@patchwork/contracts';

export function getCliInfo() {
  return {
    service: 'patchwork-import-cli',
    limits: IMPORT_LIMITS
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(getCliInfo()));
}
