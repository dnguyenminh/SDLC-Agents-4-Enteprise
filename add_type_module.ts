import * as fs from 'fs';

const filePath = 'extension/package.json';
const content = fs.readFileSync(filePath, 'utf8');

// Add "type": "module" after "license": "MIT",
const newContent = content.replace(
  '"license": "MIT",',
  '"license": "MIT",\n  "type": "module",'
);

fs.writeFileSync(filePath, newContent);
console.log('Done');