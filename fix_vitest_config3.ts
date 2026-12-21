import * as fs from 'fs';

const filePath = 'extension/vitest.config.ts';
const content = fs.readFileSync(filePath, 'utf8');

console.log("Before (with escapes):");
console.log(JSON.stringify(content.substring(2000, 2200)));

// Replace globals: false with globals: true and add setupFiles
const newContent = content.replace(
  'globals: false,\r\n    environment: "node",',
  'globals: true,\r\n    environment: "node",\r\n    setupFiles: ["./src/test/setup.ts"],'
);

console.log("After (with escapes):");
console.log(JSON.stringify(newContent.substring(2000, 2200)));

fs.writeFileSync(filePath, newContent);
console.log('Done');