const { copyFileSync, mkdirSync } = require('node:fs');
const path = require('node:path');
const source = path.join(__dirname, '..');
const target = path.join(source, 'dist');
mkdirSync(target, { recursive: true });
for (const name of ['index.html', 'style.css']) copyFileSync(path.join(source, 'src', name), path.join(target, name));
