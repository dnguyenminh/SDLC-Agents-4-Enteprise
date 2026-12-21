import * as fs from 'fs';

const filePath = 'extension/vitest.config.ts';
const content = fs.readFileSync(filePath, 'utf8');

// Replace __dirname with import.meta.dirname
const newContent = content.replace(
  'path.resolve(__dirname, "src/test/mocks/vscode.ts")',
  'path.resolve(import.meta.dirname, "src/test/mocks/vscode.ts")'
).replace(
  'path.resolve(__dirname, "src/test/svelte-shim/runtime")',
  'path.resolve(import.meta.dirname, "src/test/svelte-shim/runtime")'
).replace(
  'path.resolve(__dirname, "src/test/svelte-shim/compiler")',
  'path.resolve(import.meta.dirname, "src/test/svelte-shim/compiler")'
);

fs.writeFileSync(filePath, newContent);
console.log('Done');