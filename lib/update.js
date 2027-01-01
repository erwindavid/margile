'use strict';
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');
const history = require('./history');
const { assign } = require('./users');
const { paint } = require('./colors');
const settings = require('./settings');
const { advise } = require('./advice');
const { reminder } = require('./next');
const { hold } = require('./lock');
const { guideFile } = require('./guide');
const { listen } = require('./terminal');

function writeIfChanged(file, text) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return true;
}

const MOVES_MAX = 10;

/** The items that are not where their header says: [{ item, from }]. A status that is gone was renamed: nothing moved. */
const changes = (data) => [...data.items.values()]
  .map((item) => ({ item, from: { status: B.lastStatus(item.text), sprint: B.lastSprint(item.text) } }))
  .filter(({ item, from }) => data.statuses.includes(from.status)
    && (from.status !== item.status || from.sprint !== item.sprint));

/** Puts items back into their sprint folder; never overwrites a file. */
function tidy(board, data) {
  const moved = [];
  for (const item of data.items.values()) {
    // an empty file has just been created: leave it until it is written
    if (item.duplicate || !item.text.trim()) continue;
    if (!item.sprint && !data.backlog.has(item.status)) item.sprint = B.lastSprint(item.text);
    const wanted = [item.status, item.sprint, path.posix.basename(item.rel)].filter(Boolean).join('/');
    if (wanted === item.rel) continue;
    const target = path.join(board, wanted);
    if (fs.existsSync(target)) {
      data.errors.push(`${item.rel}: a file with the same name is already in ${path.posix.dirname(wanted)}`);
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(path.join(board, item.path), target);
    Object.assign(item, { rel: wanted, path: wanted });
    moved.push(item);
  }
  return moved;
}

/**
 * Removes the empty folders of the sprints whose items have just moved. The one to plan in is kept until the
 * sprint is over, and a status folder is never removed. A sprint without items keeps its folders: they may
 * have just been created.
 */
function dropFolders(board, data) {
  const items = [...data.items.values()];
  const changed = new Set(items.filter((i) => {
    const status = B.lastStatus(i.text);
    return status && (status !== i.status || B.lastSprint(i.text) !== i.sprint);
  }).flatMap((i) => [B.lastSprint(i.text), i.sprint]).filter(Boolean));
  for (const sprint of changed) {
    const here = items.filter((i) => i.sprint === sprint);
    if (!here.length) continue;
    const over = here.every((i) => data.done.has(i.status));
    for (const status of data.statuses) {
      const folder = path.join(board, status, sprint);
      if ((status === B.planning(data) && !over) || !fs.existsSync(folder)) continue;
      const files = fs.readdirSync(folder);
      // what macOS adds by itself does not count
      if (files.some((f) => f !== '.DS_Store' && !f.startsWith('._'))) continue;
      try {
        for (const f of files) fs.rmSync(path.join(folder, f), { force: true });
        fs.rmdirSync(folder);
      } catch {
        // in use, or a file has just arrived: it stays
      }
    }
  }
}

/** Takes the "@..." words of earlier versions out of the file names, once their users are known. */
function dropMentions(board, data) {
  const renamed = [];
  for (const item of data.items.values()) {
    if (item.duplicate || !item.text.trim()) continue;
    const wanted = path.posix.join(path.posix.dirname(item.rel), B.bareName(item.rel));
    if (wanted === item.rel) continue;
    if (fs.existsSync(path.join(board, wanted))) {
      data.errors.push(`${item.rel}: cannot be renamed, ${wanted} already exists`);
      continue;
    }
    fs.renameSync(path.join(board, item.path), path.join(board, wanted));
    Object.assign(item, { rel: wanted, path: wanted });
    renamed.push(item);
  }
  return renamed;
}

const statusTemplate = (name, type) => `# ${B.label(name)}\n\n## Settings\n\n- Type := ${type}`;
/** A status page whose folder is gone, but that holds a type or notes written by the user. */
const isStray = (data, p) => p.kind === B.STATUS && !data.statuses.includes(p.name)
  && p.text.replace(B.NAV, '').replace(B.LIST, '').trim() !== statusTemplate(p.name, 'open');
const strayStatuses = (data) => data.pages.filter((p) => isStray(data, p))
  .map((p) => `${p.rel}: no status folder has this name any more: report its type, then delete it`);

/** A page per status folder, holding its type. */
function statusPages(board, data) {
  const create = (name) => {
    const rel = P.pagePath(B.STATUS, name);
    const text = P.navigation(rel) + statusTemplate(name, B.guessType(name)) + '\n';
    writeIfChanged(path.join(board, rel), text);
    data.pages.push({ kind: B.STATUS, name, rel, path: rel, text });
  };
  // earlier versions put the number of the folder in the title
  for (const p of data.pages) {
    if (p.kind === B.STATUS) p.text = p.text.replace(`\n# ${p.name}\n`, `\n# ${B.label(p.name)}\n`);
  }
  data.errors.push(...strayStatuses(data));
  data.pages = data.pages.filter((p) => {
    if (p.kind !== B.STATUS || data.statuses.includes(p.name)) return true;
    // a type or notes written by the user are not thrown away
    if (isStray(data, p)) return true;
    fs.unlinkSync(path.join(board, p.path));
    return false;
  });
  for (const name of data.statuses) {
    if (!data.pages.some((p) => p.kind === B.STATUS && p.name === name)) create(name);
  }
}

/** A renamed status folder takes its page, and so its type, along. */
function renameStatus(board, before, after) {
  const gone = before.filter((s) => !after.includes(s));
  const added = after.filter((s) => !before.includes(s));
  if (gone.length !== 1 || added.length !== 1) return;
  const from = path.join(board, P.pagePath(B.STATUS, gone[0]));
  const to = path.join(board, P.pagePath(B.STATUS, added[0]));
  if (!fs.existsSync(from) || fs.existsSync(to)) return;
  const text = fs.readFileSync(from, 'utf8').split('\n')
    .map((l) => ([`# ${gone[0]}`, `# ${B.label(gone[0])}`].includes(l) ? `# ${B.label(added[0])}` : l)).join('\n');
  fs.renameSync(from, to);
  fs.writeFileSync(to, text);
}

/**
 * Sets the creation date and author of each item. Written once, then read back from the navigation
 * block, so they survive moves, renames and clones.
 */
function stamp(board, data) {
  let known;
  for (const item of data.items.values()) {
    if (!item.text.trim()) continue;
    // "by [JD](../_Users/Jane%20Doe.md)", or a plain name
    const written = item.text.match(B.NAV)?.[0]
      .match(/Created: (\d{4}-\d\d-\d\d) by (?:\[([^\]]*)\]\([^)]*_Users\/([^)/]+)\.md\)|([^·\n]*[^·\s]))/);
    if (written) {
      const [, date, initials, page, name] = written;
      // "[🦊 JD]": the emoji is not part of the code
      item.created = { date, by: initials?.replace(/^[^\p{L}\p{N}]+ /u, '') || name, link: page && B.nfc(decodeURIComponent(page)) };
      continue;
    }
    known ||= history.creations(board, data);
    item.created = known.get(item.name);
    if (item.created) continue;
    const { birthtime, mtime } = fs.statSync(path.join(board, item.path));
    // sv-SE formats a date as YYYY-MM-DD, in local time
    item.created = { date: (birthtime.getTime() ? birthtime : mtime).toLocaleDateString('sv-SE') };
  }
}

/**
 * When each item last changed status, kept in its header: the date of the file changes at every update.
 * Asked to git for the items moved before margile wrote it.
 */
function stampMoves(board, data) {
  const { statuses, backlog } = data;
  // sv-SE formats a date as YYYY-MM-DD HH:MM, in local time
  const now = new Date().toLocaleString('sv-SE').slice(0, 16);
  let known;
  for (const item of data.items.values()) {
    const from = B.lastStatus(item.text);
    // a status that is gone was renamed: its items did not move
    if (from && from !== item.status && statuses.includes(from)) {
      item.moved = now;
      continue;
    }
    item.moved = B.statusChanged(item.text);
    if (item.moved || !item.text.trim() || backlog.has(item.status) || item.status === B.planning(data)) continue;
    known ||= history.moves(board, data);
    const move = known.get(item.name);
    if (move?.status === item.status) item.moved = move.date;
  }
}

/** A sprint folder without a page gets one, and the empty pages are filled in. Returns the names of the epics and sprints. */
function createPages(board, data) {
  const items = [...data.items.values()];
  const kinds = [
    [B.EPICS, '', items.map((i) => i.epic)],
    [B.SPRINTS, '\n## Goal\n\n## Review\n', [...data.folders, ...items.map((i) => i.sprint)]],
  ];
  const [epics, sprints] = kinds.map(([folder, body, used]) => {
    const wanted = new Set(used.filter(Boolean));
    const template = (name) => P.navigation(P.pagePath(folder, name)) + `# ${name}\n${body}`;
    for (const p of data.pages.filter((page) => page.kind === folder && !page.text.trim())) {
      p.text = `${template(p.name)}\n${B.KEPT}\n`;
      fs.writeFileSync(path.join(board, p.path), p.text);
      // a new sprint gets a folder to drag its items into, once: deleted, it does not come back
      const status = B.planning(data);
      if (folder === B.SPRINTS && status && !data.folders.has(p.name)) {
        fs.mkdirSync(path.join(board, status, p.name), { recursive: true });
      }
    }
    // nothing uses it any more and nothing was written in it: it was only made by margile, which never makes an epic
    data.pages = data.pages.filter((p) => {
      const written = p.text.replace(B.NAV, '').replace(B.LIST, '\n').trim();
      if (p.kind !== folder || folder === B.EPICS || wanted.has(p.name) || written !== `# ${p.name}\n${body}`.trim()) return true;
      fs.unlinkSync(path.join(board, p.path));
      return false;
    });
    for (const p of data.pages) if (p.kind === folder) wanted.add(p.name);
    for (const name of wanted) {
      if (!data.pages.some((p) => p.kind === folder && p.name === name)) {
        const rel = P.pagePath(folder, name);
        writeIfChanged(path.join(board, rel), template(name));
        data.pages.push({ kind: folder, name, rel, path: rel, text: template(name) });
      }
    }
    return [...wanted].sort(B.compare);
  });
  return { epics, sprints };
}

/**
 * "assigned" gives new users to some items: a map of item names to user codes, undefined to keep those they have. "tell" prints where each item
 * was and where it is now.
 */
function update(board, log = console.log, assigned = new Map(), tell = true) {
  // former names of the boards page: drop the ones margile generated
  for (const name of ['backlog.md', 'board.md']) {
    const old = path.join(board, name);
    if (fs.existsSync(old) && /^(<!-- |\[\/\/\]: # \()Generated by margile/.test(fs.readFileSync(old, 'utf8'))) {
      fs.unlinkSync(old);
    }
  }
  const data = B.load(board);
  for (const [name, users] of assigned) {
    const item = data.items.get(name);
    if (users) item.users = users;
    // an empty file has no header yet: it gets one, to hold its users
    if (!item.text.trim()) item.text = `${B.NAV_START}\n\n${B.NAV_END}\n`;
  }
  const moved = new Set(tidy(board, data));
  const changed = changes(data);
  for (const { item } of changed) moved.add(item);
  dropFolders(board, data);
  const { epics, sprints } = createPages(board, data);
  statusPages(board, data);
  paint(board, data);
  stamp(board, data);
  stampMoves(board, data);
  assign(board, data);
  for (const item of dropMentions(board, data)) moved.add(item);
  for (const item of data.items.values()) item.idea = data.backlog.has(item.status);
  let rewritten = 0;
  for (const file of [...data.pages, ...data.items.values()]) {
    if (!file.text.trim()) continue;
    const render = file.kind === B.STATUS ? P.statusPage : P.groupPage;
    const text = file.kind ? render(board, file, data) : P.expected(board, file, data, file);
    if (writeIfChanged(path.join(board, file.path), text)) rewritten += 1;
  }
  const items = [...data.items.values()];
  const views = {
    'boards.md': P.board(items, sprints, data, settings.option(board, 'showClosedSprints', true),
      settings.option(board, 'showRecommendations', true) ? advise(data) : []),
    'epics.md': P.groups('epics.md', 'Epics', B.EPICS, 'epic', 'sprint', epics, items, data,
      P.roadmap(epics, sprints, items, data)),
    // the latest first, as on the board
    'sprints.md': P.groups('sprints.md', 'Sprints', B.SPRINTS, 'sprint', 'epic', [...sprints].reverse(), items, data),
    'status.md': P.statusView(items, data),
    'users.md': P.groups('users.md', 'Users', B.USERS, 'user', 'sprint', data.users.map((u) => u.name), items, data),
    'history.md': history.view(board, data),
  };
  for (const [page, text] of Object.entries(views)) writeIfChanged(path.join(board, page), text);
  if (data.guide) writeIfChanged(path.join(board, B.GUIDE), guideFile(board));
  if (tell) {
    for (const { item, from } of changed.slice(0, MOVES_MAX)) {
      log(`${path.posix.basename(item.rel)}: ${B.place(from)} → ${B.place(item)}`);
    }
    if (changed.length > MOVES_MAX) log(`+ ${changed.length - MOVES_MAX} more moved`);
  }
  for (const error of data.errors) log(`ERROR  ${error}`);
  for (const warning of data.warnings) log(`WARNING  ${warning}`);
  log(`${items.length} items, ${moved.size} moved, ${rewritten} rewritten, ${data.errors.length} errors`);
  return data.errors.length ? 1 : 0;
}

/** Changes whenever a file or folder of the board does, or a commit is made. */
function snapshot(board) {
  const files = B.walk(board).filter((rel) => !B.VIEWS.has(rel)).map((rel) => (rel.endsWith('/') ? rel
    : `${rel}:${fs.statSync(path.join(board, rel)).mtimeMs}`));
  const options = settings.files(board).filter((f) => fs.existsSync(f)).map((f) => fs.statSync(f).mtimeMs);
  return [history.git(board, 'rev-parse', 'HEAD'), ...options, ...files].join('\n');
}

/** "run" does a command typed in the terminal. */
function watch(board, run) {
  let seen;
  let statuses = [];
  let told = '';
  const remind = reminder(board);
  let look = () => {};
  /** Updates, and prints the result unless it only repeats the previous one. */
  const report = () => {
    const lines = [];
    update(board, (line) => lines.push(line));
    const problems = lines.filter((l) => /^(ERROR|WARNING) /.test(l)).join('\n');
    if (told === problems && / 0 moved, 0 rewritten,/.test(lines.at(-1))) return;
    told = problems;
    console.log(lines.join('\n'));
  };
  const tick = () => {
    // moved, deleted or on an ejected disk: updating would create an empty board in its place
    if (!fs.existsSync(board)) {
      console.log(`ERROR  ${board} is gone: stopped watching`);
      process.exit(1);
    }
    const other = hold(board);
    if (other) {
      console.log(`Another "margile watch" already updates this board (process ${other}): this one stops`);
      process.exit(0);
    }
    try {
      const now = snapshot(board);
      if (now !== seen) {
        const current = B.load(board).statuses;
        renameStatus(board, statuses, current);
        statuses = current;
        report();
        remind();
        look();
        seen = now;
      }
    } catch (e) {
      const problem = `ERROR  the board cannot be updated, trying again every second: ${e.message}`;
      if (problem !== told) console.log(problem);
      told = problem;
    }
  };
  look = listen(board, run, tick);
  tick();
  setInterval(tick, 1000);
}

module.exports = { update, watch, renameStatus, strayStatuses };
