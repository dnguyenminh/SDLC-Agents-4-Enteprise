import * as fs from 'fs';

const filePath = 'extension/vitest.config.ts';
const content = fs.readFileSync(filePath, 'utf8');

const idx = content.indexOf('globals');
console.log("Index:", idx);
if (idx >= 0) {
  console.log("Context:", JSON.stringify(content.substring(idx - 50, idx + 100)));
}