'use strict';
// Moving items, and closing a sprint: "Close Sprint" in the VS Code extension.
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');
const { update } = require('./update');

/** Moves the files of some items to a status, a sprint or both, as dragging them would. All or nothing. */
function relocate(board, data, items, target, log = console.log) {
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
      log(`${item.name}: already in ${B.place(after)}`);
      continue;
    }
    fs.mkdirSync(path.dirname(path.join(board, rel)), { recursive: true });
    fs.renameSync(path.join(board, item.path), path.join(board, rel));
    log(`${item.name}: ${B.place(item)} → ${B.place(after)}`);
  }
}

/** The sprints, in order: { name, title, items, left }, where "left" are the unfinished items. */
function sprints(data) {
  const items = [...data.items.values()];
  const names = new Set([...data.pages.filter((p) => p.kind === B.SPRINTS).map((p) => p.name), ...data.folders,
    ...items.map((i) => i.sprint)].filter(Boolean));
  return [...names].sort(B.compare).map((name) => {
    const here = items.filter((i) => i.sprint === name);
    return { name, title: P.titleOf(data, B.SPRINTS, name), items: here, left: here.filter((i) => !data.done.has(i.status)) };
  });
}

/** The sprints there is something to close in: those with unfinished items, and the last one, to go on with the next. */
const closable = (data) => sprints(data).filter((s, i, all) => s.left.length || (s.items.length && i === all.length - 1));

/** "Sprint 2" -> "Sprint 3", "2026S09" -> "2026S10": the first name that is free. */
function nextName(data, name) {
  const taken = new Set(sprints(data).map((s) => s.name.toLowerCase()));
  let next = name;
  do {
    const [, start, number, end] = next.match(/^(.*?)(\d+)(\D*)$/) || [null, `${next} `, '1', ''];
    next = `${start}${String(Number(number) + 1).padStart(number.length, '0')}${end}`;
  } while (taken.has(next.toLowerCase()));
  return next;
}

/** Why this cannot be the name of a new sprint, if so. */
function badName(data, name) {
  if (!name.trim()) return 'Write a name';
  if (/^[._]|[\\/:*?"<>|]/.test(name.trim())) return 'This name cannot be used for a folder';
  if (sprints(data).some((s) => s.name.toLowerCase() === B.nfc(name.trim()).toLowerCase())) return 'This sprint already exists';
  return undefined;
}

/**
 * Closes a sprint: its unfinished items go to another sprint, where they keep their status, or to a backlog.
 * "to" is { sprint }, created if needed, or { status }. Returns how many items moved.
 */
function closeSprint(board, name, to, log = console.log) {
  const data = B.load(board);
  const { left } = sprints(data).find((s) => s.name === name) || { left: [] };
  const twin = left.find((i) => i.duplicate);
  if (twin) throw new Error(`several items are named "${twin.name}": rename one of them first`);
  relocate(board, data, left, to, log);
  if (to.sprint && !sprints(data).some((s) => s.name === to.sprint)) {
    // an empty page: the update fills it in, as for a sprint created by hand
    fs.mkdirSync(path.join(board, B.SPRINTS), { recursive: true });
    fs.writeFileSync(path.join(board, P.pagePath(B.SPRINTS, to.sprint)), '');
    const status = B.planning(data);
    if (status) fs.mkdirSync(path.join(board, status, to.sprint), { recursive: true });
  }
  update(board, log, undefined, false); // the moves are already told
  return left.length;
}

module.exports = { relocate, sprints, closable, nextName, badName, closeSprint };
