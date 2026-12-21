import * as fs from 'fs';

const filePath = 'extension/vitest.config.ts';
const content = fs.readFileSync(filePath, 'utf8');

const idx = content.indexOf('globals: false');
console.log("Index:", idx);
console.log("Context:", JSON.stringify(content.substring(idx - 50, idx + 50)));