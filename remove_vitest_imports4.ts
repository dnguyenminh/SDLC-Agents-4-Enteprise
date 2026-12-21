import * as fs from 'fs';

const filePath = 'extension/src/services/__tests__/ProviderConfigService.test.ts';
const content = fs.readFileSync(filePath, 'utf8');

console.log("Before (first 500 chars):");
console.log(JSON.stringify(content.substring(0, 500)));

// Remove the vitest import since globals: true should provide them - check if it's already removed
const idx = content.indexOf('import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";');
console.log("Index of vitest import:", idx);

if (idx >= 0) {
  const newContent = content.replace(
    'import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";\r\n',
    ''
  );
  fs.writeFileSync(filePath, newContent);
  console.log('Removed vitest import');
} else {
  console.log('Vitest import already removed');
}
console.log('Done');