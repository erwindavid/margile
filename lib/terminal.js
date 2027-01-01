'use strict';
// The commands typed in the terminal of "margile watch", and its only question: whether a name starts with an epic.
// Nobody has to answer: the board goes on being updated.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');

/** Gives other names to files of items, and the links to them follow. "names" is a Map, before -> after. */
function rename(board, names) {
  const { items, pages } = B.load(board);
  const files = [...items.values(), ...pages];
  for (const { path: file, rel } of files) {
    const text = fs.readFileSync(path.join(board, file), 'utf8');
    const after = P.followNames(text, rel, names);
    if (after !== text) fs.writeFileSync(path.join(board, file), after);
  }
  for (const { path: file, rel } of files) {
    if (names.has(rel)) fs.renameSync(path.join(board, file), path.join(board, names.get(rel)));
  }
}

/** A name whose case changes is still the same file on macOS and Windows. */
const sameFile = (a, b) => a.toLowerCase() === b.toLowerCase();
const base = (rel) => path.posix.basename(rel, '.md');

/** Does commands with "run", and remembers the moves they made, to undo them. What was answered is not asked again. */
function session(board, run, log = console.log, state = { moves: [], answered: [], asked: '' }) {
  const possible = () => B.possibleEpics(B.load(board)).filter(({ epic }) => !state.answered.includes(epic.toLowerCase()));
  return {
    state,
    /** Asks about one name at a time, once, so that "1" has only one meaning. */
    look() {
      const found = possible();
      if (found.some(({ epic }) => epic.toLowerCase() === state.asked)) return;
      state.asked = found[0]?.epic.toLowerCase() || '';
      if (!found.length) return;
      const [{ epic, items: [first, ...others] }] = found;
      log(`❓ ${first.name}${others.length ? ` and ${others.length} more` : ''}: epic "${epic}"? 1 yes · 2 no · 3 other name`);
    },
    /** "1", "2", or "3 HAB": the epic gets this name, and so do its items. */
    answer(text) {
      const found = possible().find(({ epic }) => epic.toLowerCase() === state.asked);
      if (!found) return void log('There is no question to answer');
      const [, number, typedName] = text.trim().match(/^(\d+)\s*(.*)$/);
      const wanted = B.nfc(typedName.replace(/\.md$/i, '').replace(/\s+/g, ' ').trim());
      if (!/^[123]$/.test(number) || (number !== '3' && wanted)) return void log('Type 1, 2, or 3 and a name, as in: 3 HAB');
      if (number === '3' && !wanted) return void log('Type the name after 3, as in: 3 HAB');
      const said = [];
      if (number === '2') said.push('OK, just a title');
      else {
        const data = B.load(board);
        const epic = number === '1' ? found.epic : data.epics.find((e) => e.toLowerCase() === wanted.toLowerCase()) || wanted;
        if (number === '3' && (/^[._]|[\\/:*?"<>|@]/.test(epic) || B.parseName(`${epic} - x`, [epic]).epic !== epic)) return void log(`"${epic}" cannot be the name of an epic`);
        const names = new Map();
        if (epic !== found.epic) {
          // those that are done too: they belong to the same epic
          for (const { name, rel, epic: known, users } of data.items.values()) {
            if (known || B.possibleEpic(name).toLowerCase() !== state.asked) continue;
            const title = [`${epic} - ${B.parseName(rel, [found.epic]).name}`, ...users.filter((u) => rel.includes(`@${u}`)).map((u) => `@${u}`)].join(' ');
            names.set(rel, path.posix.join(path.posix.dirname(rel), `${title}.md`));
          }
        }
        for (const [rel, to] of names) {
          if (fs.existsSync(path.join(board, to)) && !sameFile(rel, to)) return void log(`${to} already exists`);
        }
        const page = `${B.EPICS}/${epic}.md`;
        if (!data.epics.includes(epic)) {
          fs.mkdirSync(path.join(board, B.EPICS), { recursive: true });
          fs.writeFileSync(path.join(board, page), ''); // the next update fills it in
          said.push(`${page} created`);
        }
        if (names.size) {
          rename(board, names);
          const [[from, to]] = names;
          said.push(`${base(from)} → ${base(to)}${names.size > 1 ? ` and ${names.size - 1} more` : ''}`);
          state.moves.push([...names].map(([rel, now]) => ({ name: B.parseName(now, [epic]).name, rel, to: now })));
        }
      }
      log(said.join(' · '));
      state.answered.push(state.asked);
      state.asked = '';
    },
    command(args) {
      if (args[0] !== 'move') return void run(args);
      const before = B.load(board).items;
      run(args);
      const now = B.load(board).items;
      const moved = [...before.values()].filter((i) => now.has(i.name) && now.get(i.name).rel !== i.rel)
        .map(({ name, rel, text }) => ({ name, rel, text, to: now.get(name).rel, written: now.get(name).text }));
      if (moved.length) state.moves.push(moved);
    },
    /** Takes back the last move typed here. */
    undo() {
      const last = state.moves.pop();
      if (!last) return void log('Nothing to undo: only the moves typed here can be');
      const { items } = B.load(board);
      for (const { name, rel, text, to, written } of last) {
        const item = items.get(name);
        const target = path.join(board, rel);
        if (item?.rel !== to || (fs.existsSync(target) && !sameFile(rel, to))) {
          log(`${name}: changed since, left where it is`);
          continue;
        }
        if (base(rel) !== base(to)) {
          rename(board, new Map([[to, rel]]));
          log(`${base(to)} → ${base(rel)}`);
          continue;
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.renameSync(path.join(board, item.path), target);
        // with its dates, unless something else was written since
        if (item.text === written) fs.writeFileSync(target, text);
        log(`${name}: back in ${B.place(B.locate(rel))}`);
      }
    },
  };
}

const HELP = `  add An idea                   create an item in the backlog
  move An idea > In Progress    move an item to a status or a sprint
  assign An idea @ME            give an item to someone, or to @nobody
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
  const typing = session(board, run);
  let since = 0;
  let here = false;
  const look = () => {
    if (!here) return;
    const before = typing.state.asked;
    typing.look();
    if (typing.state.asked !== before) since = Date.now();
  };
  const obey = (line) => {
    if (!line) return;
    if (/^undo$/i.test(line)) typing.undo();
    else if (/^\d+(\s|$)/.test(line)) {
      if (Date.now() - since >= TOO_SOON) typing.answer(line);
    } else if (/^(help|\?)$/i.test(line)) console.log(HELP);
    else {
      const args = typed(line);
      if (args) typing.command(args);
      else console.log(`"${line}" is not clear. What you can type:\n\n${HELP}`);
    }
  };
  const place = () => {
    here = foreground();
    if (here) stdin.resume();
    else stdin.pause();
  };
  stdin.setEncoding('utf8').on('data', (text) => {
    for (const line of text.split('\n').map((l) => l.trim())) {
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
  if (here) console.log('\n  add An idea · move An idea > Done · assign An idea @ME\n  undo · next · check · help\n');
  return look;
}

module.exports = { session, typed, listen };
