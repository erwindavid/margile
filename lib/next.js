'use strict';
// "margile next": what to start now. It only reads the board, and never plans an item of the backlog by itself.
const path = require('node:path');
const B = require('./board');
const { readUser, lookup, known } = require('./users');

/** The next item to start, how many others wait, and those already started; for one person, or for anyone. */
function choose(data, ref) {
  const users = data.pages.filter((p) => p.kind === B.USERS).map(readUser);
  const user = ref && known(users, ref);
  const planned = B.planning(data);
  const items = [...data.items.values()].map((item) => ({
    ...item, codes: item.users.map((name) => lookup(users, name)?.name || name),
  }));
  const mine = (i) => !user || i.codes.includes(user.name);
  const rank = (s) => data.statuses.indexOf(s);
  const waiting = items.filter((i) => i.status === planned && (mine(i) || !i.codes.length))
    // the oldest sprint first, to finish it before the next one; then what is already theirs
    .sort((a, b) => !a.sprint - !b.sprint || B.compare(a.sprint, b.sprint) || mine(b) - mine(a) || B.byFile(a.rel, b.rel));
  const started = items.filter((i) => data.open.has(i.status) && i.status !== planned && mine(i))
    .sort((a, b) => rank(a.status) - rank(b.status) || B.byFile(a.rel, b.rel));
  return { user, planned, item: waiting[0], more: waiting.length - 1, started,
    after: data.statuses.find((s) => data.open.has(s) && s !== planned) };
}

const people = (item) => item.codes.map((c) => `@${c}`).join(' ') || 'nobody';

/** Prints the next item, with its file and the command that starts it. */
function next(board, ref, log = console.log) {
  const data = B.load(board);
  const { user, planned, item, more, started, after } = choose(data, ref);
  if (!planned) throw new Error('no status has the type "open": there is nowhere to take an item from');
  const status = B.label(planned);
  if (started.length) {
    log(`Already started${user ? ` by @${user.name}` : ''}:`);
    for (const i of started) log(`  ${i.name} · ${B.label(i.status)}${user ? '' : ` · ${people(i)}`}`);
    log('');
  }
  if (item) {
    log(`Next: ${[item.name, item.sprint, people(item)].filter(Boolean).join(' · ')}`);
    log(`  File: ${path.relative(process.cwd(), path.join(board, item.path))}`);
    if (after) log(`  To start it: margile move "${item.name}" "${B.label(after)}"`);
    if (more) log(`  ${more} more in ${status}`);
  } else {
    const ideas = [...data.items.values()].filter((i) => data.backlog.has(i.status)).length;
    log(`Next: nothing in ${status}${user ? ` for @${user.name}` : ''}`);
    if (ideas) log(`  ${ideas} in the backlog: plan one in a sprint first`);
  }
  // an item with one of these problems may be missing here
  for (const error of data.errors) log(`ERROR  ${error}`);
  return data.errors.length ? 1 : 0;
}

module.exports = { next };
