import * as fs from 'fs';

const filePath = 'extension/vitest.config.ts';
const content = fs.readFileSync(filePath, 'utf8');

console.log("Before:");
console.log(content.substring(2000, 2200));

// Replace globals: false with globals: true and add setupFiles
const newContent = content.replace(
  '    globals: false,\n    environment: "node",',
  '    globals: true,\n    environment: "node",\n    setupFiles: ["./src/test/setup.ts"],'
);

console.log("After:");
console.log(newContent.substring(2000, 2200));

fs.writeFileSync(filePath, newContent);
console.log('Done');