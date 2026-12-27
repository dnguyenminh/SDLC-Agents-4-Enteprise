import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';

const result = await build({
  entryPoints: ['src/chat/engine/ps-command-patterns.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
});

writeFileSync('.tmp-ps-logic.mjs', result.outputFiles[0].text);
console.log('BUNDLE_OK');
