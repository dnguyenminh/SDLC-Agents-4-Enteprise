import * as fs from 'fs';

const filePath = 'extension/src/services/__tests__/ProviderConfigService.test.ts';
const content = fs.readFileSync(filePath, 'utf8');

console.log("Before:");
console.log(JSON.stringify(content.substring(0, 300)));

// Remove the vitest import since globals: true should provide them
const newContent = content.replace(
  'import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";\r\n',
  ''
);

console.log("After:");
console.log(JSON.stringify(newContent.substring(0, 300)));

fs.writeFileSync(filePath, newContent);
console.log('Done');