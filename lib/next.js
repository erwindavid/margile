'use strict';
// "margile next": what waits for someone. It only reads the board, and never plans an item of the backlog by itself.
const os = require('node:os');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');
const history = require('./history');
const { readUser, lookup, known } = require('./users');

const LINES_MAX = 10;

/** The items with the codes of their users, and the user who runs margile, if they have a page. */
function read(board) {
  const data = B.load(board);
  const users = data.pages.filter((p) => p.kind === B.USERS).map(readUser);
  const items = [...data.items.values()].map((item) => ({ ...item,
    codes: item.users.map((name) => lookup(users, name)?.name || name),
    since: B.lastStatus(item.text) === item.status ? B.statusChanged(item.text) : undefined }));
  const { name, email } = history.identity(board);
  const me = users.find((u) => email && u.git.some((e) => e.toLowerCase() === email.toLowerCase()))
    || lookup(users, name || os.userInfo().username);
  return { data, users, items, me };
}

const people = (item) => item.codes.map((c) => `@${c}`).join(' ') || 'nobody';

/** "2026-12-24 10:00" -> "for 3 days" */
function age(since) {
  if (!since) return '';
  const day = (text) => Date.parse(text.slice(0, 10));
  const days = Math.round((day(new Date().toLocaleDateString('sv-SE')) - day(since)) / 86400000);
  return days < 1 ? 'since today' : days === 1 ? 'since yesterday' : `for ${days} days`;
}

/** The items in review, the oldest first. Some give them to who reviews, others leave them to who did the work: all count. */
function inReview({ data, items }) {
  const status = B.reviewing(data);
  return items.filter((i) => i.status === status)
    .sort((a, b) => !a.since - !b.since || B.compare(a.since || '', b.since || '') || B.byFile(a.rel, b.rel));
}

/** The items to start, in order: the oldest sprint first, to finish it before the next one; then what is already theirs. */
function toStart({ data, items }, user) {
  const mine = (i) => !user || i.codes.includes(user.name);
  return items.filter((i) => i.status === B.planning(data) && (mine(i) || !i.codes.length))
    .sort((a, b) => !a.sprint - !b.sprint || B.compare(a.sprint, b.sprint) || mine(b) - mine(a) || B.byFile(a.rel, b.rel));
}

/** The other items an item links to, with their status. */
function cited(item, { items }) {
  const names = [...item.text.replace(B.NAV, '').matchAll(P.LINK)].map(([, target]) => {
    const file = target.replace(/^<|>$/g, '').split(/[?#]/)[0];
    try { return /\.md$/i.test(file) && B.parseName(B.nfc(decodeURIComponent(file))).name; } catch { return ''; }
  });
  return items.filter((i) => i.name !== item.name && names.includes(i.name));
}

/**
 * Prints what waits for a user: the items to review, those they started and the next one. Named, as in
 * "margile next @AI", they also get the text of the item to work on now, and what to do with it.
 */
function next(board, ref, log = console.log) {
  const all = read(board);
  const { data, items, users } = all;
  const user = ref ? known(users, ref) : all.me;
  const planned = B.planning(data);
  if (!planned) throw new Error('no status has the type "open": there is nowhere to take an item from');
  const review = B.reviewing(data);
  const file = (item) => path.relative(process.cwd(), path.join(board, item.path));
  const section = (title, list, facts) => {
    if (!list.length) return;
    log(`${title} (${list.length})`);
    for (const i of list.slice(0, LINES_MAX)) log(`  ${[i.name, ...facts(i), age(i.since)].filter(Boolean).join(' · ')}`);
    if (list.length > LINES_MAX) log(`  + ${list.length - LINES_MAX} more`);
    log('');
  };
  const rank = (s) => data.statuses.indexOf(s);
  const started = items.filter((i) => data.open.has(i.status) && i.status !== planned && i.status !== review
    && (!user || i.codes.includes(user.name))).sort((a, b) => rank(a.status) - rank(b.status) || B.byFile(a.rel, b.rel));
  // whoever runs the command reviews the work of all; a user named by an assistant only sees where theirs is
  if (ref) section(B.label(review || ''), inReview(all).filter((i) => i.codes.includes(user.name)), () => []);
  else section('To review', inReview(all), (i) => [people(i)]);
  section('Already started', started, (i) => [B.label(i.status), !user && people(i)]);

  const waiting = toStart(all, user);
  const [item] = waiting;
  const after = data.statuses.find((s) => data.open.has(s) && s !== planned);
  if (item) {
    log(`Next: ${[item.name, item.sprint, people(item)].filter(Boolean).join(' · ')}`);
    log(`  File: ${file(item)}`);
    if (after) log(`  To start it: margile move "${item.name}" "${B.label(after)}"`);
    if (ref && !item.codes.length) log(`  It belongs to nobody: margile assign "${item.name}" @${user.name}`);
    if (waiting.length > 1) log(`  ${waiting.length - 1} more in ${B.label(planned)}`);
  } else {
    const ideas = items.filter((i) => data.backlog.has(i.status)).length;
    log(`Next: nothing in ${B.label(planned)}${user ? ` for @${user.name}` : ''}`);
    if (ideas) log(`  ${ideas} in the backlog: plan one in a sprint first`);
  }

  // what is started is finished first
  const now = ref && (started[0] || item);
  if (now) {
    const end = review || [...data.done][0];
    log(`\n--- ${now.name} · ${B.label(now.status)} · ${file(now)}\n`);
    log(now.text.replace(B.NAV, '').trim() || '(no text yet)');
    log('\n---');
    const links = cited(now, all);
    if (links.length) log(`Items it links to: ${links.map((i) => `${i.name} (${B.label(i.status)})`).join(', ')}`);
    if (end) log(`When it is finished: write its result in the file, then margile move "${now.name}" "${B.label(end)}"`);
  }
  // an item with one of these problems may be missing here
  for (const error of data.errors) log(`ERROR  ${error}`);
  return data.errors.length ? 1 : 0;
}

/** For "margile watch": says which items have come to be reviewed since the last call. */
function reminder(board, log = console.log) {
  let told = new Set();
  return () => {
    const list = inReview(read(board));
    const added = list.filter((i) => !told.has(i.name));
    told = new Set(list.map((i) => i.name));
    for (const i of added.slice(0, LINES_MAX)) log(`👀 To review: ${[i.name, people(i), age(i.since)].filter(Boolean).join(' · ')}`);
    if (added.length > LINES_MAX) log(`   + ${added.length - LINES_MAX} more: margile next`);
  };
}

module.exports = { next, reminder };
