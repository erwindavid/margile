'use strict';
// Before the Python package is built: it holds the same files as the npm package, so that both have the same content.
//   node python/build.js && python3 -m build python
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const target = path.join(__dirname, 'margile', 'node');
const run = (command) => execSync(command, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// the example is taken as it is on the disk, where a demo may have left items
let changed = '';
try { changed = run('git status --porcelain -uall -- example/board'); } catch { /* a copy without git */ }
changed = changed.split('\n').filter((l) => l && !l.endsWith('example/board/history.md'));
if (changed.length) {
  console.error(`ERROR  the example is not as committed:\n${changed.join('\n')}`);
  process.exit(1);
}

fs.rmSync(target, { recursive: true, force: true });
fs.rmSync(path.join(__dirname, 'dist'), { recursive: true, force: true });
const [{ files, version }] = JSON.parse(run('npm pack --dry-run --json --ignore-scripts'));
for (const { path: file } of files) {
  if (/(^|\/)(\._|\.DS_Store)/.test(file)) continue;
  fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
  fs.copyFileSync(path.join(root, file), path.join(target, file));
}
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(__dirname, 'LICENSE'));
console.log(`margile ${version}: ${files.length} files ready for the Python package`);
