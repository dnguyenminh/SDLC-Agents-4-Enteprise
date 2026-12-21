import * as fs from 'fs';

const filePath = 'extension/src/services/__tests__/path-resolver.test.ts';
const content = fs.readFileSync(filePath, 'utf8');

// Remove the vitest import since globals: true should provide them
const newContent = content.replace(
  'import { describe, it, expect } from "vitest";\n',
  ''
);

fs.writeFileSync(filePath, newContent);
console.log('Done');