'use strict';
// Margile exists in JavaScript and in Python. With this file, the tests run on the Python version:
//   MARGILE_PYTHON=python3 npm test
// and at every step, the JavaScript version does the same work on the same board: what both print and write must be identical.
const { spawnSync } = require('node:child_process');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const js = { ...require('../lib/board'), ...require('../lib/history'), ...require('../lib/update'), ...require('../lib/cli'), ...require('../lib/next'), ...require('../lib/ask') };

const PYTHON = process.env.MARGILE_PYTHON;

function python(name, ...args) {
  const { stdout, stderr, status } = spawnSync(PYTHON, [path.join(__dirname, 'compare.py')],
    { input: JSON.stringify([name, args]), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (status) throw new Error(`Python: ${name}\n${stderr}`);
  return JSON.parse(stdout);
}

/** The files and folders under a folder, but those of git: { path: content, or null for a folder }. */
function read(root, dir = '', out = {}) {
  if (!fs.existsSync(path.join(root, dir))) return out;
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out[rel] = null;
      read(root, rel, out);
    } else out[rel] = fs.readFileSync(path.join(root, rel), 'latin1');
  }
  return out;
}

/** Puts back what was there; what did not change is not touched. */
function restore(root, before) {
  const now = read(root);
  for (const rel of Object.keys(now).reverse()) {
    if (!(rel in before)) fs.rmSync(path.join(root, rel), { recursive: true, force: true });
  }
  for (const [rel, content] of Object.entries(before)) {
    if (now[rel] === content) continue;
    if (content === null) fs.mkdirSync(path.join(root, rel), { recursive: true });
    else fs.writeFileSync(path.join(root, rel), content, 'latin1');
  }
}

// the two versions may run on both sides of a minute
const minute = (days = 0) => new Date(Date.now() - days).toLocaleString('sv-SE').slice(0, 16);
const steady = (value) => JSON.parse(JSON.stringify(value).replaceAll(minute(60000), minute()));

/** Runs a command in both versions, from the same files, and keeps those of Python. Returns [result, lines]. */
function both(root, name, run, ...args) {
  const before = read(root);
  const said = [];
  const { log } = console;
  console.log = (line) => said.push(line);
  let result;
  try { result = run(); } finally { console.log = log; }
  const wanted = { result, said, files: read(root) };
  restore(root, before);
  const [found, lines] = python(name, ...args);
  assert.deepStrictEqual(steady({ result: found ?? undefined, said: lines, files: read(root) }), steady(wanted), `Python and JavaScript differ: ${name}`);
  return [result, lines];
}

/** The temporary folder of a test. */
const folderOf = (...paths) => paths.map((p) => path.resolve(p).match(/^.*?margile-[^\\/]+/)?.[0]).find(Boolean) || process.cwd();
const same = (name, ...args) => {
  const [found] = python(name, ...args);
  return found ?? undefined;
};

module.exports = {
  command: [PYTHON, '-m', 'margile'],
  environment: { ...process.env, PYTHONPATH: __dirname },
  main(args) {
    const [code, lines] = both(folderOf(...args.slice(1), '.'), 'main', () => js.main(args), args);
    for (const line of lines) console.log(line);
    return code;
  },
  update(board, log) {
    const root = path.resolve(board);
    const [code, lines] = both(folderOf(root), 'update', () => js.update(root), root);
    lines.forEach((line) => log(line));
    return code;
  },
  renameStatus: (board, ...args) => both(folderOf(board), 'renameStatus', () => js.renameStatus(board, ...args), path.resolve(board), ...args)[0],
  reminder(board, log) {
    let told = [];
    return () => {
      const [names, lines] = python('remind', path.resolve(board), told);
      told = names;
      lines.forEach((line) => log(line));
    };
  },
  asker(board, log) {
    const root = path.resolve(board);
    const state = { answered: [], explained: [], asked: '', review: null, prompt: null, undo: [] };
    const call = (method) => (...args) => {
      const wanted = JSON.parse(JSON.stringify(state));
      const [, lines] = both(root, 'ask', () => { js.asker(root, console.log, wanted, (line) => js.main(line, root))[method](...args); return wanted; },
        root, JSON.parse(JSON.stringify(state)), method, ...args);
      Object.assign(state, wanted);
      lines.forEach((line) => log(line));
    };
    return { state, ...Object.fromEntries(['look', 'review', 'stop', 'answer', 'write', 'undo', 'command'].map((m) => [m, call(m)])) };
  },
  typed: (line) => same('typed', line) ?? null,
  week: js.week,
  events: (sides) => same('events', sides),
  cited: (message, items) => same('cited', message, items),
  commitUrl: (remote) => same('commitUrl', remote, 'abc') && ((hash) => same('commitUrl', remote, hash)),
  parseName: (file, epics = []) => same('parseName', file, epics),
};
