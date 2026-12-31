'use strict';
// "margile check": what is wrong in the board, without changing anything.
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');
const { git } = require('./history');
const { strayStatuses } = require('./update');
const { takenCodes } = require('./users');

/** What the user wrote, each line at its place: the front matter, blocks of margile, code and comments are blank. */
const written = (text) => [/^---\n[\s\S]*?\n---\n/, B.NAV, B.LIST, new RegExp(P.CODE, 'g'), /<!--[\s\S]*?-->/g]
  .reduce((left, pattern) => left.replace(pattern, (part) => part.replace(/[^\n]/g, '')), text);

/** The links of a file that lead nowhere: [{ line, target, repairable }]. Web addresses are not visited. */
function brokenLinks(board, file, { items, epics }, roots) {
  const text = written(fs.readFileSync(path.join(board, file.path), 'utf8'));
  return [...text.matchAll(P.LINK)].flatMap((m) => {
    const target = m[1].replace(/^<|>$/g, '');
    const [plain] = target.split(/[?#]/);
    // "\" is an escape, and "//" a web address
    if (!plain || /^(?:[a-z][a-z0-9+.-]*:|\/\/)|\\/i.test(plain)) return [];
    let decoded = plain;
    try { decoded = B.nfc(decodeURIComponent(plain)); } catch { /* a lone "%" is part of the name */ }
    const folders = plain.startsWith('/') ? roots : [path.join(board, path.posix.dirname(file.path))];
    if (folders.some((f) => [decoded, plain].some((p) => fs.existsSync(path.join(f, p))))) return [];
    return [{ line: text.slice(0, m.index).split('\n').length, target,
      repairable: !plain.startsWith('/') && /\.md$/i.test(decoded) && items.has(B.parseName(decoded, epics).name) }];
  });
}

/** Prints every problem; returns 1 if there are errors. */
function check(board, log = console.log) {
  const data = B.load(board);
  const items = [...data.items.values()];
  const errors = [...data.errors, ...strayStatuses(data), ...takenCodes(board, data)];
  // an empty file has just been created: margile leaves it alone too
  const filled = items.filter((i) => i.text.trim());
  // "/docs/x.md" starts from the folder open in VS Code, or from the repository on GitHub
  const roots = [path.dirname(board), git(board, 'rev-parse', '--show-toplevel')?.trim()].filter(Boolean);
  const late = new Set(filled.filter((i) => B.lastStatus(i.text) !== i.status || B.lastSprint(i.text) !== i.sprint));
  for (const file of [...items, ...data.pages]) {
    // an item without a header is new; one that has just moved may not be in its final folder yet
    if (late.has(file) && B.lastStatus(file.text)) continue;
    for (const { line, target, repairable } of brokenLinks(board, file, data, roots)) {
      if (repairable) late.add(file);
      else errors.push(`${file.rel}:${line}: broken link to ${target}`);
    }
  }
  if (late.size) {
    errors.push(`${late.size} file${late.size > 1 ? 's are' : ' is'} not up to date, such as ${[...late][0].rel}: `
      + 'run "margile update", then check again');
  }
  for (const error of errors) log(`ERROR  ${error}`);
  for (const warning of data.warnings) log(`WARNING  ${warning}`);
  log(`${items.length} items checked, ${errors.length} errors, ${data.warnings.length} warnings`);
  return errors.length ? 1 : 0;
}

module.exports = { check };
