'use strict';
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');

const encode = (p) => p.split('/')
  .map((s) => encodeURIComponent(s).replace(/[()']/g, (c) => '%' + c.charCodeAt(0).toString(16)))
  .join('/');
const link = (target, from) => encode(path.posix.relative(path.posix.dirname(from), target));
const cell = (s) => s.replace(/\n/g, ' ').replace(/(?<!\\)\|/g, '\\|');
const table = (head, rows) => [head, head.map(() => '---'), ...rows]
  .map((r) => `| ${r.join(' | ')} |`).join('\n') + '\n';
const pagePath = (folder, name) => `${folder}/${name}.md`;
const pageLink = (folder, name, from, text = name) => `[${cell(text)}](${link(pagePath(folder, name), from)})`;
/** The "#" title of a page, for the summary tables; its name if it has none. */
const titleOf = (data, folder, name) => B.own(data.pages.find((p) => p.kind === folder && p.name === name)?.text || '')
  .match(/^# (.+?)[ \t]*$/m)?.[1] || name;

/** The emoji a person chose, in the settings of their page. */
const emojiOf = (page) => (B.readSetting(page.text, 'Emoji') || '').split(/\s+/)[0];
const face = (user) => (user?.emoji ? `${user.emoji} ` : '');
const person = (user, from) => `[${cell(user.name)}](${link(pagePath(B.USERS, user.name), from)})`;

/** The anchor of a heading, as GitHub and VS Code make it. */
const anchor = (title) => title.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');

/** The menu, then for a detail page: where its file is, and what is known about it. */
function navigation(rel, item, summary) {
  // on a detail page, the entry of its family stays bold, and still leads to the summary
  const family = { [B.EPICS]: 'epics.md', [B.SPRINTS]: 'sprints.md', [B.STATUS]: 'status.md', [B.USERS]: 'users.md' }[
    path.posix.dirname(rel)];
  let block = B.MENU.map(([label, page]) => {
    if (page === rel) return `**${label}**`;
    const entry = `[${label}](${link(page, rel)})`;
    return page === family ? `**${entry}**` : entry;
  }).join(' | ');
  if (item) {
    // where the file is, each part leading to its page, then what its place does not say
    const file = path.posix.basename(rel);
    const place = [`[${cell(item.status)}](${link(pagePath(B.STATUS, item.status), rel)})`,
      item.sprint && pageLink(B.SPRINTS, item.sprint, rel),
      item.epic ? pageLink(B.EPICS, item.epic, rel) + cell(file.slice(item.epic.length)) : cell(file)];
    const details = [
      // the label stays without a name: this is where one is typed
      item.assignees && `Assignee: ${item.assignees.map((u) => face(u) + person(u, rel)).join(', ')}`.trim(),
      item.creator && `Created: ${item.created.date} by ${pageLink(B.USERS, item.creator.name, rel, face(item.creator) + item.creator.name)}`,
      item.moved && `Status changed: ${item.moved}`,
      // always the same link: the commits themselves would change the file after each commit
      !item.idea && `[Commits](${link('history.md', rel)}#${encodeURIComponent(anchor(item.name))})`];
    block += `\n\n${dot(item)}${place.filter(Boolean).join(' / ')}`;
    if (details.some(Boolean)) block += `\n\n${details.filter(Boolean).join(' · ')}`;
  } else if (summary) {
    // no link here: the menu already leads to the summary of the family
    block += `\n\n${summary.mark ? `${summary.mark} ` : ''}${cell(rel).replaceAll('/', ' / ')}\n\n${summary.facts.join(' · ') || 'No item'}`;
  }
  if (item) block += `\n\n# ${item.name}`;
  return `${B.NAV_START}\n\n${block}\n\n${B.NAV_END}\n\n`;
}

// blocks and spans of code, whose links are only examples
const CODE = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/;
// "](target)" or "](target "title")"; a target may hold a pair of parentheses
const LINK = /\]\((<[^>\n]+>|(?:[^()\s]|\([^()\s]*\))+)(\s+(?:"[^"\n]*"|'[^'\n]*'))?\)/g;

/**
 * A broken link that worked from "former", the folder the file was in before it moved, is written again from
 * where it is now. Any other broken link to an item finds it again by name, wherever it was moved.
 */
function repairLinks(board, text, rel, { items, epics }, former) {
  const here = path.join(board, path.posix.dirname(rel));
  const fix = (whole, target, title = '') => {
    const [, file, rest] = target.replace(/^<|>$/g, '').match(/^([^?#]*)(.*)$/);
    if (!file || /^(?:[a-z][a-z0-9+.-]*:|\/)|\\/i.test(file)) return whole;
    let decoded;
    try { decoded = B.nfc(decodeURIComponent(file)); } catch { return whole; }
    if (fs.existsSync(path.join(here, decoded))) return whole;
    const before = former && path.join(board, former, decoded);
    if (before && fs.existsSync(before)) {
      return `](${encode(path.relative(here, before).split(path.sep).join('/'))}${rest}${title})`;
    }
    const item = /\.md$/i.test(decoded) && items.get(B.parseName(decoded, epics).name);
    return item ? `](${link(item.rel, rel)}${rest}${title})` : whole;
  };
  return text.split(CODE)
    .map((part, i) => (i % 2 ? part : part.replace(LINK, fix)))
    .join('');
}

/** A text whose links follow the items that get another name: "names" is a Map of their files, before -> after. */
function followNames(text, rel, names) {
  const fix = (whole, target, title = '') => {
    const [, file, rest] = target.replace(/^<|>$/g, '').match(/^([^?#]*)(.*)$/);
    let to;
    try { to = names.get(path.posix.join(path.posix.dirname(rel), B.nfc(decodeURIComponent(file)))); } catch { /* not a link of margile */ }
    return to ? `](${link(to, rel)}${rest}${title})` : whole;
  };
  return text.split(CODE).map((part, i) => (i % 2 ? part : part.replace(LINK, fix))).join('');
}

/** The user's text, with an up to date navigation block (after front matter, if there is one). */
function expected(board, file, data, item) {
  const front = file.text.match(/^---\n[\s\S]*?\n---\n/)?.[0] || '';
  let body = file.text.slice(front.length).replace(B.NAV, '').replace(/^\n+/, '');
  // the same title written by the user would show twice
  const heading = item && `# ${item.name}`;
  if (heading && body.split('\n', 1)[0].trim() === heading) body = body.slice(body.indexOf('\n') + 1 || body.length).replace(/^\n+/, '');
  return (front && front + '\n') + navigation(file.rel, item)
    + repairLinks(board, body, file.rel, data, path.posix.join(B.lastStatus(file.text), B.lastSprint(file.text)));
}

// --- Views -------------------------------------------------------------------

const start = (page, title) => B.GENERATED + navigation(page) + `# ${title}\n\n`;
const short = (s) => (s.length <= 45 ? s : s.slice(0, 44).trimEnd() + '…');
const dot = (item) => (item.color ? `${item.color} ` : '');
const card = (item, from = 'boards.md') => `${dot(item)}[${cell(short(item.name))}](${link(item.rel, from)})`;
/** By file name, so by epic, then by title. */
const sorted = (items) => [...items].sort((a, b) => B.byFile(a.rel, b.rel));
/** The items of a status: once the work has started, the last one to arrive comes first. */
const arrived = (item) => item.moved || item.created?.date || '';
const inStatus = (items, status, data) => {
  const here = sorted(items.filter((i) => i.status === status));
  return data.backlog.has(status) || status === B.planning(data) ? here
    : here.sort((a, b) => B.compare(arrived(b), arrived(a)));
};

/**
 * One column per status. "from" is the page the table is written in; "max" hides the cards beyond it,
 * behind a link to the page of the sprint, or of the status without a sprint. The sprint is not
 * repeated on the cards of its own table.
 */
function kanban(items, columns, data, from, max = Infinity, sprint = '') {
  const cols = columns.map((st) => {
    const here = inStatus(items, st, data);
    const cards = here.slice(0, max).map((i) => {
      const where = [i.epic && pageLink(B.EPICS, i.epic, from),
        i.assignees.map((u) => face(u) + pageLink(B.USERS, u.name, from, '@' + u.name)).join(' ')]
        .filter(Boolean).join(' · ');
      return card(i, from) + (where ? ` • ${where}` : '');
    });
    if (here.length > cards.length) {
      const full = sprint ? pagePath(B.SPRINTS, sprint) : pagePath(B.STATUS, st);
      cards.push(`[+ ${here.length - cards.length} more](${link(full, from)})`);
    }
    return { title: `[${cell(B.label(st))}](${link(pagePath(B.STATUS, st), from)}) (${here.length})`, cards };
  });
  const height = Math.max(0, ...cols.map((c) => c.cards.length));
  return cols.length ? table(cols.map((c) => c.title),
    Array.from({ length: height }, (_, n) => cols.map((c) => c.cards[n] || ''))) : '';
}

const CARDS_MAX = 10;

/**
 * The sprints in progress (an item neither in the backlog nor closed), then the finished ones, both latest
 * first: as tables, or as a line of links when "showClosed" is off.
 */
const NAMES_MAX = 8;

function board(items, sprints, data, showClosed, advice) {
  const { statuses, backlog, done } = data;
  const problems = [...data.errors, ...data.warnings];
  let s = start('boards.md', 'Boards');
  if (problems.length) s += '## ⚠️ To fix\n\n' + problems.map((e) => `- ${e}\n`).join('') + '\n';
  const size = (n) => `${n} item${n > 1 ? 's' : ''}`;
  // a heading per backlog, like the sprints below it
  s += [...backlog].map((st) => `## ${pageLink(B.STATUS, st, 'boards.md', titleOf(data, B.STATUS, st))} · `
    + `${size(items.filter((i) => i.status === st).length)}\n`).join('\n');

  const columns = statuses.filter((st) => !backlog.has(st));
  const running = (i) => !backlog.has(i.status) && !done.has(i.status);
  // "" gathers the items outside the backlog that have no sprint, so that none gets lost
  const groups = [...[...sprints].reverse(), ''].map((name) => ({ name, here: items.filter((i) => i.sprint === name) }));
  const current = groups.filter(({ here }) => here.some(running));
  const closed = groups.filter((g) => g.name && !current.includes(g) && g.here.some((i) => done.has(i.status)));
  const section = ({ name, here }, note = '') => `\n## ${name ? titled(data, B.SPRINTS, name, 'boards.md') : 'No sprint'}`
    + ` · ${size(here.length)}`
    + (done.size && here.length ? ` · ${tally(here, data).percent}` : '') + `${note}\n\n` + kanban(here, columns, data, 'boards.md', CARDS_MAX, name);
  for (const group of current) s += section(group);
  if (!current.length) s += '\n*No sprint in progress.*\n';
  if (showClosed) {
    for (const group of closed) s += section(group, ' · closed');
  } else if (closed.length) {
    s += '\nClosed sprints: ' + closed.map(({ name, here }) => `${pageLink(B.SPRINTS, name, 'boards.md', titleOf(data, B.SPRINTS, name))} `
      + `(${here.filter((i) => done.has(i.status)).length} done)`).join(' · ') + '\n';
  }
  if (advice.length) {
    s += '\n## 💡 Recommendations\n\n' + advice.map(({ text, folder, names }) => {
      const more = names.length - NAMES_MAX;
      return `- ${text}: ${names.slice(0, NAMES_MAX).map((n) => (folder ? pageLink(folder, n, 'boards.md') : n)).join(', ')}`
        + `${more > 0 ? ` and ${more} more` : ''}\n`;
    }).join('');
  }
  return s;
}

/** The board of one sprint, with all its items. */
function sprintBoard(items, from, data) {
  const { statuses, backlog } = data;
  const columns = statuses.filter((st) => !backlog.has(st) || items.some((i) => i.status === st));
  return kanban(items, columns, data, from);
}

/** "███▒▒░░░░░": what is done, what waits for a review, what is left. */
function blocks(size, done, review, total) {
  const full = Math.floor((size * done) / total);
  return ('█'.repeat(full) + '▒'.repeat(Math.floor((size * (done + review)) / total) - full)).padEnd(size, '░');
}

function tally(here, data) {
  const { statuses, done } = data;
  const counts = statuses.map((s) => here.filter((i) => i.status === s).length);
  const base = here.length;
  const finished = here.filter((i) => done.has(i.status)).length;
  // finished, but not accepted yet: it is not done, and it is not nothing
  const waiting = here.filter((i) => i.status === B.reviewing(data)).length;
  // without a "done" status there is nothing to measure
  const part = done.size && base ? finished / base : null;
  const review = waiting ? ` · ${Math.floor((100 * waiting) / base)} % to review` : '';
  return { counts, percent: part === null ? '—' : `${Math.floor(100 * part)} %${review}`, part, finished, waiting };
}

const byStatus = ({ statuses }) => (a, b) => statuses.indexOf(a.status) - statuses.indexOf(b.status)
  || B.byFile(a.rel, b.rel);

/** The label of a status, leading to the items in it. */
const statusLink = (st, from) => pageLink(B.STATUS, st, from, B.label(st));

/** An epic or a sprint in a table, under its title; cards keep the code. */
const titled = (data, folder, name, from) => (name ? pageLink(folder, name, from, titleOf(data, folder, name)) : '');

/** A status page: its number of items in the navigation, its items below the type and the notes. */
function statusPage(board, file, data) {
  const here = inStatus([...data.items.values()], file.name, data);
  const list = here.length
    ? table(['Item', 'Epic', 'Sprint'], here.map((i) => [card(i, file.rel),
      titled(data, B.EPICS, i.epic, file.rel), titled(data, B.SPRINTS, i.sprint, file.rel)]))
    : '*No item.*\n';
  const epics = new Set(here.map((i) => i.epic).filter(Boolean)).size;
  const summary = { facts: here.length ? [`Items: ${here.length}`, `Epics: ${epics}`] : [] };
  return withList(board, file, data, summary, list, B.label(file.name));
}

/** The user's text between an up to date navigation and list of items. */
function withList(board, file, data, summary, list, heading = file.name) {
  const front = file.text.match(/^---\n[\s\S]*?\n---\n/)?.[0] || '';
  let body = file.text.slice(front.length).replace(B.NAV, '').replace(B.LIST, '\n').replace(/^\n+/, '').trimEnd();
  if (!/^# \S/m.test(body)) body = `# ${heading}${body ? '\n\n' + body : ''}`;
  return (front && front + '\n') + navigation(file.rel, undefined, summary)
    + repairLinks(board, body, file.rel, data) + `\n\n${B.LIST_START}\n\n## Items\n\n${list}\n${B.LIST_END}\n`;
}

const belongs = (field, name) => (i) => (field === 'user'
  ? i.assignees.some((u) => u.name === name) : i[field] === name);

/** One epic, sprint or user page: its figures in the navigation, its items below the user's text. */
function groupPage(board, file, data) {
  const [field, other, folder] = {
    [B.EPICS]: ['epic', 'sprint', B.SPRINTS],
    [B.SPRINTS]: ['sprint', 'epic', B.EPICS],
    [B.USERS]: ['user', 'sprint', B.SPRINTS],
  }[file.kind];
  const here = [...data.items.values()].filter(belongs(field, file.name)).sort(byStatus(data));
  const { counts, percent } = tally(here, data);
  const used = data.statuses.map((s, i) => [B.label(s), counts[i]]).filter(([, n]) => n);
  const summary = { mark: file.kind === B.EPICS ? data.colors.get(file.name) : file.kind === B.USERS && emojiOf(file),
    facts: here.length ? [`Progress: ${percent}`, ...used.map(([s, n]) => `${s}: ${n}`)] : [] };
  if (file.kind === B.SPRINTS) return withList(board, file, data, summary, sprintBoard(here, file.rel, data));
  const list = here.length
    ? table(['Status', 'Item', other === 'sprint' ? 'Sprint' : 'Epic'], here.map((i) => [statusLink(i.status, file.rel),
      card(i, file.rel), titled(data, folder, i[other], file.rel)]))
    : '*No item.*\n';
  return withList(board, file, data, summary, list);
}

/**
 * Epics, Sprints or Users page: a summary table, each name leading to its own page. Only the items
 * of no group are listed here, as they have no page.
 */
function groups(page, title, folder, field, other, names, items, data, extra = '') {
  const mark = (name) => (field === 'user' ? face(data.users.find((u) => u.name === name))
    : field === 'epic' && data.colors.get(name) ? `${data.colors.get(name)} ` : '');
  const list = names.map((name) => ({ name, label: mark(name) + pageLink(folder, name, page, titleOf(data, folder, name)), here: items.filter(belongs(field, name)) }));
  const rest = items.filter((i) => (field === 'user' ? !i.assignees.length : !i[field]));
  const none = { epic: 'No epic', sprint: 'No sprint', user: 'Unassigned' }[field];
  if (rest.length) list.push({ name: none, label: none, here: rest });
  // a total is only worth showing when there are at least two figures to add up
  const sum = data.statuses.length > 1;
  const row = ({ label, here }) => {
    const { counts, percent, part, finished, waiting } = tally(here, data);
    const bar = part === null ? '' : `${blocks(10, finished, waiting, here.length)} `;
    return [label, ...counts, ...(sum ? [here.length] : []), bar + percent];
  };
  const rows = list.map(row);
  // each item counts once, even when its several assignees show it in several rows
  if (list.length > 1) rows.push(row({ label: '**Total**', here: items }));
  let s = start(page, title)
    + table([title.slice(0, -1), ...data.statuses.map((s) => statusLink(s, page)), ...(sum ? ['Total'] : []), 'Progress'], rows) + extra;
  if (rest.length) {
    s += `\n## ${none}\n\n` + table(['Status', 'Item', other === 'epic' ? 'Epic' : 'Sprint'],
      [...rest].sort(byStatus(data)).map((i) => [statusLink(i.status, page), card(i),
        titled(data, other === 'epic' ? B.EPICS : B.SPRINTS, i[other], page)]));
  }
  return s;
}

/**
 * Epics against sprints, a Gantt without dates: each cell shows the done items of an epic in a sprint,
 * one block per item (ten at most).
 */
function roadmap(epics, sprints, items, data) {
  if (!sprints.length || !epics.length) return '';
  const columns = items.some((i) => !i.sprint) ? [...sprints, ''] : sprints;
  const progress = (here) => {
    if (!here.length) return '';
    if (!data.done.size) return String(here.length);
    const done = here.filter((i) => data.done.has(i.status)).length;
    const review = here.filter((i) => i.status === B.reviewing(data)).length;
    return `${blocks(Math.min(10, here.length), done, review, here.length)} ${done}/${here.length}`;
  };
  const rows = [...epics, ''].map((epic) => ({ epic, here: items.filter((i) => i.epic === epic) }))
    .filter(({ epic, here }) => epic || here.length);
  const color = (epic) => (data.colors.get(epic) ? `${data.colors.get(epic)} ` : '');
  return '\n## Roadmap\n\n' + table(
    ['Epic', ...columns.map((s) => titled(data, B.SPRINTS, s, 'epics.md') || 'No sprint')],
    rows.map(({ epic, here }) => [
      epic ? color(epic) + titled(data, B.EPICS, epic, 'epics.md') : 'No epic',
      ...columns.map((s) => progress(here.filter((i) => i.sprint === s))),
    ]));
}

/** Statuses page: a summary table, each name leading to its own page. */
function statusView(items, data) {
  const rows = data.statuses.map((name) => [
    pageLink(B.STATUS, name, 'status.md', titleOf(data, B.STATUS, name)),
    ['backlog', 'done'].find((t) => data[t].has(name)) || 'open',
    items.filter((i) => i.status === name).length,
  ]);
  if (rows.length > 1) rows.push(['**Total**', '', items.length]);
  return start('status.md', 'Status') + table(['Status', 'Type', 'Items'], rows);
}

module.exports = { CODE, LINK, followNames, emojiOf, navigation, expected, groupPage, statusPage, statusView, roadmap, board, groups, table, card, cell, dot, link, start, pagePath, pageLink, titleOf };
