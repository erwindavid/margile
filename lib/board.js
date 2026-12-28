'use strict';
// Everything is read from names and folders, never from what users write in their files.
const fs = require('node:fs');
const path = require('node:path');

// Only what "init" creates: afterwards the statuses are whatever folders the user has
const DEFAULT_STATUSES = ['1 Backlog', '2 To Do', '3 In Progress', '4 In Review', '5 Done', '6 Dropped'];
const EPICS = '_Epics';
const SPRINTS = '_Sprints';
const STATUS = '_Status';
const USERS = '_Users';
const MENU = [['Boards', 'boards.md'], ['Status', 'status.md'], ['Sprints', 'sprints.md'], ['Epics', 'epics.md'], ['Users', 'users.md'], ['History', 'history.md']];
const VIEWS = new Set(MENU.map(([, page]) => page));
// Markers are Markdown comments, hidden by every renderer. The HTML form of earlier versions is still read.
const marker = (name) => `[//]: # (${name})`;
const either = (name) => `(?:\\[//\\]: # \\(${name}\\)|<!-- ${name} -->)`;
const NAV_START = marker('navigation');
const NAV_END = marker('/navigation');
const NAV = new RegExp(`${either('navigation')}[\\s\\S]*?${either('/navigation')}\\n*`);
// list of items, at the bottom of epic, sprint, status and user pages
const LIST_START = marker('items');
const LIST_END = marker('/items');
const LIST = new RegExp(`\\n*${either('items')}[\\s\\S]*?${either('/items')}\\n*`);

// in a page created by hand and filled in by margile: it stays, even when no item uses it
const KEPT = marker('created by hand: kept without items');

// macOS may return decomposed accents: always compare the composed form
const nfc = (s) => s.normalize('NFC');
// everything is listed as in the explorer: by the name of the file or folder, numbers read as such
const compare = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const byFile = (a, b) => compare(path.posix.basename(a), path.posix.basename(b));

// Earlier versions assigned an item with "@Jane" in its file name: the word is moved to the header.
// An "@" glued to a word, as in an e-mail address, is part of the name.
const MENTION = /(?<=^|\s)@([\p{L}\p{N}_.-]*[\p{L}\p{N}_])/gu;

/**
 * "AUTH-Login page.md" -> epic "AUTH", name "Login page". The separator is free: "AUTH - x", "AUTH_x",
 * "AUTH x". The name is the title of the item and identifies it; "@..." words are not part of it.
 */
function parseName(file) {
  const full = path.posix.basename(file).replace(/\.md$/i, '');
  const users = [...full.matchAll(MENTION)].map((m) => m[1]);
  const stem = full.replace(MENTION, '').replace(/\s+/g, ' ').trim() || full;
  const m = stem.match(/^([A-Z][A-Z0-9]*)([\s._:,;|~#=+–—-]+)([^\s._:,;|~#=+–—-].*)$/);
  // a single letter followed by a space is a word ("A new idea"), not an epic
  const epic = m && !(m[1].length === 1 && !m[2].trim());
  return epic ? { epic: m[1], name: m[3], users } : { epic: '', name: stem, users };
}

/** "ÉTÉ-Plan", "2FA-Setup": a prefix that looks like an epic, but is not a valid one. */
function badEpic(file) {
  const prefix = path.posix.basename(file).match(/^([^\s_-]+)[_-]/)?.[1] || '';
  const looksLikeOne = prefix === prefix.toUpperCase() && prefix.match(/\p{Lu}/gu)?.length > 1;
  return looksLikeOne && !parseName(file).epic ? prefix : '';
}

/** The name of a file without its "@..." words. */
function bareName(file) {
  const name = path.posix.basename(file);
  const stem = name.replace(/\.md$/i, '');
  const bare = stem.replace(MENTION, '');
  return bare === stem || !bare.trim() ? name : `${bare.replace(/\s+/g, ' ').trim()}.md`;
}

/** The users named by "Assignee: [JD](../_Users/JD.md), [SR](...)" in a header, or typed there: "Assignee: JD, SR"; undefined without the label. */
function readAssignees(header) {
  return header.match(/(?:^| · )Assignee:([^·\n]*)/m)?.[1].split(',').map((part) => {
    const page = part.match(/_Users\/([^)/]+)\.md\)/)?.[1];
    return page ? nfc(decodeURIComponent(page)) : part.trim().replace(/^@/, '');
  }).filter((name) => name && !/^nobody$/i.test(name));
}

const isStatus = (folder) => !/^[._]/.test(folder);
const label = (status) => status.replace(/^\d+[\s._-]*(?=\S)/, '');

const TYPES = ['backlog', 'open', 'done'];

/** Only used to fill in a new status page: afterwards the page says what the status is. */
const guessType = (name) => [['backlog', /backlog/i], ['done', /done|drop/i]]
  .find(([, pattern]) => pattern.test(name))?.[0] || 'open';

// Settings are "Key := value" lines: ":=" is not typed by chance, so notes are never taken for them
const KEYS = 'Type|Color|Initials|Git|Session';

/** The user's own text in a page: without the generated blocks, nor the code blocks. */
const own = (text) => text.replace(NAV, '').replace(LIST, '\n').replace(/^```[\s\S]*?^```/gm, '');

/** The value of a setting; "" if its line is empty, undefined if there is none. */
const readSetting = (text, key) => own(text)
  .match(new RegExp(`^(?:[-*+][ \\t]+)?${key}[ \\t]*:=[ \\t]*(.*?)[ \\t]*$`, 'mi'))?.[1];

/** Earlier versions wrote "Key: value" right under the title: only those lines are converted. */
const convert = (text) => text.replace(
  new RegExp(`^(# .*\\n\\n)((?:(?:- )?(?:${KEYS}):(?!=).*\\n?)+)`, 'm'),
  (whole, title, lines) => title + lines.replace(new RegExp(`^(?:- )?(${KEYS}):[ \\t]*(.*)$`, 'gm'),
    (line, key, value) => `- ${key} :=${value ? ` ${value}` : ''}`));

/** Puts "## Settings" over the settings listed right under the title, where margile writes them. */
const upgrade = (text) => (/^## Settings[ \t]*$/m.test(text) ? convert(text) : convert(text).replace(
  new RegExp(`^(# .*\\n\\n)(?=(?:- )?(?:${KEYS})[ \\t]*:=)`, 'm'), '$1## Settings\n\n'));

const writtenType = (text) => readSetting(text, 'Type')?.split(/\s+/)[0].toLowerCase();

/** data.backlog, data.open, data.done: the statuses of each type. */
function setTypes(data) {
  for (const type of TYPES) data[type] = new Set();
  for (const status of data.statuses) {
    const page = data.pages.find((p) => p.kind === STATUS && p.name === status);
    let type = (page && writtenType(page.text)) || guessType(status);
    if (!TYPES.includes(type)) {
      data.errors.push(`${page.rel}: unknown type "${type}" (${TYPES.join(', ')})`);
      type = 'open';
    }
    data[type].add(status);
  }
  const missing = (type, effect) => {
    if (data.statuses.length && !data[type].size) {
      data.warnings.push(`no status has the type "${type}", so ${effect}: write "Type := ${type}" in a page of ${STATUS}/`);
    }
  };
  missing('backlog', 'every status is a column and no item leaves its sprint');
  missing('done', 'there is no progress and no closed sprint');
}

/** "3 In Progress/Sprint A/x.md" -> status and sprint. */
function locate(rel) {
  const parts = rel.split('/').slice(0, -1);
  if (!parts.length || !isStatus(parts[0])) throw new Error('move it into a status folder');
  if (parts.length > 2) throw new Error('too many folders (expected: status / sprint)');
  return { status: parts[0], sprint: parts[1] || '' };
}

const visible = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : [])
  .filter((e) => !e.name.startsWith('.')).sort((a, b) => compare(nfc(a.name), nfc(b.name)));

function walk(root, dir = '') {
  return visible(path.join(root, dir)).flatMap((e) => {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    return e.isDirectory() ? [rel + '/', ...walk(root, rel)] : [rel];
  });
}

/** Sprint written in the navigation block at the previous run. */
function lastSprint(text) {
  const m = (text.match(NAV)?.[0] || '').match(/_Sprints\/([^)/]+)\.md\)/);
  return m ? nfc(decodeURIComponent(m[1])) : '';
}

/** Status written in the header at the previous run. */
function lastStatus(text) {
  const m = (text.match(NAV)?.[0] || '').match(/_Status\/([^)/]+)\.md\)/);
  return m ? nfc(decodeURIComponent(m[1])) : '';
}

/** "To Do/Sprint 2", as shown in the terminal. */
const place = ({ status, sprint }) => [label(status), sprint].filter(Boolean).join('/');

/** When the item last changed status, as "2026-12-27 14:23", from its header. */
const statusChanged = (text) => text.match(NAV)?.[0].match(/ · Status changed: (\d{4}-\d\d-\d\d \d\d:\d\d)/)?.[1];

/** Where the items of a new sprint are planned: the first status of type "open". */
const planning = ({ statuses, open }) => statuses.find((s) => open.has(s));

/** Where the work waits for a review: the last status of type "open", when one is left between it and the first. */
const reviewing = ({ statuses, open }) => {
  const list = statuses.filter((s) => open.has(s));
  return list.length > 2 ? list.at(-1) : undefined;
};

function load(board) {
  const data = { items: new Map(), pages: [], folders: new Set(), errors: [], warnings: [] };
  const entries = walk(board);
  data.statuses = entries.map(nfc).filter((e) => /^[^/]+\/$/.test(e)).map((e) => e.slice(0, -1))
    .filter(isStatus).sort(compare);
  for (const raw of entries) {
    const rel = nfc(raw);
    const [top, second, third] = rel.split('/');
    if (rel.endsWith('/')) {
      if (isStatus(top) && second && !third) data.folders.add(second);
      continue;
    }
    if (isStatus(top) && second && !path.posix.extname(rel)) {
      data.warnings.push(`${rel}: ignored, because its name does not end with ".md"`);
    }
    if (!/\.md$/i.test(rel) || VIEWS.has(rel)) continue;
    const file = { rel, path: raw, text: fs.readFileSync(path.join(board, raw), 'utf8') };
    if ([EPICS, SPRINTS, STATUS, USERS].includes(top)) {
      // "disk" is what the file holds, "text" what it should be read and rewritten as
      data.pages.push({ ...file, text: upgrade(file.text), kind: top, name: path.posix.basename(rel).replace(/\.md$/i, '') });
      continue;
    }
    let item;
    try {
      item = { ...file, ...parseName(rel), ...locate(rel) };
      if (!item.users.length) item.users = readAssignees(file.text.match(NAV)?.[0] || '') || [];
    } catch (e) {
      data.errors.push(`${rel}: ${e.message}`);
      continue;
    }
    const prefix = badEpic(rel);
    if (prefix) {
      data.warnings.push(`${rel}: "${prefix}" is not read as an epic: use only A to Z and digits, starting with a letter`);
    }
    const other = data.items.get(item.name);
    if (other) {
      data.errors.push(`${rel}: another item is already named "${item.name}" (${other.rel}): rename one of them, the epic does not make a difference`);
      other.duplicate = true; // which one is right? neither is moved
    } else {
      data.items.set(item.name, item);
    }
  }
  setTypes(data);
  return data;
}

module.exports = {
  DEFAULT_STATUSES, label, guessType, writtenType, KEYS, own, readSetting, EPICS, SPRINTS, STATUS, USERS, MENU, VIEWS, KEPT, NAV, NAV_START, NAV_END, LIST, LIST_START, LIST_END,
  nfc, compare, byFile, parseName, bareName, readAssignees, locate, lastSprint, lastStatus, place, statusChanged, planning, reviewing, walk, load,
};
