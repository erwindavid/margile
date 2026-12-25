'use strict';
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');
const { update, watch } = require('./update');
const { readUser, lookup } = require('./users');

const USAGE = `Usage:
  margile init [folder]     install an empty board and the VS Code settings (default: current folder)
  margile watch [folder]    update the board on every save or move
  margile update [folder]   update the board once
  margile assign "<item>"... @<user>...
                            assign items to users; an epic, a sprint or a status stands for all
                            its items, and a user is a code or a full name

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

/** The epics, sprints and statuses with this name, code or title, each with its items. */
function groups(data, name) {
  const same = (...names) => names.some((n) => n.toLowerCase() === name.toLowerCase());
  const items = [...data.items.values()];
  // who did a finished item does not change when the rest of its epic or sprint is given to someone else
  const left = items.filter((i) => !data.done.has(i.status));
  const pages = (folder) => data.pages.filter((p) => p.kind === folder).map((p) => p.name);
  const named = (folder, names, of) => [...new Set(names)].filter(Boolean)
    .filter((n) => same(n, P.titleOf(data, folder, n))).map((n) => ({ kind: of, name: n }));
  return [
    ...named(B.EPICS, [...pages(B.EPICS), ...items.map((i) => i.epic)], 'epic'),
    ...named(B.SPRINTS, [...pages(B.SPRINTS), ...data.folders], 'sprint'),
    ...data.statuses.filter((s) => same(s, B.label(s), P.titleOf(data, B.STATUS, s))).map((s) => ({ kind: 'status', name: s })),
  ].map((g) => ({ ...g, items: (g.kind === 'status' ? items : left).filter((i) => i[g.kind] === g.name) }));
}

/** Replaces the users of some items, in their headers. All or nothing. */
function assignItems(board, titles, refs) {
  const data = B.load(board);
  const users = data.pages.filter((p) => p.kind === B.USERS).map(readUser);
  const fail = (message) => {
    console.log(`ERROR  ${message}`);
    return 1;
  };

  const codes = [];
  for (const ref of refs.map((r) => B.nfc(r.trim().replace(/^@/, '')))) {
    const user = lookup(users, ref);
    if (!user) {
      const known = users.map((u) => `${u.name} (${u.title})`).join(', ') || 'none yet';
      return fail(`unknown user "${ref}". Known: ${known}. To add one, create ${B.USERS}/<name>.md`);
    }
    codes.push(user.name);
  }

  // the file name as seen in the explorer ("HOM Move out"), or the title alone ("Move out")
  const low = (s) => s.toLowerCase();
  const items = [...data.items.values()];
  const assigned = new Map();
  for (const title of titles.map(B.nfc)) {
    const asked = B.parseName(title);
    const item = items.find((i) => low(i.name) === low(title))
      || items.find((i) => low(i.name) === low(asked.name) && low(i.epic) === low(asked.epic));
    const found = item ? [] : groups(data, title);
    if (!item && !found.length) return fail(`no item, epic, sprint or status is named "${title}"`);
    if (found.length > 1) return fail(`"${title}" names several things: ${found.map((g) => `${g.kind} ${g.name}`).join(', ')}`);
    const chosen = item ? [item] : found[0].items;
    if (!chosen.length) return fail(`${found[0].kind} "${found[0].name}" has no item ${found[0].kind === 'status' ? '' : 'left '}to assign`);
    for (const one of chosen) {
      if (one.duplicate) return fail(`several items are named "${one.name}": rename one of them first`);
      assigned.set(one.name, codes);
    }
  }

  for (const name of assigned.keys()) console.log(`${name}: ${codes.map((c) => `@${c}`).join(' ')}`);
  return update(board, console.log, assigned);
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
