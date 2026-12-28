'use strict';
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');
const { update, watch } = require('./update');
const { check } = require('./check');
const { next } = require('./next');
const { guide, POINTER } = require('./guide');
const { readUser, known } = require('./users');

const USAGE = `Usage:
  margile init [folder]     install an empty board and the VS Code settings (default: current folder)
  margile example [folder]  create a folder with an example board, to try Margile (default: margile-example)
  margile watch [folder]    update the board on every save or move
  margile update [folder]   update the board once
  margile check [folder]    show what is wrong: titles used twice, misplaced files, broken links; nothing is changed
  margile next [@<user>]    show what waits for you, or for this user: items to review, already started, to start;
                            with a user, also the text of the item to work on now; nothing is changed
  margile guide [folder]    show the rules of the board for an AI assistant
  margile assign "<item>"... @<user>...
                            assign items to users, or to @nobody; an epic, a sprint or a status
                            stands for all its items, and a user is a code or a full name
  margile move "<item>"... "<destination>"
                            move items, named as above, to a status, a sprint or "status/sprint":
                            a status keeps the sprint, a sprint keeps the status, and only
                            "status/sprint" creates a sprint

With assign and move, naming an epic or a sprint skips its finished items (Done, Dropped).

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
  fs.mkdirSync(path.join(board, B.USERS));
  fs.writeFileSync(path.join(board, B.USERS, '.gitkeep'), '');
  fs.writeFileSync(path.join(board, '.gitignore'), '# Generated views\n' + B.MENU.map(([, p]) => `/${p}\n`).join(''));
  editorSettings(project);
  assistantFiles(project);
  return update(board);
}

/** The VS Code settings, unless the project has its own. */
function editorSettings(project) {
  fs.mkdirSync(path.join(project, '.vscode'), { recursive: true });
  for (const name of ['settings.json', 'tasks.json']) {
    const template = path.join(__dirname, '..', 'templates', name);
    const target = path.join(project, '.vscode', name);
    if (fs.existsSync(target)) console.log(`TO DO  ${target} already exists: merge ${template} into it`);
    else fs.copyFileSync(template, target);
  }
}

/** The line that leads an AI assistant to "margile guide", unless the project has its own instructions. */
function assistantFiles(project) {
  const [agents, claude] = ['AGENTS.md', 'CLAUDE.md'].map((name) => path.join(project, name));
  const present = [agents, claude].filter((f) => fs.existsSync(f));
  if (!present.length) {
    fs.writeFileSync(agents, `${POINTER}\n`);
    // Claude Code reads CLAUDE.md, where this line includes the other file
    fs.writeFileSync(claude, '@AGENTS.md\n');
  } else if (!present.some((f) => fs.readFileSync(f, 'utf8').includes('margile guide'))) {
    console.log(`TO DO  for your AI assistant, add this line to ${present[0]}:\n\n  ${POINTER}\n`);
  }
}

/** A copy of the example, always in a folder of its own: its items must not mix with those of a project. */
function example(project) {
  if (fs.existsSync(project) && (!fs.statSync(project).isDirectory() || fs.readdirSync(project).length)) {
    console.log(`ERROR  ${project} already exists: nothing was changed`);
    return 1;
  }
  const board = path.join(project, 'board');
  // the history is the one of the folder's own git repository
  fs.cpSync(path.join(__dirname, '..', 'example', 'board'), board, { recursive: true,
    filter: (file) => !['history.md', '.DS_Store'].includes(path.basename(file)) });
  editorSettings(project);
  const status = update(board);
  console.log(`
The example is in ${project}

  1. Open this folder in VS Code, then right-click board/boards.md and choose "Open Preview"
  2. In its terminal, run: margile watch (or: npx margile watch)
  3. Drag a file to another status folder: the board follows

When you are done, delete the folder.`);
  return status;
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
  ].map((g) => {
    const all = items.filter((i) => i[g.kind] === g.name);
    const taken = g.kind === 'status' ? all : all.filter((i) => left.includes(i));
    return { ...g, items: taken, skipped: all.filter((i) => !taken.includes(i)) };
  });
}

/**
 * The items meant by these names: a file name, a title, or a group. Throws when one is not clear.
 * "skipped" are the finished items of the epics and sprints named, unless named in another way.
 */
function choose(data, names) {
  const low = (s) => s.toLowerCase();
  const items = [...data.items.values()];
  const skipped = new Set();
  const chosen = new Set(names.map(B.nfc).flatMap((name) => {
    // the file name as seen in the explorer ("HOM Move out"), or the title alone ("Move out")
    const asked = B.parseName(name);
    const item = items.find((i) => low(i.name) === low(name))
      || items.find((i) => low(i.name) === low(asked.name) && low(i.epic) === low(asked.epic));
    const found = item ? [{ items: [item] }] : groups(data, name);
    if (!found.length) throw new Error(`no item, epic, sprint or status is named "${name}"`);
    if (found.length > 1) throw new Error(`"${name}" names several things: ${found.map((g) => `${g.kind} ${g.name}`).join(', ')}`);
    const [group] = found;
    if (!group.items.length) throw new Error(`${group.kind} "${group.name}" has no item ${group.kind === 'status' ? '' : 'left '}to take`);
    const twin = group.items.find((i) => i.duplicate);
    if (twin) throw new Error(`several items are named "${twin.name}": rename one of them first`);
    for (const i of group.skipped || []) skipped.add(i);
    return group.items;
  }));
  return { items: [...chosen], skipped: [...skipped].filter((i) => !chosen.has(i)) };
}

/** Says which finished items were left as they are. */
function reportSkipped(skipped) {
  for (const item of skipped) console.log(`${item.name}: skipped, already in ${B.label(item.status)}`);
}

/** Replaces the users of some items, in their headers. All or nothing. */
function assignItems(board, names, refs) {
  const data = B.load(board);
  const users = data.pages.filter((p) => p.kind === B.USERS).map(readUser);
  const asked = refs.map((r) => B.nfc(r.trim().replace(/^@/, '')));
  // a reserved word, never written in a file
  const nobody = asked.some((ref) => /^nobody$/i.test(ref));
  if (nobody && asked.length > 1) throw new Error('"@nobody" removes the users of an item: write it alone');
  const codes = nobody ? [] : asked.map((ref) => known(users, ref).name);
  const { items, skipped } = choose(data, names);
  for (const item of items) console.log(`${item.name}: ${codes.map((c) => `@${c}`).join(' ') || 'nobody'}`);
  reportSkipped(skipped);
  return update(board, console.log, new Map(items.map((i) => [i.name, codes])));
}

/** "Done", "Sprint 2" or "To Do/Sprint 2" -> a status, a sprint, or both. Only the last form creates a sprint. */
function destination(data, text) {
  const parts = B.nfc(text).split('/').map((p) => p.trim()).filter((p) => p && p !== '.');
  if (parts.length > 1 && parts[0].toLowerCase() === 'board') parts.shift(); // a path completed by the shell
  const find = (name, kinds) => groups(data, name).filter((g) => kinds.includes(g.kind));
  const [first, second] = parts;
  if (!first || parts.length > 2) throw new Error(`"${text}" is not a destination: write a status, a sprint or "status/sprint"`);
  const open = B.planning(data);
  const found = find(first, second ? ['status'] : ['status', 'sprint']);
  if (!found.length) {
    throw new Error(second ? `no status is named "${first}"`
      : `no status or sprint is named "${first}". To create a sprint, add the page "${B.SPRINTS}/${first}.md"`
        + (open ? `, or write "${B.label(open)}/${first}" to also move the items to ${B.label(open)}` : ''));
  }
  if (found.length > 1) throw new Error(`"${first}" names several things: ${found.map((g) => `${g.kind} ${g.name}`).join(', ')}`);
  if (!second) return { [found[0].kind]: found[0].name, open };
  const status = found[0].name;
  if (data.backlog.has(status)) throw new Error(`"${B.label(status)}" is a backlog: its items have no sprint`);
  if (/^\./.test(second)) throw new Error(`"${second}" cannot be the name of a sprint`);
  return { status, sprint: find(second, ['sprint'])[0]?.name || second };
}

/** Moves the files of some items, as dragging them would. All or nothing. */
function moveItems(board, names, to) {
  const data = B.load(board);
  const target = destination(data, to);
  const { items, skipped } = choose(data, names);
  const moves = items.map((item) => {
    // an item planned in a sprint leaves the backlog
    const status = target.status || (data.backlog.has(item.status) ? target.open : item.status);
    if (!status) throw new Error('no status has the type "open": name one, as in "status/sprint"');
    const sprint = data.backlog.has(status) ? '' : target.sprint || item.sprint;
    const rel = [status, sprint, path.posix.basename(item.rel)].filter(Boolean).join('/');
    if (rel !== item.rel && fs.existsSync(path.join(board, rel))) throw new Error(`${rel} already exists`);
    return { item, status, sprint, rel };
  });
  for (const { item, rel, ...after } of moves) {
    if (rel === item.rel) {
      console.log(`${item.name}: already in ${B.place(after)}`);
      continue;
    }
    fs.mkdirSync(path.dirname(path.join(board, rel)), { recursive: true });
    fs.renameSync(path.join(board, item.path), path.join(board, rel));
    console.log(`${item.name}: ${B.place(item)} → ${B.place(after)}`);
  }
  reportSkipped(skipped);
  return update(board, console.log, undefined, false); // the moves are already told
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
  const moving = command === 'move';
  const choosing = command === 'next';
  const [folder = command === 'example' ? 'margile-example' : '.', ...extra] = assigning || moving || choosing ? [] : args;
  if (!['init', 'example', 'watch', 'update', 'check', 'guide', 'next', 'assign', 'move'].includes(command) || extra.length
    || (choosing && (args.length > 1 || args.some((a) => !/^@./.test(a))))
    || (assigning && (!titles.length || !users.length)) || (moving && args.length < 2)) {
    console.log(USAGE);
    return command === '--help' ? 0 : 2;
  }
  const project = path.resolve(folder);
  if (command === 'init') return init(project);
  if (command === 'example') return example(project);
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
  if (assigning || moving || choosing) {
    try {
      if (choosing) return next(board, args[0] && B.nfc(args[0].slice(1).trim()));
      return assigning ? assignItems(board, titles, users) : moveItems(board, args.slice(0, -1), args.at(-1));
    } catch (e) {
      console.log(`ERROR  ${e.message}`);
      return 1;
    }
  }
  if (command === 'guide') return guide(board);
  if (command === 'check') return check(board);
  if (command === 'update') return update(board);
  console.log(`Watching ${board}`);
  watch(board);
  return 0;
}

module.exports = { main };
