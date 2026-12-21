import * as fs from 'fs';

const filePath = 'extension/vitest.config.ts';
const content = fs.readFileSync(filePath, 'utf8');

// Replace globals: false with globals: true and add setupFiles
const newContent = content.replace(
  'globals: false,\n    environment: "node",',
  'globals: true,\n    environment: "node",\n    setupFiles: ["./src/test/setup.ts"],'
);

fs.writeFileSync(filePath, newContent);
console.log('Done');