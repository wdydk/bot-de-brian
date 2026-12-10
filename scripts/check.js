'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const files = ['index.js', ...['src', 'web'].flatMap(dir => fs.readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.js'))
    .map(entry => path.relative(root, path.join(entry.parentPath, entry.name))))];
for (const file of files) new vm.Script(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
console.log(`Sintaxis correcta: ${files.length} archivos.`);
