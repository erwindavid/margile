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

let last = {};
/** The commits, read again only after a new one. */
function read(board) {
  const head = git(board, 'rev-parse', 'HEAD');
  if (last.board !== board || last.head !== head) last = { board, head, commits: readAll(board) };
  return last.commits;
}

/** Commits, newest first. Without rename detection: a move is a removal plus an addition, paired by name. */
function readAll(board) {
  const raw = git(board, 'log', '--no-renames', '--no-ext-diff', '--no-color', '--relative', '-U0', '-p',
    '--date=format-local:%Y-%m-%d %H:%M', '--format=%x01%ad%x02%aN%x02%aE%x02%s', '--', '.');
  if (raw === null) return null;
  return raw.split('\x01').slice(1).map((block) => {
    const [head, ...rest] = block.split('\n');
    const [date, author, email, message] = head.split('\x02');
    const touched = new Map();
    for (const chunk of rest.join('\n').split(/^diff --git .*\n/m).slice(1)) {
      const [header, ...body] = chunk.split('\n@@');
      for (const [sign, pattern] of [['-', /^--- a\/(.*?)\t?$/m], ['+', /^\+\+\+ b\/(.*?)\t?$/m]]) {
        const file = B.nfc(header.match(pattern)?.[1] || '');
        if (!file.endsWith('.md') || file.startsWith('_') || B.VIEWS.has(file) || file === B.GUIDE) continue;
        const lines = body.join('\n').split('\n').filter((l) => l.startsWith(sign)).map((l) => l.slice(1));
        const { name } = B.parseName(file);
        if (!touched.has(name)) touched.set(name, {});
        touched.get(name)[sign] = { file, lines };
      }
    }
    return { date, author, email, message, touched };
  });
}

const NOISE = /^(\*\*Item\*\*|(\S+ )?\[[^\]]*\]\([^)]*_Status\/|\[(Boards?|Backlog)\]\(|\*\*(Boards?|Backlog)\*\*|<!-- \/?navigation|\[\/\/\]: # |Created: |Assignee:.*· Created: |Assignee: (\S+ )?\[|(Epic|Sprint|Status): \[[^\]]*\]\([^)]*_(Epics|Sprints|Status)\/)/;
const content = (lines) => lines.filter((l) => l.trim() && !NOISE.test(l))
  .map((l) => l.replace(/\]\([^)]*\)/g, ']')).sort().join('\n');

/** What happened to one item in one commit, without the noise (navigation, repaired links). */
function events({ '-': before, '+': after }) {
  const where = (file) => {
    try { return { ...B.locate(file), epic: B.parseName(file).epic }; } catch { return {}; }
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
function creations(board) {
  const found = new Map();
  for (const { date, author, email, touched } of read(board) || []) { // newest first: the oldest wins
    for (const [name, t] of touched) {
      if (t['+'] && !t['-']) found.set(name, { date: date.slice(0, 10), by: author, email });
    }
  }
  return found;
}

/** When each item last changed status, as "2026-12-27 14:23"; nothing for those that never did. */
function moves(board) {
  const status = (side) => side.file.split('/')[0];
  const found = new Map();
  for (const { date, touched } of read(board) || []) { // newest first
    for (const [name, t] of touched) {
      if (!found.has(name) && t['+'] && t['-'] && status(t['+']) !== status(t['-'])) {
        found.set(name, { date, status: status(t['+']) });
      }
    }
  }
  return found;
}

function view(board, { items, users }) {
  // the author of a commit leads to their page, found by e-mail or else by name
  const by = (author, email) => {
    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    const user = users.find((u) => u.git.some((e) => same(e, email)))
      || users.find((u) => same(u.name, author) || same(u.title, author));
    return user ? P.pageLink(B.USERS, user.name, 'history.md', P.cell(author)) : P.cell(author);
  };
  let s = P.start('history.md', 'History');
  const commits = read(board);
  if (!commits?.length) return s + '*No history yet: this folder is not tracked by git, or has no commit.*\n';
  const pending = (git(board, 'status', '--porcelain', '-uall', '--', '.') || '').trim();
  if (pending) s += `*Uncommitted changes: ${pending.split('\n').length}.*\n\n`;
  const days = new Map();
  for (const { date, author, email, message, touched } of commits) {
    const [day, time] = date.split(' ');
    const file = ([, t]) => (t['+'] || t['-']).file;
    const details = [...touched].sort((a, b) => B.byFile(file(a), file(b)))
      .map(([name, t]) => [name, events(t)]).filter(([, e]) => e.length);
    if (!details.length) continue;
    if (!days.has(day)) days.set(day, []);
    if (details.length > 30) { // initial import: one line is enough
      days.get(day).push([time, `${details.length} items`, '', P.cell(message), by(author, email)]);
      continue;
    }
    for (const [name, facts] of details) {
      days.get(day).push([time, items.has(name) ? P.card(items.get(name)) : P.cell(name),
        P.cell(facts.join(', ')), P.cell(message), by(author, email)]);
    }
  }
  for (const [day, rows] of days) {
    s += `## ${day}\n\n` + P.table(['Time', 'Item', 'Change', 'Commit', 'By'], rows) + '\n';
  }
  return s;
}

module.exports = { git, events, creations, moves, identity, view };
