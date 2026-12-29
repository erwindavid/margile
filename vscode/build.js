'use strict';
// Before the extension is packaged or tried: it holds the code of margile, so that the command need not be installed.
const fs = require('node:fs');
const path = require('node:path');

const target = path.join(__dirname, 'margile');
fs.rmSync(target, { recursive: true, force: true });
const filter = (file) => !/^(\._|\.DS_Store)/.test(path.basename(file));
fs.cpSync(path.join(__dirname, '..', 'lib'), path.join(target, 'lib'), { recursive: true, filter });
fs.cpSync(path.join(__dirname, '..', 'example', 'board'), path.join(target, 'example', 'board'),
  { recursive: true, filter: (file) => filter(file) && path.basename(file) !== 'history.md' });
fs.mkdirSync(path.join(target, 'templates'));
fs.copyFileSync(path.join(__dirname, '..', 'templates', 'settings.json'), path.join(target, 'templates', 'settings.json'));
