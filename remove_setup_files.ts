import * as fs from 'fs';

const filePath = 'extension/vitest.config.ts';
const content = fs.readFileSync(filePath, 'utf8');

// Remove setupFiles line
const newContent = content.replace(
  'globals: true,\r\n    environment: "node",\r\n    setupFiles: ["./src/test/setup.ts"],\r\n    // Run test',
  'globals: true,\r\n    environment: "node",\r\n    // Run test'
);

fs.writeFileSync(filePath, newContent);
console.log('Done');