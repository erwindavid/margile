'use strict';
// What "margile watch" asks and understands in its terminal. Nobody has to answer: the board goes on being updated.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const { read, inReview, age } = require('./next');

const MANY = 5; // items to do: from there, choosing what comes first gets hard
const PILE = 3; // items to review: from there, they hold up the rest
const RESULT_MAX = 8; // lines
const IDEAS_MAX = 5;

/** "2026-W53": the week of today, from Monday, in the year that holds its Thursday. */
function week(now = new Date()) {
  const thursday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 4 - (now.getDay() || 7));
  const days = Math.round((thursday - new Date(thursday.getFullYear(), 0, 1)) / 86400000);
  return `${thursday.getFullYear()}-W${String(Math.floor(days / 7) + 1).padStart(2, '0')}`;
}

const today = () => new Date().toLocaleDateString('sv-SE');

/** What is under a "##" heading of a text, undefined without this heading. */
const section = (text, title) => text.replace(B.KEPT, '').match(new RegExp(`^## ${title}[ \\t]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'))?.[1].trim();

/** Adds lines at the end of a section, which is created if needed: before "before" if it is there, else last. */
function addTo(text, title, lines, before = '') {
  const list = text.match(B.LIST)?.index ?? text.length;
  const at = (heading, from = 0) => {
    const found = heading && text.slice(from, list).match(new RegExp(`^## ${heading}[ \\t]*$`, 'm'));
    return found ? from + found.index : -1;
  };
  const start = at(title);
  const next = start < 0 ? at(before) : at('.*', start + 3);
  const end = next < 0 ? list : next;
  let head = text.slice(0, end).trimEnd();
  let rest = text.slice(end).replace(/^\n+/, '');
  if (head.endsWith(B.KEPT)) { // the mark of margile stays last
    head = head.slice(0, -B.KEPT.length).trimEnd();
    rest = `${B.KEPT}\n${rest && `\n${rest}`}`;
  }
  return `${head}\n\n${start < 0 ? `## ${title}\n\n` : ''}${lines}\n${rest && `\n${rest}`}`;
}

/** An empty page, which the next update fills in. */
function create(board, folder, name) {
  const file = path.join(board, folder, `${name}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, '');
  return `${folder}/${name}.md created`;
}

/** What the board seems to need now: [{ key, text, why, choices: [[label, action]] }]. An action returns what to say. */
function needs(board, state, command) {
  const all = read(board);
  const { data } = all;
  const items = [...data.items.values()];
  const list = [];
  const pile = inReview(all);
  if (pile.length >= PILE) {
    list.push({
      key: `review ${today()}`, // asked again the next day
      text: `${pile.length} items wait for your review${pile[0].since ? `, the first one ${age(pile[0].since)}` : ''}: go through them now?`,
      why: 'The ones you accept move to Done, and the progress follows.',
      choices: [['yes, one by one', () => { state.review = { accepted: 0, back: 0, later: [] }; }],
        ['later', () => 'To start when you want: review']],
    });
  }
  for (const { epic, items: [first, ...others] } of B.possibleEpics(data)) {
    list.push({
      key: `epic ${epic.toLowerCase()}`,
      text: `${first.name}${others.length ? ` (+ ${others.length} more)` : ''}: is "${epic}" an epic?`,
      why: 'Its items will be together on one page, with their progress.',
      choices: [[`yes, create ${B.EPICS}/${epic}.md`, () => create(board, B.EPICS, epic)],
        ['no, it is part of the title', () => `"${epic}" stays in the title`]],
    });
  }
  const sprints = [...new Set([...data.folders, ...data.pages.filter((p) => p.kind === B.SPRINTS).map((p) => p.name)])].sort(B.compare);
  const of = (sprint) => items.filter((i) => i.sprint === sprint);
  const isOver = (s) => of(s).length && of(s).every((i) => data.done.has(i.status));
  const blank = (sprint, title) => {
    const page = data.pages.find((p) => p.kind === B.SPRINTS && p.name === sprint);
    return page && section(page.text.replace(B.LIST, '\n'), title) === '';
  };
  const aimless = sprints.find((s) => of(s).some((i) => data.open.has(i.status)) && blank(s, 'Goal'));
  if (aimless) {
    list.push({
      key: `goal ${aimless}`,
      text: `${aimless} has no goal: write one?`,
      why: 'It shows on the page of the sprint, and your AI assistant reads it.',
      choices: [['yes', () => ask(state, { kind: 'Goal', name: aimless })], ['no', () => 'OK, no goal']],
    });
  }
  const over = sprints.filter(isOver).at(-1);
  if (over && blank(over, 'Review')) {
    list.push({
      key: `over ${over}`,
      text: `${over} is over (${of(over).length} item${of(over).length > 1 ? 's' : ''}): write its review?`,
      why: 'One line is enough, such as what worked and what did not.',
      choices: [['yes', () => ask(state, { kind: 'Review', name: over })], ['no', () => 'OK, no review']],
    });
  }
  const waiting = items.filter((i) => i.status === B.planning(data) && !i.sprint).length;
  const left = items.filter((i) => !data.done.has(i.status)).length;
  // a sprint without items has just been created: it waits for them
  if (sprints.every(isOver) && (waiting >= MANY || (over && left))) {
    const last = Math.max(0, ...sprints.map((s) => Number(s.match(/^Sprint (\d{1,6})$/i)?.[1] || 0)));
    const start = (name) => () => `${create(board, B.SPRINTS, name)}\n${ask(state, { kind: 'Goal', name })}`;
    list.push({
      key: `sprint ${over || ''}`,
      text: over ? `No sprint in progress, and ${left} item${left > 1 ? 's' : ''} left: start the next one?` : `${waiting} items to do and no sprint in progress: start one?`,
      why: 'A sprint sets a few items apart, to do first.',
      choices: [...[`Sprint ${last + 1}`, week()].filter((n) => !sprints.includes(n)).map((n) => [n, start(n)]), ['no', () => 'OK, no sprint']],
    });
  }
  const planned = B.planning(data);
  const ideas = items.filter((i) => data.backlog.has(i.status) && !i.duplicate).sort((a, b) => B.byFile(a.rel, b.rel));
  // a board that only holds ideas has not started: nothing is missing
  if (planned && ideas.length && ideas.length < items.length && !items.some((i) => i.status === planned)) {
    const sprint = sprints.filter((s) => !isOver(s)).at(-1);
    const more = ideas.length - IDEAS_MAX;
    list.push({
      key: 'plan',
      text: `Nothing left in ${B.label(planned)}: what comes next?${more > 0 ? ` (+ ${more} more in the backlog)` : ''}`,
      why: 'Your AI assistant takes its next item from there.',
      choices: [...ideas.slice(0, IDEAS_MAX).map((i) => [i.name, () => command(['move', i.name, [planned, sprint].filter(Boolean).join('/')])]),
        ['nothing for now', () => 'OK, nothing for now']],
    });
  }
  return list;
}

/** The next line typed is a text to write somewhere. Returns what to say. */
function ask(state, prompt) {
  state.prompt = prompt;
  return { back: 'What is missing? Type it in one line, or press Enter alone to go back',
    Review: `Review of ${prompt.name}, in one line (Enter alone: not now):`,
    Goal: `Goal of ${prompt.name}, in one line: what will be different at the end? (Enter alone: not now)` }[prompt.kind];
}

const choices = (labels) => labels.map((label, i) => `  ${i + 1}: ${label}\n`).join('');

/**
 * One question at a time, so that "1" has only one meaning. What was answered is not asked again, and each kind of
 * question is explained once, until the end of the process. "run" does a command.
 */
function asker(board, log = console.log, state = { answered: [], explained: [], asked: '', review: null, prompt: null, undo: [] }, run = () => {}) {
  const list = () => needs(board, state, (args) => self.command(args)).filter(({ key }) => !state.answered.includes(key));
  const queue = () => inReview(read(board)).filter((i) => !i.duplicate && !state.review.later.includes(i.name));
  const moveTo = (item, status) => {
    self.command(['move', item.name, status]);
    const now = B.load(board).items.get(item.name);
    return now?.status === status && now;
  };
  const count = (kind) => {
    state.review[kind] += 1;
    state.undo.at(-1).count = kind;
  };
  const self = {
    state,
    /** Does a command, and remembers what it moved, to undo it. */
    command(args) {
      if (args[0] !== 'move') return void run(args);
      const before = B.load(board).items;
      run(args);
      const now = B.load(board).items;
      const moved = [...before.values()].filter((i) => now.has(i.name) && now.get(i.name).rel !== i.rel)
        .map(({ name, rel, text }) => ({ name, rel, text, to: now.get(name).rel, written: now.get(name).text }));
      if (moved.length) state.undo.push({ moved });
    },
    /** "undo": the last move typed here, or made by an answer. */
    undo() {
      const last = state.undo.pop();
      if (!last) return void log('Nothing to undo: only the moves typed here can be');
      const { items } = B.load(board);
      for (const { name, rel, text, to, written } of last.moved) {
        const item = items.get(name);
        const target = path.join(board, rel);
        if (item?.rel !== to || fs.existsSync(target)) {
          log(`${name}: changed since, left where it is`);
          continue;
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.renameSync(path.join(board, item.path), target);
        // with its dates, and without the remark, unless something else was written since
        if (item.text === written) fs.writeFileSync(target, text);
        log(`${name}: back in ${B.place(B.locate(rel))}`);
      }
      if (state.review && last.count) state.review[last.count] -= 1;
      state.asked = '';
    },
    /** Asks what the board needs now, once. */
    look() {
      if (state.prompt) return;
      if (state.review) {
        self.show();
        if (state.review) return;
      }
      const found = list();
      if (found.some(({ key }) => key === state.asked)) return;
      const [first] = found;
      state.asked = first?.key || '';
      if (!first) return;
      const [kind] = first.key.split(' ');
      const why = state.explained.includes(kind) ? '' : `   ${first.why}\n`;
      if (why) state.explained.push(kind);
      const numbers = first.choices.map((_, i) => i + 1);
      log(`❓ ${first.text}\n${why}${choices(first.choices.map(([label]) => label))}`
        + `  Type ${numbers.slice(0, -1).join(', ')} or ${numbers.at(-1)}, or just go on working`);
    },
    /** "review" */
    review() {
      state.review = { accepted: 0, back: 0, later: [] };
      state.asked = '';
    },
    /** "stop" */
    stop() {
      if (state.review) state.review.later = inReview(read(board)).map((i) => i.name);
      else log('There is no review to stop');
    },
    /** Shows the item to review now, once; ends the review after the last one. */
    show() {
      const { accepted, back, later } = state.review;
      const left = queue();
      const [item] = left;
      if (!item) {
        log(accepted + back + later.length ? `Review finished: ${accepted} accepted, ${back} sent back, ${later.length} for later` : 'Nothing to review');
        Object.assign(state, { review: null, asked: '' });
        state.answered.push(`review ${today()}`);
        return;
      }
      if (state.asked === `item ${item.name}`) return;
      state.asked = `item ${item.name}`;
      const data = B.load(board);
      const seen = accepted + back + later.length;
      const result = (section(item.text.replace(B.NAV, ''), 'Result') || '(no result written)').split('\n').filter((l) => l.trim());
      log(`\n👀 ${[item.name, age(item.since), `${seen + 1} of ${seen + left.length}`].filter(Boolean).join(' · ')}\n`
        + result.slice(0, RESULT_MAX).map((l) => `   ${l.trimEnd()}\n`).join('') + (result.length > RESULT_MAX ? '   …\n' : '')
        + `   File: ${path.relative(process.cwd(), path.join(board, item.path))}\n`
        + choices([`accept → ${B.label([...data.done][0] || '?')}`, `send back → ${B.label(started(data))}, with a remark`, 'later'])
        + '  Type 1, 2 or 3, or stop');
    },
    /** A number typed by the user. */
    answer(text) {
      const number = Number(text);
      if (state.review) {
        const item = queue().find((i) => `item ${i.name}` === state.asked);
        if (!item) log('There is no question to answer');
        else if (number === 1) {
          const [done] = B.load(board).done;
          if (!done) log('ERROR  no status has the type "done"');
          else if (moveTo(item, done)) count('accepted');
        } else if (number === 2) log(ask(state, { kind: 'back', name: item.name }));
        else if (number === 3) state.review.later.push(item.name);
        else log('Type a number from 1 to 3');
        return;
      }
      const question = list().find(({ key }) => key === state.asked);
      if (!question) return void log('There is no question to answer');
      const choice = question.choices[number - 1];
      if (!choice) return void log(`Type a number from 1 to ${question.choices.length}`);
      const said = choice[1]();
      if (said) log(said);
      // an item was chosen: the question comes back when there is nothing left again
      if (question.key !== 'plan' || number === question.choices.length) state.answered.push(question.key);
      state.asked = '';
    },
    /** The text that was asked for. */
    write(text) {
      const { kind, name } = state.prompt;
      state.prompt = null;
      if (!text) {
        if (kind === 'back') state.asked = ''; // the item is shown again
        return;
      }
      const all = read(board);
      const { data, me } = all;
      let target;
      if (kind === 'back') {
        target = data.items.get(name) && moveTo(data.items.get(name), started(data));
        if (!target) return;
        count('back');
      } else target = data.pages.find((p) => p.kind === B.SPRINTS && p.name === name);
      if (!target) return void log(`ERROR  ${B.SPRINTS}/${name}.md is gone`);
      const file = path.join(board, target.path);
      const before = fs.readFileSync(file, 'utf8');
      const after = kind === 'back'
        ? addTo(before, 'Q&A', `### ${me?.name || 'Review'}, ${today()}: sent back\n\n${text}`, 'Result') : addTo(before, kind, text);
      fs.writeFileSync(file, after);
      if (kind === 'back') state.undo.at(-1).moved.find((i) => i.name === name).written = after;
      const empty = kind === 'Goal' && ![...data.items.values()].some((i) => i.sprint === name);
      log(`Written in ${target.rel}${empty ? `. Put in the sprint what leads there: move <title> > ${name}` : ''}`);
    },
  };
  return self;
}

/** Where the work goes back to: the first open status after the one where it is planned. */
const started = (data) => data.statuses.find((s) => data.open.has(s) && s !== B.planning(data));

const HELP = `  add An idea                   create an item in the backlog
  move An idea > In Progress    move an item to a status or a sprint
  assign An idea @ME            give an item to someone, or to @nobody
  review                        go through the items that wait for you, one by one
  undo                          take back the last move typed here
  next                          show what waits for you
  check                         show what is wrong
  Ctrl+C                        stop

For several items, use quotes: move "An idea" "Another one" > Sprint 2`;

/** A line typed in the terminal -> the arguments of the command, null if it is not clear. Quotes are only for several items. */
function typed(line) {
  const [, command = '', rest = ''] = line.trim().replace(/^margile\s+/i, '').match(/^(\S+)\s*(.*)$/) || [];
  const name = command.toLowerCase();
  const names = (text) => {
    const quoted = [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1].trim());
    return quoted.length ? quoted : [text.trim()].filter(Boolean);
  };
  if (name === 'next' && /^(@\S.*)?$/.test(rest)) return rest ? [name, rest] : [name];
  if (name === 'check' && !rest) return [name];
  if (name === 'add' && rest) return [name, rest.replace(/^"(.*)"$/, '$1')];
  if (name === 'assign') {
    const at = rest.search(/\s@/);
    return at > 0 ? [name, ...names(rest.slice(0, at)), ...rest.slice(at).trim().split(/\s+(?=@)/)] : null;
  }
  if (name === 'move') {
    const at = rest.lastIndexOf('>');
    const words = [...rest.matchAll(/"([^"]+)"|\S+/g)].map((m) => m[1] || m[0]);
    const parts = at < 0 ? words : [...names(rest.slice(0, at)), ...names(rest.slice(at + 1)).slice(0, 1)];
    // without ">", "move An idea Done" is not clear
    const clear = at < 0 ? words.length === 2 || names(rest).length === words.length : names(rest.slice(0, at)).length && names(rest.slice(at + 1)).length;
    return clear && parts.length > 1 ? [name, ...parts] : null;
  }
  return null;
}

/** Whether what is typed comes to this process: one in the background is stopped by the system if it reads. */
function foreground() {
  if (process.platform === 'win32') return true;
  try {
    return execFileSync('ps', ['-o', 'stat=', '-p', String(process.pid)], { encoding: 'utf8' }).includes('+');
  } catch {
    return false;
  }
}

const TOO_SOON = 300; // ms: a number typed before the question is not its answer

/**
 * Listens to the terminal: "run" does what is typed, "then" updates the board after it. Returns what to call when the
 * board has changed.
 */
function listen(board, run, then) {
  const { stdin, stdout } = process;
  // not for a script, an AI assistant or the VS Code extension
  if (!stdin.isTTY || !stdout.isTTY) return () => {};
  const ask = asker(board, undefined, undefined, run);
  let since = 0;
  let here = false;
  const look = () => {
    if (!here) return;
    const before = ask.state.asked;
    ask.look();
    if (ask.state.asked !== before) since = Date.now();
  };
  const obey = (line) => {
    if (ask.state.prompt) ask.write(line);
    else if (!line) return;
    else if (/^review$/i.test(line)) ask.review();
    else if (/^stop$/i.test(line)) ask.stop();
    else if (/^undo$/i.test(line)) ask.undo();
    else if (/^\d+$/.test(line)) {
      if (Date.now() - since >= TOO_SOON) ask.answer(line);
    } else if (/^(help|\?)$/i.test(line)) console.log(HELP);
    else {
      const args = typed(line);
      if (args) ask.command(args);
      else console.log(`"${line}" is not clear. What you can type:\n\n${HELP}`);
    }
  };
  const place = () => {
    here = foreground();
    if (here) stdin.resume();
    else stdin.pause();
  };
  stdin.setEncoding('utf8').on('data', (text) => {
    for (const line of text.replace(/\n$/, '').split('\n').map((l) => l.trim())) {
      try {
        obey(line);
      } catch (e) {
        console.log(`ERROR  ${e.message}`);
      }
    }
    then();
    look();
  });
  place();
  // stopped with Ctrl+Z, then sent to the background or back
  if (process.platform !== 'win32') process.on('SIGCONT', () => setTimeout(() => { place(); look(); }, 200));
  if (here) console.log('\n  add An idea · move An idea > Done · assign An idea @ME\n  review · undo · next · check · help\n');
  return look;
}

module.exports = { asker, typed, week, listen };
