'use strict';
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const { update, watch } = require('./update');
const { readUser, lookup } = require('./users');

const USAGE = `Usage:
  margile init [folder]     install an empty board and the VS Code settings (default: current folder)
  margile watch [folder]    update the board on every save or move
  margile update [folder]   update the board once
  margile assign "<item>"... @<user>...
                            assign items by renaming their files; a user is a code or a full name

The board is looked for in the folder (or the current one) and its parents.`;

/** Never overwrites a file. */
function init(project) {
  const board = path.join(project, 'board');
  if (fs.existsSync(board) && fs.readdirSync(board).length) {
    console.log(`ERROR  ${board} is not empty: nothing was changed`);
    return 1;
  }
  for (const status of B.DEFAULT_STATUSES) {
    // git ignores empty folders: a placeholder keeps them in a clone
    fs.mkdirSync(path.join(board, status), { recursive: true });
    fs.writeFileSync(path.join(board, status, '.gitkeep'), '');
  }
  fs.writeFileSync(path.join(board, '.gitignore'), '# Generated views\n' + B.MENU.map(([, p]) => `/${p}\n`).join(''));
  fs.mkdirSync(path.join(project, '.vscode'), { recursive: true });
  for (const name of ['settings.json', 'tasks.json']) {
    const template = path.join(__dirname, '..', 'templates', name);
    const target = path.join(project, '.vscode', name);
    if (fs.existsSync(target)) console.log(`TO DO  ${target} already exists: merge ${template} into it`);
    else fs.copyFileSync(template, target);
  }
  return update(board);
}

/** Renames the items' files: their "@..." words become the ones asked for. All or nothing. */
function assignItems(board, titles, refs) {
  const data = B.load(board);
  const users = data.pages.filter((p) => p.kind === B.USERS).map(readUser);
  const fail = (message) => {
    console.log(`ERROR  ${message}`);
    return 1;
  };

  const mentions = [];
  for (const ref of refs.map((r) => B.nfc(r.trim().replace(/^@/, '')))) {
    const user = lookup(users, ref);
    if (!user) {
      const known = users.map((u) => `${u.name} (${u.title})`).join(', ') || 'none yet';
      return fail(`unknown user "${ref}". Known: ${known}. To add one, create ${B.USERS}/<name>.md`);
    }
    mentions.push(`@${user.name}`);
  }

  // the file name as seen in the explorer ("HOM Move out"), or the title alone ("Move out")
  const low = (s) => s.toLowerCase();
  const items = [...data.items.values()];
  const renames = new Map();
  for (const title of titles.map(B.nfc)) {
    const asked = B.parseName(title);
    const item = items.find((i) => low(i.name) === low(title))
      || items.find((i) => low(i.name) === low(asked.name) && low(i.epic) === low(asked.epic));
    if (!item) return fail(`no item is named "${title}"`);
    const stem = path.posix.basename(item.rel).replace(/\.md$/i, '').replace(B.MENTION, '').replace(/\s+/g, ' ').trim();
    const target = path.posix.join(path.posix.dirname(item.rel), `${stem} ${mentions.join(' ')}.md`);
    // a change of case only is the same file on macOS and Windows
    if (low(target) !== low(item.rel) && fs.existsSync(path.join(board, target))) return fail(`${target} already exists`);
    renames.set(item, target);
  }

  for (const [item, target] of renames) {
    if (target !== item.rel) fs.renameSync(path.join(board, item.path), path.join(board, target));
    console.log(`${item.name}: ${mentions.join(' ')}`);
  }
  return update(board);
}

/** The board of a folder or of its closest parent: a "board" subfolder, or the folder itself. */
function findBoard(from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    // never treat an ordinary folder as a board: its Markdown files would be rewritten
    const found = [path.join(dir, 'board'), dir]
      .find((d) => ['boards.md', 'board.md', B.EPICS, B.SPRINTS].some((s) => fs.existsSync(path.join(d, s))));
    if (found || dir === path.dirname(dir)) return found;
  }
}

function main([command, ...args]) {
  const assigning = command === 'assign';
  // the words starting with "@" are people, the others items
  const titles = assigning ? args.filter((a) => !a.startsWith('@')) : [];
  const users = assigning ? args.filter((a) => a.startsWith('@')) : [];
  const [folder = '.', ...extra] = assigning ? [] : args;
  if (!['init', 'watch', 'update', 'assign'].includes(command) || extra.length || (assigning && (!titles.length || !users.length))) {
    console.log(USAGE);
    return command === '--help' ? 0 : 2;
  }
  const project = path.resolve(folder);
  if (command === 'init') return init(project);
  // a mistyped path must not end up on a parent's board
  if (!fs.existsSync(project)) {
    console.log(`ERROR  no such folder: ${project}`);
    return 1;
  }
  const board = findBoard(project);
  if (!board) {
    console.log(`ERROR  no board found in ${project} or above: run "margile init" first`);
    return 1;
  }
  if (assigning) return assignItems(board, titles, users);
  if (command === 'update') return update(board);
  console.log(`Watching ${board}`);
  watch(board);
  return 0;
}

module.exports = { main };
