'use strict';
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');

function git(board, ...args) {
  try {
    return execFileSync('git', ['-C', board, '-c', 'core.quotepath=false', ...args],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
  } catch {
    return null;
  }
}

/** Whether this folder is in a git repository, even one without a commit. */
const tracked = (folder) => git(folder, 'rev-parse', '--show-toplevel') !== null;

let last = {};
/** The commits, read again only after a new one, or when the epics change: the names of the items depend on them. */
function read(board, { epics }) {
  const head = git(board, 'rev-parse', 'HEAD');
  const known = epics.join('/');
  if (last.board !== board || last.head !== head || last.known !== known) {
    const commits = readAll(board, epics);
    last = { board, head, known, commits, code: commits?.length ? readCode(board, commits.at(-1).committed) : [] };
  }
  return last.commits;
}

/** Commits, newest first. Without rename detection: a move is a removal plus an addition, paired by name. */
function readAll(board, epics) {
  const raw = git(board, 'log', '--no-renames', '--no-ext-diff', '--no-color', '--relative', '-U0', '-p',
    '--date=format-local:%Y-%m-%d %H:%M', '--format=%x01%H%x02%cI%x02%ad%x02%aN%x02%aE%x02%s', '--', '.');
  if (raw === null) return null;
  return raw.split('\x01').slice(1).map((block) => {
    const [head, ...rest] = block.split('\n');
    const [hash, committed, date, author, email, message] = head.split('\x02');
    const touched = new Map();
    for (const chunk of rest.join('\n').split(/^diff --git .*\n/m).slice(1)) {
      const [header, ...body] = chunk.split('\n@@');
      for (const [sign, pattern] of [['-', /^--- a\/(.*?)\t?$/m], ['+', /^\+\+\+ b\/(.*?)\t?$/m]]) {
        const file = B.nfc(header.match(pattern)?.[1] || '');
        if (!file.endsWith('.md') || file.startsWith('_') || B.VIEWS.has(file) || file === B.GUIDE) continue;
        const lines = body.join('\n').split('\n').filter((l) => l.startsWith(sign)).map((l) => l.slice(1));
        const { name } = B.parseName(file, epics);
        if (!touched.has(name)) touched.set(name, {});
        touched.get(name)[sign] = { file, lines };
      }
    }
    return { hash, committed, date, author, email, message, touched };
  });
}

/** The commits that change something outside the board, newest first, since the board exists. */
function readCode(board, since) {
  const inside = git(board, 'rev-parse', '--show-prefix')?.trim();
  if (!inside) return []; // the board is the whole repository
  // "/" in front: the names start from the repository, whatever the folder
  const raw = git(board, 'log', '--no-renames', '--no-color', '--name-only', `--since=${since}`,
    '--date=format-local:%Y-%m-%d %H:%M', '--format=%x01%H%x02%ad%x02%aN%x02%aE%x02%s%x02%B%x02', '--', ':/');
  return (raw || '').split('\x01').slice(1).map((block) => {
    const [hash, date, author, email, message, body, files] = block.split('\x02');
    return { hash, date, author, email, message, body, files: files.split('\n').filter(Boolean) };
  }).filter(({ files }) => files.some((f) => !f.replace(/^"/, '').startsWith(inside)));
}

/** The names of the items a message cites: "Login page" does not count in "Login page design", if both are items. */
function cited(message, items) {
  let text = B.nfc(message).toLowerCase();
  const found = [];
  for (const { name, epic } of [...items].sort((a, b) => b.name.length - a.name.length)) {
    // a title of one word is too common: it counts with its epic, as in "AUTH-Login"
    const title = (/\s/.test(name) ? name : epic && `${epic}-${name}`).toLowerCase();
    if (!title) continue;
    const parts = text.split(new RegExp(`(?<![\\p{L}\\p{N}])${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u'));
    if (parts.length < 2) continue;
    found.push(name);
    text = parts.join('\n');
  }
  return found;
}

const IMPORT = 30; // a commit that touches more items is an import, or a change to the whole board

/**
 * The statuses where the work has not begun: the backlog, and the first open one when there are others. Read from
 * the commits too: git does not keep an empty folder, so a clone may have no "2 To Do".
 */
function notBegun(commits, { statuses, backlog, done }) {
  const seen = commits.flatMap(({ touched }) => [...touched.values()].map((t) => (t['+'] || t['-']).file.split('/')))
    .filter((parts) => parts.length > 1).map(([status]) => status);
  const type = (s) => (backlog.has(s) ? 'backlog' : done.has(s) ? 'done' : statuses.includes(s) ? 'open' : B.guessType(s));
  const all = [...new Set([...statuses, ...seen])].sort(B.compare);
  const open = all.filter((s) => type(s) === 'open');
  return new Set([...all.filter((s) => type(s) === 'backlog'), ...open.length > 1 ? open.slice(0, 1) : []]);
}

/** The commits behind each item: those that change both the item and the code, or that cite it. */
function commitsOf(board, data) {
  const { items, epics } = data;
  const found = new Map();
  const commits = read(board, data) || [];
  const touching = new Map(commits.map((c) => [c.hash, c.touched]));
  const waiting = notBegun(commits, data);
  for (const commit of last.code) {
    // an item only written or planned has no code yet
    const worked = [...touching.get(commit.hash) || []].filter(([, t]) => t['+']
      && !waiting.has(t['+'].file.split('/')[0]) && events(t, epics).length).map(([name]) => name);
    const names = new Set([...worked.length > IMPORT ? [] : worked, ...cited(commit.body, items.values())]);
    for (const name of names) {
      if (!found.has(name)) found.set(name, []);
      found.get(name).push(commit);
    }
  }
  return found;
}

/**
 * What a commit changed outside the board, with paths from the root of the repository: [{ before, after, binary }],
 * without "before" for a new file, nor "after" for a deleted one.
 */
function changesOf(board, hash) {
  const inside = git(board, 'rev-parse', '--show-prefix')?.trim();
  const list = (...args) => (git(board, 'diff-tree', '--root', '-r', '--no-commit-id', '-z', ...args, hash) || '').split('\0');
  const binary = new Set(list('--numstat', '--no-renames').filter((l) => l.startsWith('-\t-\t')).map((l) => l.slice(4)));
  const fields = list('--name-status', '-M');
  const found = [];
  while (fields[0]) {
    const [kind] = fields.shift();
    const from = fields.shift();
    const to = kind === 'R' ? fields.shift() : from;
    if ([from, to].every((f) => inside && f.startsWith(inside))) continue;
    found.push({ ...kind !== 'A' && { before: from }, ...kind !== 'D' && { after: to }, binary: binary.has(to) });
  }
  return found;
}

/** A file as a commit left it, "" if it was not there. */
const contentAt = (board, ref, file) => git(board, 'show', `${ref}:${file}`) || '';

/** The address of a commit on the web, for a remote such as "git@github.com:me/app.git"; null if it is unknown. */
function commitUrl(remote = '') {
  const m = remote.trim().match(/^https?:\/\/(?:[^@/]*@)?([^/]+)\/(.+?)(?:\.git)?\/?$/)
    || remote.trim().match(/^(?:ssh:\/\/)?(?:[^@/]+@)?((?:github|gitlab|bitbucket|codeberg)\.\w+)(?::\d+\/|[:/])\/?(.+?)(?:\.git)?\/?$/);
  if (!m) return null;
  const [, host, project] = m;
  const page = /gitlab/.test(host) ? '-/commit' : /bitbucket\.org/.test(host) ? 'commits' : 'commit';
  return (hash) => `https://${host}/${project}/${page}/${hash}`;
}

const NOISE = /^(\*\*Item\*\*|(\S+ )?\[[^\]]*\]\([^)]*_Status\/|\[(Boards?|Backlog)\]\(|\*\*(Boards?|Backlog)\*\*|<!-- \/?navigation|\[\/\/\]: # |Created: |Assignee:.*· Created: |Assignee: (\S+ )?\[|(Epic|Sprint|Status): \[[^\]]*\]\([^)]*_(Epics|Sprints|Status)\/)/;
const content = (lines) => lines.filter((l) => l.trim() && !NOISE.test(l))
  .map((l) => l.replace(/\]\([^)]*\)/g, ']')).sort().join('\n');

/** What happened to one item in one commit, without the noise (navigation, repaired links). */
function events({ '-': before, '+': after }, epics = []) {
  const where = (file) => {
    try { return { ...B.locate(file), epic: B.parseName(file, epics).epic }; } catch { return {}; }
  };
  if (!before) return [where(after.file).status ? `created (${B.label(where(after.file).status)})` : 'created'];
  if (!after) return ['deleted'];
  const a = where(before.file);
  const b = where(after.file);
  const facts = [];
  if (a.status !== b.status) facts.push(`${B.label(a.status || '?')} → **${B.label(b.status || '?')}**`);
  for (const field of ['sprint', 'epic']) {
    if (a[field] !== b[field]) facts.push(`${field}: ${a[field] || 'none'} → **${b[field] || 'none'}**`);
  }
  // from the header; earlier versions wrote them in the file name. Unknown if the header did not change,
  // and nobody when its last line, which holds them, names no one before the creation date
  const told = [before, after].every(({ lines }) => lines.some((l) => /^(Assignee:.*· )?Created: /.test(l)));
  const [from, to] = [before, after].map(({ file, lines }) => (
    B.readAssignees(lines.filter((l) => NOISE.test(l)).join('\n')) || B.parseName(file).users).join(', '));
  if (((from && to) || told) && from !== to) facts.push(`assignee: ${from || 'nobody'} → **${to || 'nobody'}**`);
  if (content(before.lines) !== content(after.lines)) facts.push('text edited');
  return facts;
}

/** The git identity of whoever runs margile, with .mailmap applied. */
function identity(board) {
  const name = git(board, 'config', 'user.name')?.trim() || '';
  const email = git(board, 'config', 'user.email')?.trim() || '';
  const mapped = email && git(board, 'check-mailmap', `${name} <${email}>`)?.match(/^(.*?) *<(.*)>/);
  return mapped ? { name: mapped[1], email: mapped[2] } : { name, email };
}

/** Who first committed each item, and when. */
function creations(board, data) {
  const found = new Map();
  for (const { date, author, email, touched } of read(board, data) || []) { // newest first: the oldest wins
    for (const [name, t] of touched) {
      if (t['+'] && !t['-']) found.set(name, { date: date.slice(0, 10), by: author, email });
    }
  }
  return found;
}

/** When each item last changed status, as "2026-12-27 14:23"; nothing for those that never did. */
function moves(board, data) {
  const status = (side) => side.file.split('/')[0];
  const found = new Map();
  for (const { date, touched } of read(board, data) || []) { // newest first
    for (const [name, t] of touched) {
      if (!found.has(name) && t['+'] && t['-'] && status(t['+']) !== status(t['-'])) {
        found.set(name, { date, status: status(t['+']) });
      }
    }
  }
  return found;
}

function view(board, data) {
  const { items, users } = data;
  // the author of a commit leads to their page, found by e-mail or else by name
  const by = (author, email) => {
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const user = users.find((u) => u.git.some((e) => same(e, email)))
      || users.find((u) => same(u.name, author) || same(u.title, author));
    return user ? P.pageLink(B.USERS, user.name, 'history.md', P.cell(author)) : P.cell(author);
  };
  let s = P.start('history.md', 'History');
  const commits = read(board, data);
  if (!commits?.length) return s + '*No history yet: this folder is not tracked by git, or has no commit.*\n';
  const url = commitUrl(git(board, 'remote', 'get-url', 'origin') || '');
  const number = (hash) => (url ? `[\`${hash.slice(0, 7)}\`](${url(hash)})` : `\`${hash.slice(0, 7)}\``);
  s += 'By date, then [by item](#by-item), with the commits that changed the code.\n\n';
  const pending = (git(board, 'status', '--porcelain', '-uall', '--', '.') || '').trim();
  if (pending) s += `*Uncommitted changes: ${pending.split('\n').length}.*\n\n`;
  const days = new Map();
  for (const { hash, date, author, email, message, touched } of commits) {
    const commit = `${number(hash)} ${P.cell(message)}`;
    const [day, time] = date.split(' ');
    const file = ([, t]) => (t['+'] || t['-']).file;
    const details = [...touched].sort((a, b) => B.byFile(file(a), file(b)))
      .map(([name, t]) => [name, events(t, data.epics)]).filter(([, e]) => e.length);
    if (!details.length) continue;
    if (!days.has(day)) days.set(day, []);
    if (details.length > 30) { // initial import: one line is enough
      days.get(day).push([time, `${details.length} items`, '', commit, by(author, email)]);
      continue;
    }
    for (const [name, facts] of details) {
      days.get(day).push([time, items.has(name) ? P.card(items.get(name)) : P.cell(name),
        P.cell(facts.join(', ')), commit, by(author, email)]);
    }
  }
  for (const [day, rows] of days) {
    s += `## ${day}\n\n` + P.table(['Time', 'Item', 'Change', 'Commit', 'By'], rows) + '\n';
  }
  s += '## By item\n\n';
  const code = commitsOf(board, data);
  // the last one worked on first; every item that has a "Commits" link is there
  const list = [...items.values()].filter((i) => !i.idea || code.has(i.name))
    .map((item) => ({ item, own: code.get(item.name) || [] }))
    .sort((a, b) => B.compare(b.own[0]?.date || '', a.own[0]?.date || '') || B.byFile(a.item.rel, b.item.rel));
  for (const { item, own } of list) {
    s += `### ${item.name}\n\n${P.dot(item)}${B.label(item.status)} · [Open the item](${P.link(item.rel, 'history.md')})\n\n`;
    s += own.length ? own.map((c) => `- ${number(c.hash)} ${c.message} · ${c.date.slice(0, 10)} · ${by(c.author, c.email)}\n`).join('')
      : '*No commit found for this item.*\n';
    s += '\n';
  }
  return s;
}

module.exports = { git, tracked, events, creations, moves, identity, view, cited, commitsOf, changesOf, contentAt, commitUrl };
