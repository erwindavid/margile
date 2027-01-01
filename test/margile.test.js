'use strict';
const test = require('node:test');
const { execFileSync, spawn } = require('node:child_process');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { changesOf, contentAt } = require('../lib/history');
// the same tests for both versions: "MARGILE_PYTHON=python3 npm test" for the one in Python
const version = process.env.MARGILE_PYTHON ? require('../python/compare') : {
  ...require('../lib/update'), ...require('../lib/history'), ...require('../lib/cli'), ...require('../lib/board'), ...require('../lib/next'), ...require('../lib/ask'),
  command: [process.execPath, path.join(__dirname, '..', 'bin', 'margile.js')],
};
const { update, renameStatus, events, cited, commitUrl, main, parseName, reminder, asker, typed, week } = version;
const watch = (board) => spawn(version.command[0], [...version.command.slice(1), 'watch', board], { env: version.environment });

test('both versions have the same number', () => {
  const python = fs.readFileSync(path.join(__dirname, '..', 'python', 'margile', '__init__.py'), 'utf8');
  assert.strictEqual(python.match(/__version__ = "(.*)"/)[1], require('../package.json').version);
});

/** A board in a folder of its own, with a page for each of these epics. */
function makeBoard(t, ...epics) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'margile-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (rel) => path.join(root, rel);
  const board = {
    at,
    write(rel, text) {
      fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
      fs.writeFileSync(at(rel), text);
    },
    read: (rel) => fs.readFileSync(at(rel), 'utf8'),
    has: (rel) => fs.existsSync(at(rel)),
    update: () => update(root, () => {}),
    move(from, folder) {
      fs.mkdirSync(at(folder), { recursive: true });
      fs.renameSync(at(from), at(`${folder}/${path.basename(from)}`));
      return board.update();
    },
  };
  for (const epic of epics) board.write(`_Epics/${epic}.md`, `# ${epic}\n`);
  return board;
}

test('any file name is an item; prefixes and folders create pages', (t) => {
  const b = makeBoard(t, 'AUTH');
  b.write('1 Backlog/AUTH-Login page.md', 'My text\n');
  b.write('1 Backlog/just an idea.md', 'See [login](Login%20page.md).\n');
  fs.mkdirSync(b.at('2 To Do/Spring cleanup'), { recursive: true });
  assert.strictEqual(b.update(), 0);
  assert.ok(b.has('_Epics/AUTH.md'));
  assert.ok(b.has('_Sprints/Spring cleanup.md'));
  assert.match(b.read('1 Backlog/AUTH-Login page.md'), /\[AUTH\]\(\.\.\/_Epics\/AUTH\.md\)-Login page\.md\n[\s\S]*My text\n$/);
  assert.match(b.read('1 Backlog/just an idea.md'), /\[login\]\(AUTH-Login%20page\.md\)/);
  assert.match(b.read('epics.md'), /No epic/);
  assert.match(b.read('status.md'), /\| \[Backlog\]\(_Status\/1%20Backlog\.md\) \| backlog \| 2 \|/);
  assert.match(b.read('1 Backlog/AUTH-Login page.md'),
    /\[Status\]\(\.\.\/status\.md\) \| \[Sprints\]\S+ \| \[Epics\].*\n\n\S+ \[1 Backlog\]\(\.\.\/_Status\/1%20Backlog\.md\) \/ \[AUTH\]\S+-Login page\.md\n\nAssignee: · Created: /);
});

test('file content is never read as data, and front matter is kept', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/Item.md', '---\ntitle: Other\npriority: 1\n---\n\n# Heading\n');
  b.update();
  assert.match(b.read('_Status/1 Backlog.md'), /\[Item\]/);
  assert.doesNotMatch(b.read('_Status/1 Backlog.md'), /Other|Heading/);
  assert.ok(b.read('1 Backlog/Item.md').startsWith('---\ntitle: Other\n'));
});

test('a status change keeps the sprint and the links; the backlog removes it', (t) => {
  const b = makeBoard(t, 'AUTH');
  b.write('2 To Do/S (1)/AUTH-One.md', 'One\n');
  b.write('1 Backlog/Two.md', '[one](One.md)\n');
  b.update();
  b.move('2 To Do/S (1)/AUTH-One.md', '3 In Progress');
  assert.ok(b.has('3 In Progress/S (1)/AUTH-One.md'));
  assert.match(b.read('1 Backlog/Two.md'), /3%20In%20Progress\/S%20%281%29\/AUTH-One\.md/);
  b.move('3 In Progress/S (1)/AUTH-One.md', '1 Backlog');
  assert.ok(b.has('1 Backlog/AUTH-One.md'));
  assert.doesNotMatch(b.read('1 Backlog/AUTH-One.md'), /Sprint:/);
});

test('problems are reported and nothing is overwritten', (t) => {
  const b = makeBoard(t, 'X');
  b.write('1 Backlog/Same.md', 'a\n');
  b.write('3 In Progress/X-Same.md', 'b\n');
  b.write('lost.md', 'c\n');
  assert.strictEqual(b.update(), 1);
  assert.match(b.read('boards.md'), /already named "Same"/);
  assert.match(b.read('boards.md'), /lost\.md: move it into a status folder/);
  assert.ok(b.has('1 Backlog/Same.md') && b.has('3 In Progress/X-Same.md'));
});

test('an empty new file is left alone, and a second run changes nothing', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/New.md', '');
  b.write('2 To Do/A/B-Item.md', 'x\n');
  b.update();
  const before = b.read('2 To Do/A/B-Item.md');
  b.update();
  assert.strictEqual(b.read('1 Backlog/New.md'), '');
  assert.strictEqual(b.read('2 To Do/A/B-Item.md'), before);
});

test('history events ignore navigation noise', () => {
  assert.deepStrictEqual(events({
    '-': { file: '2 To Do/S1/A-x.md', lines: ['[Backlog](../backlog.md)', 'Epic: [A](../_Epics/A.md)'] },
    '+': { file: '5 Done/S1/A-x.md', lines: [] },
  }), ['To Do → **Done**']);
});

test('init creates an empty board and never overwrites', (t) => {
  const b = makeBoard(t);
  b.write('.vscode/settings.json', '{}');
  t.mock.method(console, 'log', () => {});
  assert.strictEqual(main(['init', b.at('.')]), 0);
  assert.strictEqual(b.read('.vscode/settings.json'), '{}');
  assert.ok(b.has('.vscode/tasks.json') && b.has('board/boards.md') && b.has('board/.gitignore'));
  assert.strictEqual(main(['init', b.at('.')]), 1);
});

test('items get a heading from their name, without the epic, only once', (t) => {
  const b = makeBoard(t, 'IMM');
  b.write('1 Backlog/IMM-01 End process.md', '# 01 End process\n\nText\n');
  b.update();
  b.update();
  const text = b.read('1 Backlog/IMM-01 End process.md');
  assert.strictEqual(text.match(/^# .*$/gm).join(), '# 01 End process');
  assert.match(text, /# 01 End process\n\n\[\/\/\]: # \(\/navigation\)\n\nText\n$/);
});

test('creation date and author are written once, then kept', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/Item.md', 'x\n');
  b.update();
  assert.match(b.read('1 Backlog/Item.md'), /Created: \d{4}-\d\d-\d\d by \[\S+\]\(\.\.\/_Users\//);
  b.write('1 Backlog/Item.md', b.read('1 Backlog/Item.md').replace(/Created: .*/, 'Created: 2020-01-02 by Someone'));
  b.move('1 Backlog/Item.md', '3 In Progress');
  assert.match(b.read('3 In Progress/Item.md'), /Created: 2020-01-02 by \[Someone\]\(\.\.\/_Users\/Someone\.md\)/);
});

test('an epic with a page is found in any case, before a visible separator', () => {
  const epics = ['Avion', 'Avion de ligne', 'Été', 'IMM', '2FA', 'HOM'];
  const of = (name) => { const { epic, name: title } = parseName(`${name}.md`, epics); return `${epic}|${title}`; };
  for (const [name, wanted] of [['Avion - moteur', 'Avion|moteur'], ['avion - moteur', 'Avion|moteur'], ['Avion- moteur', 'Avion|moteur'], ['Avion-moteur', '|Avion-moteur'], ['Avion-cargo - moteur', '|Avion-cargo - moteur'], ['Avion_moteur', 'Avion|moteur'],
    ['AVION: moteur', 'Avion|moteur'], ['AVION moteur', '|AVION moteur'], ['Avion de ligne - moteur', 'Avion de ligne|moteur'],
    ['été - Plan', 'Été|Plan'], ['hom-Plan', 'HOM|Plan'], ['2FA-Setup', '2FA|Setup'], ['Imm-RP', 'IMM|RP'], ['IMM RP', '|IMM RP'], ['BUG-Plan', '|BUG-Plan'],
    ['Avion en papier', '|Avion en papier'], ['Avions - moteur', '|Avions - moteur'], ['Avion -', '|Avion -'], ['Avion', '|Avion'],
    ['Bateau - voile', '|Bateau - voile']]) assert.strictEqual(of(name), wanted, name);
  assert.strictEqual(parseName('A new idea.md').epic, '');
  assert.strictEqual(parseName('Avion - x.md', ['avion', 'Avion']).epic, 'Avion', 'the same case comes first');
});

test('the page of an epic, once created, takes its items; links and history follow', (t) => {
  const b = makeBoard(t);
  const git = (...args) => execFileSync('git', ['-C', b.at('.'), '-c', 'user.name=Jo', '-c', 'user.email=jo@example.com', ...args], { stdio: 'ignore' });
  b.write('1 Backlog/Avion - moteur.md', 'x\n');
  b.write('1 Backlog/Avion en papier.md', 'See [it](Avion%20-%20moteur.md)\n');
  b.write('2 To Do/Other.md', 'x\n');
  b.update();
  assert.match(b.read('1 Backlog/Avion - moteur.md'), /\n# Avion - moteur\n/);
  git('init');
  git('add', '.');
  git('commit', '-m', 'one');
  b.update();
  b.write('_Epics/Avion.md', '');
  assert.strictEqual(b.move('1 Backlog/Avion - moteur.md', '2 To Do'), 0);
  const text = b.read('2 To Do/Avion - moteur.md');
  assert.match(text, /\[Avion\]\(\.\.\/_Epics\/Avion\.md\) - moteur\.md\n[\s\S]*\n# moteur\n/);
  assert.doesNotMatch(text, /# Avion - moteur/);
  assert.match(b.read('1 Backlog/Avion en papier.md'), /\n# Avion en papier\n[\s\S]*\[it\]\(\.\.\/2%20To%20Do\/Avion%20-%20moteur\.md\)/);
  assert.match(b.read('epics.md'), /\[Avion\]\(_Epics\/Avion\.md\)/);
  assert.deepStrictEqual(fs.readdirSync(b.at('_Epics')), ['Avion.md']);
  assert.doesNotMatch(b.read('boards.md'), /Epics without a label/, 'its name is already a word');
  git('add', '.');
  git('commit', '-m', 'two');
  b.update();
  assert.match(b.read('history.md'), /\[moteur\]\([^)]*\) \| Backlog → \*\*To Do\*\*/);
  assert.doesNotMatch(b.read('history.md'), /epic: none/);
  // written by hand, without items: margile did not make it, so it stays
  b.write('_Epics/Bateau.md', '# Bateau\n');
  b.update();
  assert.ok(b.has('_Epics/Bateau.md'));
});

test('an epic without a page is offered on the board, until its items are done', (t) => {
  const b = makeBoard(t, 'AUTH');
  for (const name of ['Habitat - Move', 'habitat - Paint', 'HOM-Plan', 'API-HOM-Plan', 'AUTH-Login', 'Ice-cream', 'T-shirt', 'API design',
    'Plane ticket', '2026-12-25 - notes', 'What I would like to do - later', 'Trip – Rome']) b.write(`1 Backlog/${name}.md`, 'x\n');
  b.update();
  assert.match(b.read('boards.md'), /\n- Names that could start with an epic, create its empty page to group them: `_Epics\/API\.md`, `_Epics\/Habitat\.md`, `_Epics\/HOM\.md`, `_Epics\/Trip\.md`\n/);
  assert.deepStrictEqual(fs.readdirSync(b.at('_Epics')), ['AUTH.md'], 'nothing is created');
  b.write('_Epics/Habitat.md', '');
  for (const name of ['HOM-Plan', 'API-HOM-Plan', 'Trip – Rome']) b.move(`1 Backlog/${name}.md`, '5 Done');
  assert.doesNotMatch(b.read('boards.md'), /could start with an epic/);
  assert.match(b.read('_Epics/Habitat.md'), /\[Move\][\s\S]*\[Paint\]/);
});

test('watch asks one question at a time, which nobody has to answer', (t) => {
  const b = makeBoard(t);
  for (const name of ['Habitat - Move', 'Habitat - Paint', 'Lyon - Paris']) b.write(`1 Backlog/${name}.md`, '');
  b.update();
  const said = [];
  const ask = asker(b.at('.'), (l) => said.push(l));
  ask.answer('1');
  assert.match(said.pop(), /no question/);
  ask.look();
  assert.strictEqual(said[0], `❓ Habitat - Move (+ 1 more): is "Habitat" an epic?
   Its items will be together on one page, with their progress.
  1: yes, create _Epics/Habitat.md
  2: no, it is part of the title
  Type 1 or 2, or just go on working`);
  ask.look();
  assert.strictEqual(said.length, 1, 'asked once');
  for (const n of ['0', '3']) {
    ask.answer(n);
    assert.match(said.at(-1), /from 1 to 2/);
  }
  ask.answer('1');
  assert.ok(b.has('_Epics/Habitat.md'));
  b.update();
  ask.look();
  assert.match(said.at(-1), /^❓ Lyon - Paris: is "Lyon" an epic\?\n {2}1: /, 'explained once');
  ask.answer('2');
  ask.look();
  assert.match(said.at(-1), /"Lyon" stays in the title/, 'a "no" is remembered');
  assert.ok(!b.has('_Epics/Lyon.md'));
  b.write('1 Backlog/HOM-Plan.md', '');
  ask.look();
  assert.strictEqual(ask.state.asked, 'epic hom');
  fs.rmSync(b.at('1 Backlog/HOM-Plan.md'));
  ask.look();
  assert.strictEqual(ask.state.asked, '', 'a question with no reason left is dropped');
});

test('watch offers a sprint when many items wait, and none is in progress', (t) => {
  const b = makeBoard(t);
  for (const s of ['1 Backlog', '2 To Do', '3 In Progress', '5 Done']) fs.mkdirSync(b.at(s));
  const said = [];
  const fresh = () => asker(b.at('.'), (l) => said.push(l));
  for (const n of [1, 2, 3, 4]) b.write(`2 To Do/Item ${n}.md`, 'x\n');
  b.update();
  fresh().look();
  assert.strictEqual(said.length, 0, 'a few items need no sprint');
  b.write('2 To Do/Item 5.md', 'x\n');
  b.update();
  const ask = fresh();
  ask.look();
  assert.match(said[0], new RegExp(`5 items to do and no sprint in progress: start one\\?\\n {3}A sprint sets .*\\n {2}1: Sprint 1\\n {2}2: ${week()}\\n {2}3: no\\n {2}Type 1, 2 or 3,`));
  ask.answer('1');
  assert.match(said.at(-1), /_Sprints\/Sprint 1\.md created\nGoal of Sprint 1, in one line/);
  b.update();
  ask.look();
  assert.match(said.at(-1), /Goal of/, 'nothing else is asked meanwhile');
  ask.write('Customers can pay');
  assert.match(said.at(-1), /Written in _Sprints\/Sprint 1\.md\. Put in the sprint what leads there: move <title> > Sprint 1/);
  assert.match(b.read('_Sprints/Sprint 1.md'), /\n## Goal\n\nCustomers can pay\n\n## Review\n\n\[/);
  assert.ok(b.has('2 To Do/Sprint 1') && b.has('2 To Do/Item 1.md'), 'the user chooses the items');
  const count = said.length;
  fresh().look();
  assert.strictEqual(said.length, count, 'the new sprint waits for its items');
  b.write('2 To Do/Item 6.md', 'x\n');
  b.move('2 To Do/Item 1.md', '5 Done/Sprint 1');
  const again = fresh();
  again.look();
  assert.match(said.at(-1), /Sprint 1 is over \(1 item\): write its review\?/);
  again.answer('1');
  again.write('Paid, but too slow');
  assert.match(b.read('_Sprints/Sprint 1.md'), /\n## Review\n\nPaid, but too slow\n\n\[[\s\S]*## Items/);
  again.look();
  assert.match(said.at(-1), /No sprint in progress, and 5 items left: start the next one\?[\s\S]*1: Sprint 2\n/);
  again.answer('3');
  again.look();
  assert.strictEqual(said.at(-1), 'OK, no sprint');
});

test('review goes through the items that wait, one by one', (t) => {
  const b = makeBoard(t);
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  for (const s of ['1 Backlog', '2 To Do', '3 In Progress', '4 In Review', '5 Done', '6 Dropped']) fs.mkdirSync(b.at(s));
  b.write('4 In Review/S1/AA.md', '## Result\n\nIt works.\n\n- **Try:** run it\n\n## Notes\n\nhidden\n');
  b.write('4 In Review/S1/BB.md', 'Goal\n\n## Q&A\n\n### AI: Red?\nYes.\n\n## Result\n\nRed.\n');
  b.write('4 In Review/CC.md', 'x\n');
  b.write('4 In Review/DD.md', 'x\n');
  b.update();
  const ask = asker(b.at('.'), (l) => said.push(l), undefined, (args) => main([...args], b.at('.')));
  const last = (pattern, why) => assert.match(said.at(-1), pattern, why);
  const step = (method, ...args) => { ask[method](...args); b.update(); ask.look(); };
  ask.look();
  last(/^❓ 4 items wait for your review: go through them now\?\n {3}The ones you accept/);
  step('answer', '1');
  last(/^\n👀 AA · 1 of 4\n {3}It works\.\n {3}- \*\*Try:\*\* run it\n {3}File: .*AA\.md\n {2}1: accept → Done\n {2}2: send back → In Progress, with a remark\n {2}3: later\n/, 'only its result');
  const count = said.length;
  ask.look();
  assert.strictEqual(said.length, count, 'shown once');
  step('answer', '1');
  assert.ok(b.has('5 Done/S1/AA.md'));
  last(/👀 BB · 2 of 4/);
  step('answer', '7');
  last(/from 1 to 3/);
  step('answer', '2');
  last(/What is missing\?/);
  step('write', '');
  last(/👀 BB/, 'an empty line goes back');
  step('answer', '2');
  ask.write('1 more red');
  assert.match(b.read('3 In Progress/S1/BB.md'), /\n## Q&A\n\n### AI: Red\?\nYes\.\n\n### \S.*, \d{4}-\d\d-\d\d: sent back\n\n1 more red\n\n## Result\n\nRed\.\n$/);
  b.update();
  ask.look();
  last(/👀 CC · 3 of 4\n {3}\(no result written\)/);
  step('answer', '3');
  step('answer', '3');
  assert.deepStrictEqual([said.includes('Review finished: 1 accepted, 1 sent back, 2 for later'), ask.state.review], [true, null]);
  step('review');
  last(/👀 CC · 1 of 2/);
  step('answer', '2');
  ask.write('Say more');
  assert.match(b.read('3 In Progress/CC.md'), /\nx\n\n## Q&A\n\n### .*: sent back\n\nSay more\n$/, 'the section is created');
  b.update();
  ask.look();
  step('stop');
  assert.ok(said.includes('Review finished: 0 accepted, 1 sent back, 1 for later'));
  step('stop');
  last(/no review to stop/);
});

test('undo takes back the moves typed in watch, one by one', (t) => {
  const b = makeBoard(t, 'AA');
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  for (const s of ['1 Backlog', '2 To Do', '3 In Progress', '4 In Review', '5 Done']) fs.mkdirSync(b.at(s));
  b.write('4 In Review/S1/AA-One.md', 'x\n\n## Result\n\nFine.\n');
  b.write('2 To Do/S1/AA-Two.md', 'x\n');
  b.update();
  const old = b.read('4 In Review/S1/AA-One.md').replace(/( · \[Commits)/, ' · Status changed: 2026-01-02 10:00$1');
  b.write('4 In Review/S1/AA-One.md', old);
  b.update();
  const ask = asker(b.at('.'), (l) => said.push(l), undefined, (args) => main([...args], b.at('.')));
  const step = (method, ...args) => { ask[method](...args); b.update(); };
  step('undo');
  assert.match(said.at(-2) + said.at(-1), /Nothing to undo/);
  step('command', ['move', 'AA', 'Done']);
  assert.ok(b.has('5 Done/S1/AA-One.md') && b.has('5 Done/S1/AA-Two.md'));
  step('undo');
  assert.ok(said.includes('One: back in In Review/S1'));
  assert.strictEqual(b.read('4 In Review/S1/AA-One.md'), old, 'with its dates');
  assert.ok(b.has('2 To Do/S1/AA-Two.md'));
  step('review');
  ask.look();
  step('answer', '2');
  step('write', 'Not yet');
  assert.match(b.read('3 In Progress/S1/AA-One.md'), /Not yet/);
  step('undo');
  assert.strictEqual(b.read('4 In Review/S1/AA-One.md'), old, 'without the remark');
  ask.look();
  assert.match(said.at(-1), /👀 One .*1 of 1/, 'it is shown again');
  step('answer', '1');
  b.write('5 Done/S1/AA-One.md', `${b.read('5 Done/S1/AA-One.md')}more\n`);
  step('undo');
  assert.match(b.read('4 In Review/S1/AA-One.md'), /\nmore\n$/, 'what was written since is kept');
  step('command', ['move', 'One', 'Done']);
  b.move('5 Done/S1/AA-One.md', '3 In Progress/S1');
  step('undo');
  assert.ok(b.has('3 In Progress/S1/AA-One.md') && said.includes('One: changed since, left where it is'));
});

test('watch asks for a missing goal, and for what comes next', (t) => {
  const b = makeBoard(t);
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  for (const s of ['1 Backlog', '2 To Do', '3 In Progress', '5 Done']) fs.mkdirSync(b.at(s));
  const ask = asker(b.at('.'), (l) => said.push(l), undefined, (args) => main([...args], b.at('.')));
  const last = (pattern, why) => assert.match(said.at(-1), pattern, why);
  const step = (method, ...args) => { ask[method](...args); b.update(); ask.look(); };
  for (const n of [1, 2, 3, 4, 5, 6]) b.write(`1 Backlog/Idea ${n}.md`, '');
  b.update();
  ask.look();
  assert.strictEqual(ask.state.asked, '', 'only ideas: nothing has started');
  b.write('3 In Progress/S1/Work.md', 'x\n');
  b.update();
  ask.look();
  last(/^❓ S1 has no goal: write one\?\n {3}It shows on/);
  ask.answer('1');
  ask.write('It pays');
  last(/^Written in _Sprints\/S1\.md$/);
  b.update();
  ask.look();
  last(/^❓ Nothing left in To Do: what comes next\? \(\+ 1 more in the backlog\)\n.*\n {2}1: Idea 1\n[\s\S]* {2}5: Idea 5\n {2}6: nothing for now\n/);
  step('answer', '2');
  assert.ok(b.has('2 To Do/S1/Idea 2.md'), 'in the sprint in progress');
  assert.strictEqual(ask.state.asked, '');
  b.move('2 To Do/S1/Idea 2.md', '5 Done');
  ask.look();
  last(/what comes next\?\n {2}1: Idea 1\n {2}2: Idea 3\n/, 'asked again once it is empty');
  step('answer', '6');
  assert.strictEqual(ask.state.asked, '');
});

test('what waits for a review shows in the progress, apart from what is done', (t) => {
  const b = makeBoard(t, 'AA');
  for (const s of ['2 To Do', '3 In Progress']) fs.mkdirSync(b.at(s));
  b.write('5 Done/S1/AA-One.md', 'x\n');
  for (const n of ['Two', 'Three']) b.write(`4 In Review/S1/AA-${n}.md`, 'x\n');
  b.write('2 To Do/S1/AA-Four.md', 'x\n');
  b.update();
  assert.match(b.read('boards.md'), /S1\]\(\S+\) · 4 items · 25 % · 50 % to review\n/);
  assert.match(b.read('_Epics/AA.md'), /\nProgress: 25 % · 50 % to review · To Do: 1/);
  assert.match(b.read('epics.md'), /\| ██▒▒▒▒▒░░░ 25 % · 50 % to review \|[\s\S]*## Roadmap[\s\S]*\| █▒▒░ 1\/4 \|/);
});

test('the week of a sprint follows ISO 8601', { skip: Boolean(process.env.MARGILE_PYTHON) }, () => {
  for (const [day, name] of [['2026-12-31', '2026-W53'], ['2027-01-03', '2026-W53'], ['2027-01-04', '2027-W01'], ['2024-12-30', '2025-W01'], ['2026-07-01', '2026-W27']]) {
    assert.strictEqual(week(new Date(`${day}T12:00`)), name);
  }
});

test('commands are typed in watch without "margile", and quotes only for several items', () => {
  for (const [line, args] of [
    ["add L'idée: a \"good\" one", ['add', "L'idée: a \"good\" one"]], ['margile add "Buy milk"', ['add', 'Buy milk']], ['add', null],
    ['move Buy milk > In Progress', ['move', 'Buy milk', 'In Progress']], ['MOVE Milk Done', ['move', 'Milk', 'Done']],
    ['move "Buy milk" "In Progress"', ['move', 'Buy milk', 'In Progress']], ['move "A b" "C d" > To Do/Sprint 2', ['move', 'A b', 'C d', 'To Do/Sprint 2']],
    ['move "A b" "C d" "Done"', ['move', 'A b', 'C d', 'Done']], ['move Buy milk Done', null], ['move Milk', null], ['move > Done', null], ['move Milk >', null],
    ['assign Buy milk @ME @Jane Doe', ['assign', 'Buy milk', '@ME', '@Jane Doe']], ['assign "A b" "C" @nobody', ['assign', 'A b', 'C', '@nobody']],
    ['assign @ME', null], ['assign Milk', null], ['next', ['next']], ['next @AI', ['next', '@AI']], ['next AI', null], ['check', ['check']], ['hello', null], ['', null],
  ]) assert.deepStrictEqual(typed(line), args, line);
});

test('add creates an item in the backlog, with its header', (t) => {
  const b = makeBoard(t, 'Habitat');
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  for (const s of ['1 Backlog', '2 To Do', '5 Done']) fs.mkdirSync(b.at(s));
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('.'));
  assert.strictEqual(main(['add', 'habitat - Déménager']), 0);
  assert.match(said[0], /^Added: 1 Backlog.habitat - Déménager\.md$/);
  assert.match(b.read('1 Backlog/habitat - Déménager.md'), /\[Habitat\]\(\S+\) - Déménager\.md\n\nAssignee: · Created: [\s\S]*\n# Déménager\n/);
  assert.strictEqual(main(['add', 'Buy', ' milk.md']), 0, 'without quotes');
  assert.ok(b.has('1 Backlog/Buy milk.md'));
  assert.ok(!said.some((l) => /an epic\?/.test(l)));
  assert.strictEqual(main(['add', 'Garden - Plant']), 0);
  assert.match(said.at(-1), /^Is "Garden" an epic\? To create it, add an empty file: _Epics.Garden\.md$/);
  for (const [title, why] of [['DÉMÉNAGER', /already named "Déménager" \(1 Backlog/], ['a/b', /cannot contain "\/"/], ['.hidden', /cannot start with "\."/], [' ', /write a title/]]) {
    assert.strictEqual(main(['add', title]), 1, title);
    assert.match(said.at(-1), why);
  }
  for (const args of [[], ['--help']]) assert.strictEqual(main(['add', ...args]), 2);
  assert.strictEqual(fs.readdirSync(b.at('1 Backlog')).length, 3);
});

test('statuses and sprints are whatever folders exist', (t) => {
  const b = makeBoard(t);
  b.write('A Ideas/S1/One.md', 'x\n');
  b.write('B Doing/Two.md', 'y\n');
  b.write('C Shipped/Three.md', 'z\n');
  b.update();
  assert.match(b.read('boards.md'), /## \[S1\][\s\S]*\| \[A Ideas\]\(\S+\) \(1\) \| \[B Doing\]\(\S+\) \(0\)[\s\S]*## No sprint/);
  assert.ok(!b.has('1 Backlog'));
  assert.match(b.read('_Sprints/S1.md'), / · A Ideas: 1\n/);
  assert.match(b.read('sprints.md'), /\| Sprint \| \[A Ideas\]\(\S+\) \| \[B Doing\]\(\S+\) \| \[C Shipped\]\(\S+\) \| Total \| Progress \|/);
  fs.renameSync(b.at('A Ideas/S1'), b.at('A Ideas/S2'));
  fs.renameSync(b.at('B Doing'), b.at('B Now'));
  b.update();
  assert.ok(b.has('_Sprints/S2.md') && !b.has('_Sprints/S1.md') && !b.has('B Doing'));
  assert.match(b.read('A Ideas/S2/One.md'), / \/ \[S2\]\(\.\.\/\.\.\/_Sprints\/S2\.md\) \/ One\.md/);
  b.write('_Sprints/S2.md', b.read('_Sprints/S2.md') + 'My goal\n');
  fs.rmSync(b.at('A Ideas/S2'), { recursive: true });
  b.update();
  assert.ok(b.has('_Sprints/S2.md'), 'a page with user text is kept');
});

test('epic and sprint pages show figures and list their items below the notes', (t) => {
  const b = makeBoard(t, 'AUTH');
  b.write('1 Backlog/AUTH-One.md', 'x\n');
  b.write('5 Done/S1/AUTH-Two.md', 'y\n');
  b.update();
  const epic = b.read('_Epics/AUTH.md');
  assert.match(epic, /\n\n🔴 _Epics \/ AUTH\.md\n\nProgress: 50 % · Backlog: 1 · Done: 1\n\n/);
  assert.match(epic, /\| \[Backlog\]\(\.\.\/_Status\/1%20Backlog\.md\) \| 🔴 \[One\]\(\.\.\/1%20Backlog\/AUTH-One\.md\)/);
  assert.match(b.read('_Sprints/S1.md'), /\n\n_Sprints \/ S1\.md\n\nProgress: 100 % · Done: 1\n\n/);
  b.write('_Epics/AUTH.md', epic + 'Written after the list\n');
  b.update();
  const after = b.read('_Epics/AUTH.md');
  assert.ok(after.indexOf('Written after the list') < after.indexOf('[//]: # (items)'));
  assert.strictEqual(after.match(/\[\/\/\]: # \(items\)/g).length, 1);
});

test('the type written in a status page drives the board and follows a rename', (t) => {
  const b = makeBoard(t);
  b.write('Ideas/S1/One.md', 'x\n');
  b.write('Shipped/S1/Two.md', 'y\n');
  b.write('Never/S1/Three.md', 'z\n');
  b.update();
  assert.match(b.read('_Sprints/S1.md'), /Progress: —/);
  for (const [name, type] of [['Ideas', 'backlog'], ['Shipped', 'done'], ['Never', 'done']]) {
    b.write(`_Status/${name}.md`, b.read(`_Status/${name}.md`).replace('Type := open', `Type := ${type}`));
  }
  b.update();
  assert.match(b.read('_Sprints/S1.md'), /Progress: 66 %/);
  assert.match(b.read('_Status/Shipped.md'), /\n\n_Status \/ Shipped\.md\n\nItems: 1 · Epics: 0\n[\s\S]*Type := done[\s\S]*\[Two\]/);
  b.move('Shipped/S1/Two.md', 'Ideas');
  assert.ok(b.has('Ideas/Two.md'), 'a backlog status removes the sprint');

  fs.renameSync(b.at('Shipped'), b.at('Live'));
  renameStatus(b.at('.'), ['Ideas', 'Never', 'Shipped'], ['Ideas', 'Live', 'Never']);
  assert.strictEqual(b.update(), 0);
  assert.match(b.read('_Status/Live.md'), /# Live\n\n## Settings\n\n- Type := done/);
  assert.ok(!b.has('_Status/Shipped.md'));

  fs.renameSync(b.at('Live'), b.at('Online'));
  assert.strictEqual(b.update(), 1, 'renamed while not watching');
  assert.match(b.read('boards.md'), /_Status\/Live\.md: no status folder/);
});

test('the former backlog.md view is removed', (t) => {
  const b = makeBoard(t);
  b.write('backlog.md', '<!-- Generated by margile: do not edit. -->\n');
  assert.strictEqual(b.update(), 0);
  assert.ok(!b.has('backlog.md') && b.has('boards.md') && !b.has('board.md'));
});

test('users are kept in the header; the former "@" words leave the file names', (t) => {
  const b = makeBoard(t, 'AUTH');
  b.write('2 To Do/S1/AUTH-Login @JD @bob.md', 'x\n');
  b.write('2 To Do/S1/Mail a@b.com.md', 'see [login](AUTH-Login%20%40JD%20%40bob.md)\n');
  b.update();
  const login = '2 To Do/S1/AUTH-Login.md';
  assert.ok(b.has(login) && !b.has('2 To Do/S1/AUTH-Login @JD @bob.md'));
  assert.ok(b.has('_Users/JD.md') && b.has('_Users/bob.md') && !b.has('_Users/b.com.md'));
  assert.match(b.read(login), /\[AUTH\]\(\S+\)-Login\.md[\s\S]*Assignee: \[JD\]\(.*JD\.md\), \[bob\][\s\S]*# Login\n/);
  assert.match(b.read('2 To Do/S1/Mail a@b.com.md'), /\[login\]\(AUTH-Login\.md\)/);
  assert.match(b.read('2 To Do/S1/Mail a@b.com.md'), /\nAssignee: · Created: /, 'nobody by default');
  b.write('_Users/JD.md', b.read('_Users/JD.md').replace('\n# JD\n', '\n# Jane Doe\n'));
  b.move(login, '3 In Progress');
  assert.match(b.read('3 In Progress/S1/AUTH-Login.md'), /Assignee: \[JD\]\(\S+\), \[bob\]/, 'a move keeps the users');
  assert.match(b.read('boards.md'), / • \[AUTH\]\(_Epics\/AUTH\.md\) · \[@JD\]\(_Users\/JD\.md\) \[@bob\]\(_Users\/bob\.md\) \|/);
  assert.match(b.read('users.md'), /\[Jane Doe\]\(_Users\/JD\.md\)/);
  const before = b.read('3 In Progress/S1/AUTH-Login.md');
  b.update();
  assert.strictEqual(b.read('3 In Progress/S1/AUTH-Login.md'), before);
});

test('a former name is kept when another file has the new one', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/One @JD.md', 'mine\n');
  b.write('1 Backlog/One.md', 'other\n');
  assert.strictEqual(b.update(), 1);
  assert.match(b.read('1 Backlog/One @JD.md'), /mine/);
  assert.match(b.read('1 Backlog/One.md'), /other/);
});

test('history tells a change of users, from the header or a former file name', () => {
  const header = (code) => [`**Item** · File: One.md · Assignee: [${code}](../_Users/${code}.md) · Created: 2026-01-01 by [JD](../_Users/JD.md)`];
  const change = (from, to) => events({ '-': from, '+': to });
  const now = (code) => ({ file: '1 Backlog/One.md', lines: header(code) });
  assert.deepStrictEqual(change(now('JD'), now('SR')), ['assignee: JD → **SR**']);
  assert.deepStrictEqual(change({ file: '1 Backlog/One @JD.md', lines: header('JD') }, now('JD')), []);
  assert.deepStrictEqual(change({ file: '1 Backlog/One @JD.md', lines: [] }, { file: '1 Backlog/One @SR.md', lines: [] }),
    ['assignee: JD → **SR**']);
});

test('history tells when an item is given to nobody, or an emoji changes nothing', () => {
  const line = (users) => [`Assignee: ${users ? `${users} ` : ''}· Created: 2026-01-01 by [JD](../_Users/JD.md)`];
  const change = (from, to) => events({ '-': { file: '1 Backlog/One.md', lines: line(from) }, '+': { file: '1 Backlog/One.md', lines: line(to) } });
  const jd = '[JD](../_Users/JD.md)';
  assert.deepStrictEqual(change('', jd), ['assignee: nobody → **JD**']);
  assert.deepStrictEqual(change(jd, ''), ['assignee: JD → **nobody**']);
  assert.deepStrictEqual(change(jd, `🦊 ${jd}`), []);
  const moved = { file: '5 Done/One.md', lines: line('') };
  assert.deepStrictEqual(events({ '-': { file: '1 Backlog/One.md', lines: line('') }, '+': moved }), ['Backlog → **Done**']);
});

test('authors are matched by git e-mail, and empty "Git" lines are filled', (t) => {
  const b = makeBoard(t);
  const git = (...args) => execFileSync('git', ['-C', b.at('.'), ...args], { stdio: 'ignore' });
  git('init', '-q');
  git('config', 'user.name', 'Jane');
  git('config', 'user.email', 'jane@example.com');
  b.write('1 Backlog/Committed.md', 'x\n');
  git('add', '.');
  git('commit', '-qm', 'one', '--author', 'jd-laptop <old@example.com>');
  b.write('_Users/JA.md', '# Jane\n\n## Settings\n\n- Git := old@example.com\n');
  b.write('1 Backlog/Fresh.md', 'y\n');
  b.update();
  assert.match(b.read('1 Backlog/Committed.md'), /by \[JA\]\(\.\.\/_Users\/JA\.md\)/);
  assert.ok(!b.has('_Users/jd-laptop.md'));
  b.write('_Users/JA.md', b.read('_Users/JA.md').replace('- Git := old@example.com', '- Git :='));
  b.update();
  assert.match(b.read('_Users/JA.md'), /Git := jane@example\.com\n/);
});

test('my page goes with my only item, unless something was written in it', (t) => {
  const b = makeBoard(t);
  execFileSync('git', ['-C', b.at('.'), 'init', '-q']);
  for (const [key, value] of [['name', 'Jane Doe'], ['email', 'jane@example.com']]) execFileSync('git', ['-C', b.at('.'), 'config', `user.${key}`, value]);
  fs.mkdirSync(b.at('1 Backlog'));
  const trial = (change) => {
    b.write('1 Backlog/Try.md', 'x\n');
    b.update();
    assert.match(b.read('_Users/JD.md'), /# Jane Doe[\s\S]*Git := jane@example\.com/);
    change?.();
    fs.unlinkSync(b.at('1 Backlog/Try.md'));
    b.update();
    return b.has('_Users/JD.md');
  };
  assert.strictEqual(trial(), false);
  assert.strictEqual(trial(() => b.write('_Users/JD.md', b.read('_Users/JD.md').replace('Emoji :=', 'Emoji := 🦊'))), true);
});

test('a new user page is named after the initials, and holds the git e-mail', (t) => {
  const b = makeBoard(t);
  const git = (...args) => execFileSync('git', ['-C', b.at('.'), ...args], { stdio: 'ignore' });
  git('init', '-q');
  git('config', 'user.name', 'Sam Roe');
  git('config', 'user.email', 'sam@example.com');
  b.write('1 Backlog/Item.md', 'x\n');
  b.update();
  assert.match(b.read('_Users/SR.md'), /\n# Sam Roe\n\n## Settings\n\n- Initials := SR\n- Git := sam@example\.com\n- Emoji :=\n/);
});

test('assign writes the header of an item and keeps its file name, for known users only', (t) => {
  const b = makeBoard(t, 'HOM');
  t.mock.method(console, 'log', () => {});
  const item = '1 Backlog/HOM-Move out.md';
  const users = (rel) => b.read(rel).match(/Assignee: (.*?) · /)[1].replace(/\]\([^)]*\)|\[/g, '');
  b.write(item, 'x\n');
  b.write('_Users/JD.md', '# Jane Doe\n');
  b.write('_Users/SR.md', '# Sam Roe\n');
  b.update();
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('1 Backlog')); // the board is found from any of its folders
  assert.strictEqual(main(['assign', 'move out', '@jd']), 0);
  assert.strictEqual(users(item), 'JD');
  assert.match(b.read(item), /\nx\n$/);
  for (const name of ['HOM-Move out', 'HOM - Move out @jd', 'HOM-Move out.md']) {
    assert.strictEqual(main(['assign', name, '@SR', '@Jane Doe']), 0, name);
    assert.strictEqual(users(item), 'SR, JD', 'a full name is written as its code');
  }
  for (const args of [['Move out', '@Somebody'], ['Move out', '@JD', '@Somebody'], ['Move out', '@JD', '@nobody'], ['Missing', '@JD'], ['IMM-Move out', '@JD']]) {
    assert.strictEqual(main(['assign', ...args]), 1, args.join());
  }
  assert.strictEqual(main(['assign', 'Move out']), 2);
  assert.strictEqual(main(['assign', '@JD']), 2);
  assert.strictEqual(main(['assign', 'Move out', 'Missing', '@Jane']), 1);
  assert.strictEqual(users(item), 'SR, JD', 'all or nothing');
  b.write('1 Backlog/Empty.md', '');
  assert.strictEqual(main(['assign', 'Move out', 'Empty', '@Jane']), 0);
  assert.deepStrictEqual([users(item), users('1 Backlog/Empty.md')], ['JD', 'JD']);
  b.write('1 Backlog/Former @SR.md', 'x\n');
  assert.strictEqual(main(['assign', 'Former', '@JD']), 0);
  assert.strictEqual(users('1 Backlog/Former.md'), 'JD');
  assert.deepStrictEqual(fs.readdirSync('.').filter((f) => f.includes('@')), []);
});

test('next shows what to start, without changing anything', (t) => {
  const b = makeBoard(t, 'AA', 'BB', 'AB');
  let said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  b.write('_Users/JD.md', '# Jane Doe\n');
  b.write('_Users/AI.md', '# Assistant\n');
  b.write('1 Backlog/Idea.md', 'x\n');
  for (const [file, user] of [['S10/Late', '@AI'], ['S2/AA-Free', ''], ['S2/BB-Mine', '@AI'], ['S2/AB-Hers', '@JD'], ['Loose', '@AI']]) {
    b.write(`2 To Do/${file}${user && ` ${user}`}.md`, 'x\n');
  }
  b.write('3 In Progress/S2/Running @AI.md', 'x\n');
  b.write('4 In Review/S2/Checked @JD.md', 'x\n');
  fs.mkdirSync(b.at('5 Done'));
  b.update();
  process.chdir(b.at('.'));
  const next = (...args) => {
    said = [];
    const code = main(['next', ...args]);
    return { code, text: said.join('\n') };
  };
  const all = () => fs.readdirSync(b.at('.'), { recursive: true }).filter((f) => f.endsWith('.md')).sort()
    .map((f) => `${f} ${fs.statSync(b.at(f)).mtimeMs} ${b.read(f)}`);
  const before = all();

  const ai = next('@ai');
  assert.strictEqual(ai.code, 0);
  assert.strictEqual(ai.text, ['In Review: none', '', 'In progress: 1', '  Running · In Progress', '',
    'To Do: 4', '  Next: Mine · S2 · @AI', `  File: ${path.join('2 To Do', 'S2', 'BB-Mine.md')}`,
    '  To start it: margile move "Mine" "In Progress"', '  1 for others: @JD', '',
    `--- Running · In Progress · ${path.join('3 In Progress', 'S2', 'Running.md')}`, '', 'x', '', '---',
    'When it is finished: write its result in the file, then margile move "Running" "In Review"'].join('\n'));
  const mine = next().text;
  assert.match(mine, /^To review: 1\n {2}Checked · @JD\n\nIn progress: 1\n {2}Running · In Progress · @AI\n\nTo Do: 1\n {2}Next: Free · S2 · nobody\n[\s\S]*\n {2}4 for others: @AI @JD$/, 'for whoever runs it');
  assert.doesNotMatch(mine, /---/, 'the text is for a named user');
  const jane = next('@Jane Doe').text;
  assert.match(jane, /^In Review: 1\n {2}Checked\n\nIn progress: none\n\nTo Do: 2\n {2}Next: Hers · S2 · @JD/, 'a full name works too');
  assert.deepStrictEqual(all(), before, 'nothing is written');

  assert.strictEqual(next('@Bob').code, 1);
  assert.match(said.join(), /unknown user "Bob". Known: AI \(Assistant\), .*JD \(Jane Doe\)/);
  for (const args of [['AI'], ['@'], ['@AI', '@JD']]) assert.strictEqual(next(...args).code, 2, args.join());

  main(['move', 'To Do', 'Done']);
  assert.match(next('@JD').text, /In progress: none\n\nTo Do: none for @JD\n {2}1 in the backlog: plan one in a sprint first$/);
});

test('check shows what is wrong, without changing anything', (t) => {
  const b = makeBoard(t, 'X', 'Y');
  let said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  const check = () => {
    said = [];
    const code = main(['check', b.at('.')]);
    return { code, lines: said };
  };
  // "/..." starts from the folder that holds the board
  const root = `/${path.basename(b.at('.'))}/1%20Backlog/Good.md`;
  b.write('1 Backlog/Good.md', [`[item](Other.md#part) [folder](../_Epics) [web](https://example.com/none) [part](#here) [root](${root})`,
    '`[code](none.md)` <!-- [comment](none.md) -->', '```', '[code](none.md)', '```', '![image](<a b(1).png>) ![same](a%20b(1).png "Title")'].join('\n'));
  b.write('1 Backlog/a b(1).png', '');
  b.write('1 Backlog/X-Other.md', 'x\n');
  fs.mkdirSync(b.at('2 To Do'));
  fs.mkdirSync(b.at('5 Done'));
  b.update();
  assert.deepStrictEqual(check(), { code: 0, lines: ['2 items checked, 0 errors, 0 warnings'] });

  // the lines are those of the file, header included
  const lines = b.read('1 Backlog/X-Other.md').split('\n').length;
  fs.appendFileSync(b.at('1 Backlog/X-Other.md'), '[gone](None.md)\n![gone](img/none.png "Title")\n');
  fs.appendFileSync(b.at('_Epics/X.md'), '\n[gone](../none.txt) [root](/docs/none.md#a)\n');
  b.write('2 To Do/Y-Good.md', 'x\n');
  b.write('Lost.md', 'x\n');
  b.write('_Status/9 Gone.md', '# Gone\n\nMy notes\n');
  b.write('_Users/JD.md', '# Jane\n');
  b.write('_Users/Joe.md', '# Joe\n\n- Initials := JD\n');
  const all = () => fs.readdirSync(b.at('.'), { recursive: true }).sort()
    .map((f) => `${f} ${fs.statSync(b.at(f)).mtimeMs}`);
  const before = all();
  const { code, lines: found } = check();
  assert.strictEqual(code, 1);
  assert.deepStrictEqual(all(), before, 'nothing is written');
  const text = found.join('\n');
  assert.match(text, /Y-Good\.md: another item is already named "Good"/);
  assert.match(text, /Lost\.md: move it into a status folder/);
  assert.match(text, /9 Gone\.md: no status folder has this name/);
  assert.match(text, /Joe\.md: its code "JD" is already taken/);
  assert.ok(found.includes(`ERROR  1 Backlog/X-Other.md:${lines}: broken link to None.md`), text);
  assert.ok(found.includes(`ERROR  1 Backlog/X-Other.md:${lines + 1}: broken link to img/none.png`), text);
  assert.match(text, /_Epics\/X\.md:\d+: broken link to \.\.\/none\.txt/);
  assert.match(text, /broken link to \/docs\/none\.md#a/);
  assert.match(found.at(-1), /^2 items checked, 8 errors, 0 warnings$/);
});

test('check asks for an update when files moved, instead of calling their links broken', (t) => {
  const b = makeBoard(t);
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  b.write('1 Backlog/One.md', '[two](Two.md "Title")\n');
  b.write('1 Backlog/Two.md', 'x\n');
  fs.mkdirSync(b.at('2 To Do'));
  fs.mkdirSync(b.at('5 Done'));
  b.update();
  fs.renameSync(b.at('1 Backlog/Two.md'), b.at('2 To Do/Two.md'));
  assert.strictEqual(main(['check', b.at('.')]), 1);
  assert.match(said[0], /^ERROR {2}2 files are not up to date, such as .*: run "margile update", then check again$/);
  assert.strictEqual(said.length, 2);
  b.update();
  assert.match(b.read('1 Backlog/One.md'), /\[two\]\(\.\.\/2%20To%20Do\/Two\.md "Title"\)/);
  assert.strictEqual(main(['check', b.at('.')]), 0);
});

test('the links of an item to code, images and pages still work after it moves', (t) => {
  const b = makeBoard(t);
  t.mock.method(console, 'log', () => {});
  const root = b.at('board');
  const main1 = (...args) => { process.chdir(b.at('.')); return main(args); };
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  b.write('src/my app.js', '');
  b.write('docs/Guide.md', '');
  b.write('board/1 Backlog/shot.png', '');
  for (const status of ['2 To Do', '5 Done', '_Epics']) fs.mkdirSync(`${root}/${status}`);
  const text = '[a](../../src/my%20app.js#L10) [b](<../../src/my app.js> "App") ![c](shot.png) [d](../../docs/Guide.md) [e](../../none.js) `[f](../../src/my%20app.js)`';
  b.write('board/1 Backlog/Idea.md', `${text}\n`);
  main1('update');
  main1('move', 'Idea', 'To Do/S 1');
  const moved = b.read('board/2 To Do/S 1/Idea.md');
  assert.ok(moved.endsWith('[a](../../../src/my%20app.js#L10) [b](../../../src/my%20app.js "App") ![c](../../1%20Backlog/shot.png) '
    + '[d](../../../docs/Guide.md) [e](../../none.js) `[f](../../src/my%20app.js)`\n'), moved);
  main1('update');
  assert.strictEqual(b.read('board/2 To Do/S 1/Idea.md'), moved, 'a second run changes nothing');
  main1('move', 'Idea', 'Backlog');
  assert.match(b.read('board/1 Backlog/Idea.md'), /\[a\]\(\.\.\/\.\.\/src\/my%20app\.js#L10\).*!\[c\]\(shot\.png\)/);
});

test('the last item moved comes first once the work has started, and its header says when', (t) => {
  const b = makeBoard(t);
  for (const f of ['Alpha', 'Beta', 'Gamma']) b.write(`2 To Do/S1/${f}.md`, 'x\n');
  fs.mkdirSync(b.at('5 Done'));
  b.update();
  const order = (page) => [...b.read(page).matchAll(/\[(Alpha|Beta|Gamma)\]/g)].map((m) => m[1]).join();
  assert.doesNotMatch(b.read('2 To Do/S1/Beta.md'), /Status changed:/, 'not before a move');
  for (const f of ['Alpha', 'Beta', 'Gamma']) b.move(`2 To Do/S1/${f}.md`, '5 Done');
  assert.match(b.read('5 Done/S1/Beta.md'), /Created: \S+ by \[[^\n]+\) · Status changed: \d{4}-\d\d-\d\d \d\d:\d\d · \[Commits\]/);
  assert.strictEqual(order('_Sprints/S1.md'), 'Alpha,Beta,Gamma', 'by name in the same minute');
  const date = (f, when) => b.write(`5 Done/S1/${f}.md`, b.read(`5 Done/S1/${f}.md`).replace(/Status changed: .*/, `Status changed: ${when}`));
  date('Alpha', '2026-01-02 09:59');
  date('Beta', '2026-01-02 10:00');
  date('Gamma', '2025-12-31 23:00');
  b.update();
  for (const page of ['boards.md', '_Sprints/S1.md', '_Status/5 Done.md']) assert.strictEqual(order(page), 'Beta,Alpha,Gamma', page);
  // neither an edit nor the new name of a status is a move
  fs.appendFileSync(b.at('5 Done/S1/Alpha.md'), 'more\n');
  fs.renameSync(b.at('5 Done'), b.at('5 Finished'));
  renameStatus(b.at('.'), ['2 To Do', '5 Done'], ['2 To Do', '5 Finished']);
  b.update();
  assert.match(b.read('5 Finished/S1/Alpha.md'), /Status changed: 2026-01-02 09:59 · \[Commits\]/);
  // back to be planned: in the order of the explorer again
  b.move('5 Finished/S1/Gamma.md', '2 To Do');
  b.move('5 Finished/S1/Alpha.md', '2 To Do');
  b.write('2 To Do/S1/Alpha.md', b.read('2 To Do/S1/Alpha.md').replace(/Status changed: .*/, 'Status changed: 2020-01-01 00:00'));
  b.update();
  assert.strictEqual(order('_Status/2 To Do.md'), 'Alpha,Gamma');
});

test('the date of a former move is read from git', (t) => {
  const b = makeBoard(t);
  const git = (date, ...args) => execFileSync('git', ['-C', b.at('.'), '-c', 'user.name=Jane', '-c', 'user.email=jane@example.com', ...args],
    { stdio: 'ignore', env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } });
  b.write('2 To Do/Old.md', 'x\n');
  b.write('5 Done/Never moved.md', 'x\n');
  const commit = (date) => { git(date, 'add', '-A'); git(date, 'commit', '-qm', 'x'); };
  git('', 'init', '-q');
  commit('2026-01-01T10:00:00');
  fs.renameSync(b.at('2 To Do/Old.md'), b.at('5 Done/Old.md'));
  commit('2026-01-05T11:30:00');
  b.update();
  assert.match(b.read('5 Done/Old.md'), /Created: 2026-01-01 by .* · Status changed: 2026-01-05 11:30 · \[Commits\]/);
  assert.doesNotMatch(b.read('5 Done/Never moved.md'), /Status changed:/);
});

test('next gives the links of the item, and how long the reviews have waited', (t) => {
  const b = makeBoard(t);
  let said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  b.write('_Users/AI.md', '');
  b.write('2 To Do/S1/Now.md', 'After [that](Before.md#x).\n');
  b.write('5 Done/S1/Before.md', 'x\n');
  fs.mkdirSync(b.at('3 In Progress'));
  for (const f of ['New', 'Old']) b.write(`4 In Review/S1/${f} @AI.md`, 'x\n');
  b.update();
  const date = (f, days) => {
    const when = new Date(Date.now() - days * 86400000).toLocaleDateString('sv-SE');
    b.write(`4 In Review/S1/${f}.md`, b.read(`4 In Review/S1/${f}.md`).replace(/( · Created: .*)/, `$1 · Status changed: ${when} 10:00`));
  };
  date('New', 1);
  date('Old', 3);
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('.'));
  main(['next']);
  assert.match(said.join('\n'), /^To review: 2\n {2}Old · @AI · for 3 days\n {2}New · @AI · since yesterday\n/);
  said = [];
  main(['next', '@AI']);
  assert.match(said.join('\n'), /It belongs to nobody: margile assign "Now" @AI\n[\s\S]*\nItems it links to: Before \(Done\)\n/);
});

test('next shows the goals of the sprint and of the epic, only when they are written', (t) => {
  const b = makeBoard(t, 'SHOP');
  let said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  b.write('_Users/AI.md', '');
  b.write('2 To Do/S1/SHOP-Now.md', 'x\n');
  b.update();
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('.'));
  main(['next', '@AI']);
  assert.doesNotMatch(said.join('\n'), /Goal/);
  b.write('_Sprints/S1.md', b.read('_Sprints/S1.md').replace('## Goal\n', '## Goal\n\nCustomers can\npay.\n'));
  b.write('_Epics/SHOP.md', b.read('_Epics/SHOP.md').replace('# SHOP\n', '# Checkout\n\n## Goal\n\nNo cart is lost.\n'));
  said = [];
  main(['next', '@AI']);
  assert.match(said.join('\n'), /\nGoal of S1 \(sprint\): Customers can pay\.\nGoal of Checkout \(epic\): No cart is lost\.\n/);
});

test('guide shows the rules with the names of this board', (t) => {
  const b = makeBoard(t);
  let said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  b.write('_Users/ROBOT.md', '');
  for (const s of ['0 Ideas backlog', '1 Ready', '2 Doing', '3 Checking', '4 Done']) fs.mkdirSync(b.at(s));
  b.update();
  said = [];
  assert.strictEqual(main(['guide', b.at('.')]), 0);
  assert.match(said[0], /ROBOT \(ROBOT\)[\s\S]*move "<item>" "Doing"[\s\S]*margile add "Epic - Title"[\s\S]*move "<item>" "Checking"/);
  fs.rmdirSync(b.at('3 Checking'));
  b.update();
  said = [];
  main(['guide', b.at('.')]);
  assert.match(said[0], /Then run `margile move "<item>" "Done"`\./, 'without a review');
});

test('a board made by the VS Code extension does not need the command', (t) => {
  const b = makeBoard(t);
  const { init } = require('../lib/init');
  const lines = [];
  assert.strictEqual(init(b.at('.'), (line) => lines.push(line), true), 0);
  assert.ok(!fs.existsSync(b.at('.vscode/tasks.json')));
  assert.match(b.read('AGENTS.md'), /read `board\/guide\.md`/);
  const guide = b.read('board/guide.md');
  assert.match(guide, /Take an item from board\/2 To Do\//);
  assert.match(guide, /move the file to board\/4 In Review\//);
  assert.doesNotMatch(guide, /`margile |undefined|null/);
  assert.strictEqual(lines.length, 1); // nothing left to do by hand
  // the names follow those of the board
  fs.renameSync(b.at('board/2 To Do'), b.at('board/2 Ready'));
  assert.strictEqual(update(b.at('board'), () => {}), 0);
  assert.match(b.read('board/guide.md'), /Take an item from board\/2 Ready\//);
  // deleted, it does not come back; written by the user, it is left alone
  fs.rmSync(b.at('board/guide.md'));
  update(b.at('board'), () => {});
  assert.ok(!b.has('board/guide.md'));
  b.write('board/guide.md', 'Mine\n');
  update(b.at('board'), () => {});
  assert.strictEqual(b.read('board/guide.md'), 'Mine\n');
});

test('closing a sprint moves what is not finished, and creates the next one', (t) => {
  const b = makeBoard(t);
  const S = require('../lib/sprints');
  const { load } = require('../lib/board');
  b.write('1 Backlog/Idea.md', 'x\n');
  b.write('2 To Do/Sprint 9/Planned.md', 'x\n');
  b.write('3 In Progress/Sprint 9/Started.md', 'x\n');
  b.write('5 Done/Sprint 9/Finished.md', 'x\n');
  b.update();
  assert.deepStrictEqual(S.closable(load(b.at('.'))).map((s) => s.name), ['Sprint 9']);
  assert.strictEqual(S.nextName(load(b.at('.')), 'Sprint 9'), 'Sprint 10');
  assert.strictEqual(S.nextName(load(b.at('.')), '2026S09'), '2026S10');
  assert.strictEqual(S.nextName(load(b.at('.')), 'Launch'), 'Launch 2');
  assert.ok(S.badName(load(b.at('.')), 'sprint 9') && S.badName(load(b.at('.')), 'a/b') && !S.badName(load(b.at('.')), 'Sprint 10'));
  assert.strictEqual(S.closeSprint(b.at('.'), 'Sprint 9', { sprint: 'Sprint 10' }, () => {}), 2);
  assert.ok(b.has('2 To Do/Sprint 10/Planned.md') && b.has('3 In Progress/Sprint 10/Started.md'));
  assert.ok(b.has('5 Done/Sprint 9/Finished.md') && !b.has('2 To Do/Sprint 9'));
  assert.match(b.read('_Sprints/Sprint 10.md'), /## Goal/);
  // to the backlog, then nothing is left
  assert.strictEqual(S.closeSprint(b.at('.'), 'Sprint 10', { status: '1 Backlog' }, () => {}), 2);
  assert.ok(b.has('1 Backlog/Planned.md') && b.has('1 Backlog/Started.md'));
  // everything is finished: only the next sprint is created
  assert.strictEqual(S.closeSprint(b.at('.'), 'Sprint 9', { sprint: 'Sprint 11' }, () => {}), 0);
  assert.ok(b.has('_Sprints/Sprint 11.md') && fs.existsSync(b.at('2 To Do/Sprint 11')));
});

test('a board is held while its process keeps the lock alive', (t) => {
  const b = makeBoard(t);
  const { hold, held } = require('../lib/lock');
  assert.strictEqual(held(b.at('.')), false);
  assert.strictEqual(hold(b.at('.')), undefined);
  assert.strictEqual(held(b.at('.')), true);
  assert.strictEqual(held(b.at('missing')), false);
});

test('init leads the assistant to the guide, and leaves existing instructions alone', (t) => {
  const b = makeBoard(t);
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  execFileSync('git', ['init', '-q', b.at('new')]);
  main(['init', b.at('new')]);
  assert.match(b.read('new/AGENTS.md'), /`margile guide`/);
  assert.strictEqual(b.read('new/CLAUDE.md'), '@AGENTS.md\n');
  assert.doesNotMatch(said.join('\n'), /TO DO/);
  b.write('old/CLAUDE.md', 'Mine\n');
  main(['init', b.at('old')]);
  assert.strictEqual(b.read('old/CLAUDE.md'), 'Mine\n');
  assert.ok(!b.has('old/AGENTS.md'));
  assert.match(said.join('\n'), /TO DO {2}for your AI assistant, add this line to .*CLAUDE\.md:[\s\S]*margile guide/);
});

test('a project without git is offered a repository, never given one', (t) => {
  const b = makeBoard(t);
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  const guide = () => { said.length = 0; main(['guide', b.at('.')]); return said.join('\n'); };
  main(['init', b.at('.')]);
  assert.match(said.join('\n'), /TO DO {2}this project has no git repository.* git init/);
  assert.ok(!b.has('.git'));
  assert.match(guide(), /has no git repository: before you change any file, offer the user to create one[\s\S]*## Choose/);
  // a repository without a commit is enough, also in a parent folder
  execFileSync('git', ['init', '-q', b.at('.')]);
  assert.doesNotMatch(guide(), /git repository|\n\n\n/);
  said.length = 0;
  main(['init', b.at('part')]);
  assert.doesNotMatch(said.join('\n'), /TO DO/);
});

test('update tells where the items that moved were, and where they are', (t) => {
  const b = makeBoard(t);
  for (const s of ['1 Backlog', '3 In Progress', '5 Done']) fs.mkdirSync(b.at(s), { recursive: true });
  b.write('2 To Do/S1/SHOP-One.md', 'x\n');
  b.write('2 To Do/S1/Two.md', 'x\n');
  const run = () => { const said = []; update(b.at('.'), (l) => said.push(l)); return said; };
  assert.strictEqual(run().length, 1, 'a new item did not move');
  // dropped on the status: margile puts it back into its sprint, and tells one move
  fs.renameSync(b.at('2 To Do/S1/SHOP-One.md'), b.at('3 In Progress/SHOP-One.md'));
  let said = run();
  assert.strictEqual(said[0], 'SHOP-One.md: To Do/S1 → In Progress/S1');
  assert.match(said[1], /^2 items, 1 moved, /);
  assert.match(run().join(), /^2 items, 0 moved, 0 rewritten/);
  fs.renameSync(b.at('3 In Progress/S1/SHOP-One.md'), b.at('1 Backlog/SHOP-One.md'));
  assert.strictEqual(run()[0], 'SHOP-One.md: In Progress/S1 → Backlog');
  fs.renameSync(b.at('5 Done'), b.at('5 Finished'));
  assert.doesNotMatch(run().join(), /→/);
  // "margile move" tells it once
  said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('.'));
  main(['move', 'Two', 'In Progress']);
  assert.strictEqual(said.filter((l) => l.includes('→')).length, 1);
});

test('watch tells which items come to be reviewed, once', (t) => {
  const b = makeBoard(t);
  t.mock.method(console, 'log', () => {});
  b.write('_Users/AI.md', '');
  for (const s of ['2 To Do', '3 In Progress', '4 In Review', '5 Done']) fs.mkdirSync(b.at(s));
  b.write('4 In Review/One.md', 'x\n');
  b.write('3 In Progress/Two @AI.md', 'x\n');
  b.update();
  let said = [];
  const remind = reminder(b.at('.'), (l) => said.push(l));
  const again = () => { said = []; remind(); return said.join('\n'); };
  assert.match(again(), /^👀 To review: One · nobody$/);
  assert.strictEqual(again(), '');
  b.move('3 In Progress/Two.md', '4 In Review');
  assert.match(again(), /^👀 To review: Two · @AI · since today$/);
});

test('an item belongs to nobody until it is assigned, and again after "@nobody"', (t) => {
  const b = makeBoard(t, 'AA');
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  b.write('2 To Do/S1/AA-One.md', 'x\n');
  b.write('_Users/JD.md', '# Jane Doe\n\nMy notes\n');
  b.update();
  const item = '2 To Do/S1/AA-One.md';
  const pages = () => fs.readdirSync(b.at('_Users')).sort().join();
  const before = pages();
  const free = () => {
    assert.match(b.read(item), /AA\]\(\S+\)-One\.md\n\nAssignee: · Created: \S+ by /);
    assert.match(b.read('users.md'), /\| Unassigned \|[\s\S]*## Unassigned\n\n.*\n.*\n.*\[One\]/);
    assert.match(b.read('boards.md'), /\[One\]\(\S+\) • \[AA\]\(\S+\) /);
    assert.strictEqual(pages(), before, 'nobody has no page');
  };
  free();
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('.'));
  assert.strictEqual(main(['assign', 'One', '@JD']), 0);
  assert.match(b.read(item), /\n\nAssignee: \[JD\]\(\S+\) · Created: /);
  b.update();
  assert.match(b.read(item), /Assignee: \[JD\]/, 'an assigned item stays so');
  assert.doesNotMatch(b.read('users.md'), /Unassigned/);
  assert.strictEqual(main(['assign', 'One', '@Nobody']), 0);
  assert.ok(said.includes('One: nobody'));
  free();
  assert.match(b.read(item), /\nx\n$/);
});

test('initials change from their setting or from the file name, and the items follow', (t) => {
  const b = makeBoard(t);
  const item = '2 To Do/S1/AA-One.md';
  const pages = () => fs.readdirSync(b.at('_Users')).filter((f) => /^(J|S)/.test(f)).sort().join();
  const set = (code, from, to) => b.write(`_Users/${code}.md`, b.read(`_Users/${code}.md`).replace(`Initials := ${from}`, `Initials := ${to}`));
  b.write('_Users/JD.md', '# Jane Doe\n\nMy notes\n');
  b.write('_Users/SR.md', '# Sam Roe\n\nMore notes\n');
  b.write('2 To Do/S1/AA-One @JD @SR.md', 'x\n');
  b.update();
  const own = '# Jane Doe\n\n## Settings\n\n- Initials := JD\n- Git :=\n- Emoji :=\n\nMy notes\n';
  assert.ok(b.read('_Users/JD.md').includes(own), 'the settings are all shown');

  set('JD', 'JD', 'JAD');
  b.update();
  assert.strictEqual(pages(), 'JAD.md,SR.md');
  assert.match(b.read(item), /Assignee: \[JAD\]\(\.\.\/\.\.\/_Users\/JAD\.md\), \[SR\]/);
  assert.ok(b.read('_Users/JAD.md').includes(own.replace(':= JD', ':= JAD')));

  fs.renameSync(b.at('_Users/JAD.md'), b.at('_Users/JX.md'));
  b.update();
  assert.strictEqual(pages(), 'JX.md,SR.md');
  assert.match(b.read(item), /Assignee: \[JX\]\(\S+\), \[SR\]/);
  assert.match(b.read('_Users/JX.md'), /Initials := JX\n/);

  set('JX', 'JX', 'SR');
  assert.strictEqual(b.update(), 1, 'already taken');
  assert.match(b.read('boards.md'), /To fix[\s\S]*"SR" is already taken/);
  assert.strictEqual(pages(), 'JX.md,SR.md');
  assert.match(b.read(item), /Assignee: \[JX\]\(\S+\), \[SR\]/);
  set('JX', 'SR', 'JX');

  b.write('_Users/JZ.md', b.read('_Users/JX.md').replace('Jane Doe', 'Jo Zed')); // a copy, to add someone
  assert.strictEqual(b.update(), 0);
  assert.match(b.read('_Users/JZ.md'), /# Jo Zed\n\n## Settings\n\n- Initials := JZ\n/);
  assert.match(b.read(item), /Assignee: \[JX\]\(\S+\), \[SR\]/, 'the items stay with the first one');
});

test('the creator of an item follows their initials too', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/One.md', 'x\n');
  b.update();
  const me = fs.readdirSync(b.at('_Users'))[0].replace('.md', '');
  b.write(`_Users/${me}.md`, b.read(`_Users/${me}.md`).replace(`Initials := ${me}`, 'Initials := NEW'));
  b.update();
  assert.deepStrictEqual(fs.readdirSync(b.at('_Users')), ['NEW.md']);
  assert.match(b.read('1 Backlog/One.md'), /Created: \S+ by \[NEW\]\(\.\.\/_Users\/NEW\.md\)/);
});

test('an empty page of a user, a sprint or an epic is filled in, and kept without items', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/One.md', 'x\n');
  b.write('1 Backlog/Empty.md', '');
  const files = ['_Users/SR.md', '_Users/Jane Doe.md', '_Sprints/Sprint 3.md', '_Epics/SHOP.md'];
  for (const f of files) b.write(f, '');
  for (let n = 0; n < 3; n += 1) b.update();
  assert.match(b.read('_Users/SR.md'), /\n_Users \/ SR\.md\n\nNo item\n[\s\S]*\n# SR\n\n## Settings\n\n- Initials := SR\n- Git :=\n- Emoji :=\n/);
  assert.match(b.read('_Users/JD.md'), /\n# Jane Doe\n\n## Settings\n\n- Initials := JD\n/);
  assert.ok(!b.has('_Users/Jane Doe.md'));
  assert.match(b.read('_Sprints/Sprint 3.md'), /\n# Sprint 3\n\n## Goal\n\n## Review\n/);
  assert.match(b.read('_Epics/SHOP.md'), /\n# SHOP\n\n## Settings\n\n- Color := \S+\n/);
  assert.strictEqual(b.read('1 Backlog/Empty.md'), '', 'an empty item is left until it is written');
  assert.strictEqual(b.read('_Epics/SHOP.md').match(/created by hand/g).length, 1);
});

test('users can be typed after "Assignee:" in the header, or removed there', (t) => {
  const b = makeBoard(t);
  const item = '2 To Do/S1/AA-One.md';
  b.write('_Users/JD.md', '# Jane Doe\n\nMy notes\n');
  b.write('_Users/SR.md', '# Sam Roe\n\nMy notes\n');
  b.write(item, 'x\n');
  b.update();
  const pages = fs.readdirSync(b.at('_Users')).sort().join();
  const users = () => b.read(item).match(/\nAssignee: (.*?)· Created: \d{4}-\d\d-\d\d by \[/)[1].replace(/\]\([^)]*\)|\[/g, '').trim();
  for (const [typed, expected] of [['Assignee: JD ', 'JD'], ['Assignee: ', ''], ['Assignee:SR', 'SR'], ['Assignee:', ''],
    ['Assignee: @jd, Sam Roe ', 'JD, SR'], ['Assignee: nobody ', '']]) {
    b.write(item, b.read(item).replace(/\nAssignee:[^·]*/, `\n${typed}`));
    b.update();
    assert.strictEqual(users(), expected, typed);
  }
  assert.strictEqual(fs.readdirSync(b.at('_Users')).sort().join(), pages, 'no other page');
});

test('the emoji of a user, if any, shows before their name', (t) => {
  const b = makeBoard(t, 'AA');
  const item = '2 To Do/S1/AA-One.md';
  b.write('2 To Do/S1/AA-One @JD @SR.md', 'x\n');
  b.update();
  assert.match(b.read('_Users/JD.md'), /- Git :=.*\n- Emoji :=\n/, 'none by default');
  assert.match(b.read(item), /\nAssignee: \[JD\]\(\S+\), \[SR\]/);
  b.write('_Users/JD.md', b.read('_Users/JD.md').replace('Emoji :=', 'Emoji := 🦊'));
  b.update();
  b.update();
  assert.match(b.read(item), /\nAssignee: 🦊 \[JD\]\(\S+\), \[SR\]\(\S+\) · Created: \S+ by \[/);
  assert.match(b.read('boards.md'), / · 🦊 \[@JD\]\(\S+\) \[@SR\]/);
  assert.match(b.read('users.md'), /\| 🦊 \[JD\]\(_Users\/JD\.md\)/);
  assert.match(b.read('_Users/JD.md'), /\n\n🦊 _Users \/ JD\.md\n\n/);
  fs.rmSync(b.at(item));
  b.write('1 Backlog/Two.md', 'y\n');
  b.update();
  assert.ok(b.has('_Users/JD.md') && !b.has('_Users/SR.md'), 'a chosen emoji keeps the page');
});

test('assign takes an epic, a sprint or a status for all its items', (t) => {
  const b = makeBoard(t, 'AUTH', 'SHOP');
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  b.write('_Users/JD.md', '# Jane Doe\n');
  b.write('_Users/SR.md', '# Sam Roe\n');
  for (const f of ['1 Backlog/AUTH-One', '2 To Do/S1/AUTH-Two', '5 Done/S1/AUTH-Old', '2 To Do/S1/SHOP-Three', '1 Backlog/Loose', '5 Done/S0/SHOP-Closed']) b.write(`${f}.md`, 'x\n');
  b.update();
  b.write('_Epics/AUTH.md', b.read('_Epics/AUTH.md').replace('\n# AUTH\n', '\n# Sign-in\n'));
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('.'));
  const of = (code) => [...fs.readdirSync('.', { recursive: true })].filter((f) => /^\d.*\.md$/.test(f)
    && b.read(f).includes(`Assignee: [${code}]`)).map((f) => parseName(f, ['AUTH', 'SHOP']).name).sort().join();
  const assign = (...args) => main(['assign', ...args]);
  assert.strictEqual(assign('auth', '@JD'), 0);
  assert.strictEqual(of('JD'), 'One,Two', 'the finished item keeps its user');
  assert.ok(said.includes('Old: skipped, already in Done'));
  assert.strictEqual(assign('Sign-in', '@SR'), 0);
  assert.strictEqual(of('SR'), 'One,Two', 'by the title of the epic');
  assert.strictEqual(assign('S1', '@JD'), 0);
  assert.strictEqual(of('JD'), 'Three,Two');
  assert.strictEqual(assign('Backlog', 'Three', '@SR'), 0);
  assert.strictEqual(of('SR'), 'Loose,One,Three');
  assert.strictEqual(assign('5 Done', '@JD'), 0);
  assert.strictEqual(of('JD'), 'Closed,Old,Two', 'a status is taken as asked');
  const before = of('JD');
  for (const [name, why] of [['Nothing', /no item, epic, sprint or status/], ['S0', /sprint "S0" has no item left/], ['In Review', /no item, epic/]]) {
    assert.strictEqual(assign('Backlog', name, '@JD'), 1);
    assert.match(said.at(-1), why);
  }
  assert.strictEqual(of('JD'), before, 'all or nothing');
  b.write('3 Open/S1/Backlog.md', 'x\n');
  assert.strictEqual(assign('Backlog', '@JD'), 0);
  assert.strictEqual(of('SR'), 'Loose,One,Three', 'the title of an item comes first');
  said.length = 0;
  assert.strictEqual(assign('AUTH', 'S1', 'Old', '@JD'), 0);
  assert.ok(!said.some((l) => /skipped/.test(l)), 'an item named itself is not skipped');
  b.write('2 To Do/auth/Other.md', 'x\n');
  assert.strictEqual(assign('AUTH', '@JD'), 1);
  assert.match(said.at(-1), /several things: epic AUTH, sprint auth/);
});

test('move takes items or groups to a status, a sprint or both', (t) => {
  const b = makeBoard(t, 'AUTH', 'SHOP');
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  const files = ['1 Backlog/AUTH-One', '2 To Do/S1/AUTH-Two', '3 In Progress/S1/SHOP-Three', '5 Done/S1/AUTH-Old', '2 To Do/S2/SHOP-Four'];
  for (const f of files) b.write(`${f}.md`, 'x\n');
  b.update();
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('.'));
  const move = (...args) => main(['move', ...args]);
  const where = () => fs.readdirSync('.', { recursive: true }).filter((f) => /^\d.*\.md$/.test(f)).sort();
  const start = where();
  for (const [args, why] of [
    [['Two', 'Sprnit'], /no status or sprint is named "Sprnit"\. To create a sprint, add the page "_Sprints\/Sprnit\.md", or write "To Do\/Sprnit"/],
    [['Two', 'Missing', 'Done'], /no item, epic, sprint or status is named "Missing"/],
    [['Two', 'AUTH'], /no status or sprint is named "AUTH"/],
    [['Two', 'Nope/S1'], /no status is named "Nope"/],
    [['Two', 'Backlog/S1'], /is a backlog/],
    [['Two', 'Done/S1/deep'], /is not a destination/],
    [['Two', 'Done/..'], /cannot be the name of a sprint/],
  ]) {
    assert.strictEqual(move(...args), 1, args.join());
    assert.match(said.at(-1), why);
  }
  assert.strictEqual(move('Two'), 2);
  assert.deepStrictEqual(where(), start, 'all or nothing');

  assert.strictEqual(move('Two', 'in progress'), 0);
  assert.ok(b.has('3 In Progress/S1/AUTH-Two.md'), 'a status keeps the sprint');
  assert.ok(said.includes('Two: To Do/S1 → In Progress/S1'));
  assert.strictEqual(move('S1', 'S2'), 0);
  assert.ok(b.has('3 In Progress/S2/AUTH-Two.md') && b.has('3 In Progress/S2/SHOP-Three.md'), 'a sprint keeps the status');
  assert.ok(b.has('5 Done/S1/AUTH-Old.md'), 'what is done stays');
  assert.ok(said.includes('Old: skipped, already in Done'), 'and is listed');
  assert.strictEqual(move('One', 'S2'), 0);
  assert.ok(b.has('2 To Do/S2/AUTH-One.md'), 'a planned item leaves the backlog');
  assert.strictEqual(move('AUTH', 'Four', 'To Do/S3'), 0);
  assert.ok(['AUTH-One', 'AUTH-Two', 'SHOP-Four'].every((f) => b.has(`2 To Do/S3/${f}.md`)) && b.has('_Sprints/S3.md'));
  assert.strictEqual(move('2 To Do/S3/SHOP-Four.md', 'board/4 In Review/'), 1, 'no such status yet');
  assert.strictEqual(move('2 To Do/S3/SHOP-Four.md', 'board/3 In Progress/'), 0, 'paths completed by the shell');
  assert.ok(b.has('3 In Progress/S3/SHOP-Four.md'));
  assert.strictEqual(move('S3', 'Backlog'), 0);
  assert.ok(b.has('1 Backlog/AUTH-One.md') && b.has('1 Backlog/SHOP-Four.md'), 'the backlog removes the sprint');
  assert.strictEqual(move('One', 'Backlog'), 0);
  assert.ok(said.includes('One: already in Backlog'));
  assert.strictEqual(where().length, files.length);
});

test('pages with the former HTML markers are converted, without doubling the blocks', (t) => {
  const b = makeBoard(t);
  b.write('2 To Do/S1/One.md', '<!-- navigation -->\n\nold\n\n<!-- /navigation -->\n\nText\n');
  b.write('_Sprints/S1.md', '# S1\n\n<!-- items -->\n\nold\n\n<!-- /items -->\n');
  b.update();
  for (const rel of ['2 To Do/S1/One.md', '_Sprints/S1.md', 'boards.md']) {
    assert.doesNotMatch(b.read(rel), /<!--|<br>|\nold\n/, rel);
  }
  assert.strictEqual(b.read('_Sprints/S1.md').match(/\(items\)/g).length, 1);
});

test('a folder that does not exist never falls back to a parent board', (t) => {
  const b = makeBoard(t);
  t.mock.method(console, 'log', () => {});
  b.write('1 Backlog/Item.md', 'x\n');
  b.update();
  assert.strictEqual(main(['update', b.at('examples/other')]), 1);
});

test('the Epics page has a roadmap of epics against sprints', (t) => {
  const b = makeBoard(t, 'AUTH');
  b.write('5 Done/S1/AUTH-One.md', 'x\n');
  b.write('2 To Do/S2/AUTH-Two.md', 'x\n');
  b.write('1 Backlog/Loose.md', 'x\n');
  b.update();
  const page = b.read('epics.md');
  assert.match(page, /## Roadmap\n\n\| Epic \| \[S1\]\(\S+\) \| \[S2\]\(\S+\) \| No sprint \|/);
  assert.match(page, /\[AUTH\]\(_Epics\/AUTH\.md\) \| █ 1\/1 \| ░ 0\/1 \|  \|/);
  assert.match(page, /\| No epic \|  \|  \| ░ 0\/1 \|/);
});

test('totals need at least two figures to add up', (t) => {
  const b = makeBoard(t, 'AUTH');
  b.write('2 To Do/AUTH-One.md', 'x\n');
  b.update();
  assert.doesNotMatch(b.read('epics.md'), /Total/, 'one status, one epic: nothing to add up');
  b.write('5 Done/.gitkeep', '');
  b.update();
  assert.match(b.read('epics.md'), /\| Total \| Progress \|/);
  assert.doesNotMatch(b.read('epics.md'), /\*\*Total\*\*/);
  assert.match(b.read('status.md'), /\*\*Total\*\*/);
  b.write('_Epics/BILL.md', '');
  b.write('2 To Do/BILL-Two.md', 'x\n');
  b.update();
  assert.match(b.read('epics.md'), /\| \*\*Total\*\* \|/);
});

test('what is ignored is explained, with its cause', (t) => {
  const b = makeBoard(t, 'AUTH', 'SHOP');
  for (const name of ['ÉTÉ-Plan.md', '2FA-Setup.md', 'R&D-Test.md', 'AUTH-Fine.md', 'sign-in.md', 'A new idea.md', '2026-12-25 notes.md', 'photo.png', 'Forgotten']) {
    b.write(`1 Backlog/${name}`, 'x\n');
  }
  b.write('5 Done/S1/SHOP-Fine.md', 'x\n');
  const lines = [];
  assert.strictEqual(update(b.at('.'), (l) => lines.push(l)), 1);
  const about = (word) => lines.filter((l) => l.includes(word));
  assert.match(about('Forgotten')[0], /^WARNING .*does not end with "\.md"/);
  assert.match(about('SHOP-Fine')[0], /^ERROR .*already named "Fine" .*rename one of them/);
  assert.strictEqual(lines.length, 3, lines.join('\n'));
  assert.match(b.read('boards.md'), /Names that could start with an epic.*: `_Epics\/2FA\.md`, `_Epics\/ÉTÉ\.md`, `_Epics\/R&D\.md`\n/);
});

test('watch stops when its board is moved, without creating another one', { timeout: 15000 }, async (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/One.md', 'x\n');
  b.update(); // its _Epics, _Status… make it recognised as a board
  fs.mkdirSync(b.at('_Epics'), { recursive: true });
  const child = watch(b.at('.'));
  t.after(() => child.kill());
  const closed = new Promise((resolve) => child.on('close', resolve));
  await new Promise((resolve) => child.stdout.on('data', (d) => /1 items/.test(d) && resolve()));
  const moved = `${b.at('.').replace(/\/$/, '')}-moved`;
  fs.renameSync(b.at('.'), moved);
  t.after(() => fs.rmSync(moved, { recursive: true, force: true }));
  assert.equal(await closed, 1);
  assert.ok(!fs.existsSync(b.at('.')));
});

test('a second watch on the same board stops, and another can start once the first is gone', { timeout: 20000 }, async (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/One.md', 'x\n');
  b.update();
  const start = () => {
    const child = watch(b.at('.'));
    t.after(() => child.kill());
    let out = '';
    const seen = (pattern) => new Promise((resolve) => {
      const look = () => pattern.test(out) && resolve(out);
      child.stdout.on('data', look);
      look();
    });
    child.stdout.on('data', (d) => { out += d; });
    return { child, seen, exit: new Promise((resolve) => { child.on('exit', (code) => resolve({ code, out })); }) };
  };
  const first = start();
  await first.seen(/1 items/);
  const second = await start().exit;
  assert.strictEqual(second.code, 0);
  assert.match(second.out, new RegExp(`already updates this board \\(process ${first.child.pid}\\)`));
  first.child.kill();
  await first.exit;
  await start().seen(/1 items/);
});

test('former user pages are renamed after their initials', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/Item @JD.md', 'x\n');
  b.write('_Users/Jane Doe.md', '# Jane Doe\n\nInitials: JD\nGit: jane@example.com\n');
  b.update();
  b.update();
  assert.ok(!b.has('_Users/Jane Doe.md'));
  assert.match(b.read('_Users/JD.md'), /# Jane Doe\n\n## Settings\n\n- Initials := JD\n- Git := jane@example\.com\n- Emoji :=\n/);
  assert.match(b.read('1 Backlog/Item.md'), /Assignee: \[JD\]/);
});

test('the board shows the sprints in progress; each sprint page has its own board', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/Later.md', 'x\n');
  b.write('5 Done/Old/Finished.md', 'x\n');
  b.write('2 To Do/Now/Next.md', 'x\n');
  for (let n = 1; n <= 12; n += 1) b.write(`5 Done/Now/Shipped ${n}.md`, 'x\n');
  b.write('6 Dropped/Now/Never.md', 'x\n');
  b.update();
  const board = b.read('boards.md');
  assert.match(board, /## \[Backlog\]\(\S+\) · 1 item\n/);
  assert.doesNotMatch(board, /Later|No sprint/);
  assert.match(board, /## \[Now\][\s\S]*## \[Old\]\(_Sprints\/Old\.md\) · \d+ items? · 100 % · closed/);
  assert.match(board, /## \[Now\]\(_Sprints\/Now\.md\) · 14 items · 92 %\n\n\| \[To Do\]/);
  assert.match(board, /\[\+ 2 more\]\(_Sprints\/Now\.md\)/);
  const sprint = b.read('_Sprints/Now.md');
  assert.match(sprint, /\[Shipped 12\]\(\.\.\/5%20Done\/Now\//);
  assert.match(sprint, /\[Dropped\]\(\S+\) \(1\)[\s\S]*\[Never\]/);
  assert.doesNotMatch(sprint, /more\]|\[Backlog\]\(\.\.\/_Status/);
});

test('without a sprint, the cards beyond the limit are on the page of the status', (t) => {
  const b = makeBoard(t);
  for (let n = 1; n <= 11; n += 1) b.write(`2 To Do/Task ${n}.md`, 'x\n');
  b.update();
  assert.match(b.read('boards.md'), /## No sprint · 11 items[\s\S]*\[\+ 1 more\]\(_Status\/2%20To%20Do\.md\)/);
  assert.match(b.read('_Status/2 To Do.md'), /\[Task 11\]/);
});

test('each epic gets a colour, which its page can change', (t) => {
  const b = makeBoard(t, 'AA', 'BB');
  b.write('2 To Do/S1/AA-One.md', 'x\n');
  b.write('2 To Do/S1/BB-Two.md', 'y\n');
  b.update();
  assert.match(b.read('_Epics/AA.md'), /# AA\n\n## Settings\n\n- Color := 🔴/);
  assert.match(b.read('_Epics/BB.md'), /- Color := 🟠/);
  assert.match(b.read('boards.md'), /🔴 \[One\]/);
  b.write('_Epics/AA.md', b.read('_Epics/AA.md').replace('Color := 🔴', 'Color := 🟣'));
  b.update();
  assert.match(b.read('boards.md'), /🟣 \[One\]/);
  assert.match(b.read('epics.md'), /🟣 \[AA\]/);
  assert.match(b.read('2 To Do/S1/AA-One.md'), /^🟣 \[2 To Do\].*\[AA\]/m);
  fs.rmSync(b.at('2 To Do/S1/BB-Two.md'));
  b.update();
  assert.match(b.read('_Epics/BB.md'), /\nNo item\n/, 'the page of an epic is never removed');
});

test('a status move is not reported as an edited text', () => {
  const header = (status) => [`**Item** · Status: [${status}](../_Status/x.md)`];
  assert.deepStrictEqual(events({
    '-': { file: '2 To Do/S1/A-x.md', lines: header('To Do') },
    '+': { file: '5 Done/S1/A-x.md', lines: header('Done') },
  }), ['To Do → **Done**']);
  const place = (status) => [`🔴 [${status}](../../_Status/x.md) / [S1](../../_Sprints/S1.md) / [A](../../_Epics/A.md)-x.md`];
  assert.deepStrictEqual(events({
    '-': { file: '2 To Do/S1/A-x.md', lines: header('To Do') },
    '+': { file: '5 Done/S1/A-x.md', lines: place('5 Done') },
  }), ['To Do → **Done**'], 'from the former header');
  assert.deepStrictEqual(events({
    '-': { file: '2 To Do/S1/A-x.md', lines: place('2 To Do') },
    '+': { file: '5 Done/S1/A-x.md', lines: place('5 Done') },
  }), ['To Do → **Done**']);
});

test('the board and the Sprints page show the latest sprints first', (t) => {
  const b = makeBoard(t, 'AA');
  for (const s of ['Sprint 1', 'Sprint 2', 'Sprint 10']) b.write(`2 To Do/${s}/Open ${s}.md`, 'x\n');
  for (const s of ['2026S2', '2026S11', '2025S52', '2026S03']) b.write(`5 Done/${s}/Old ${s}.md`, 'x\n');
  b.write('2 To Do/Loose.md', 'x\n');
  b.update();
  const names = (page, pattern) => [...b.read(page).matchAll(pattern)].map((m) => m[1]).join();
  assert.strictEqual(names('boards.md', /^## \[?((?:No s|S|2)[^\] ]*(?: \w+)?)/gm), 'Sprint 10,Sprint 2,Sprint 1,No sprint,2026S11,2026S03,2026S2,2025S52');
  assert.strictEqual(names('sprints.md', /^\| \[([^\]]+)\]\(_Sprints/gm), 'Sprint 10,Sprint 2,Sprint 1,2026S11,2026S03,2026S2,2025S52');
  b.write('1 Backlog/AA-Epic.md', 'x\n');
  b.update();
  assert.match(b.read('epics.md'), /\| Epic \| \[2025S52\].*\[Sprint 1\].*\[Sprint 10\]/, 'the roadmap reads from left to right');
});

test('items are listed as in the explorer everywhere: by epic, then by title', (t) => {
  const b = makeBoard(t, 'SHOP', 'AUTH', 'ZZ');
  for (const f of ['SHOP-Apples', 'AUTH-Zip', 'AUTH-Step 10', 'AUTH-Step 2', 'Middle']) b.write(`2 To Do/S1/${f} @JD.md`, 'x\n');
  b.write('1 Backlog/ZZ-First.md', 'x\n');
  b.update();
  const order = (page) => [...b.read(page).matchAll(/\[(Apples|Zip|Step 10|Step 2|Middle|First)\]/g)].map((m) => m[1]).join();
  const all = 'Step 2,Step 10,Zip,Middle,Apples';
  for (const page of ['boards.md', '_Sprints/S1.md', '_Status/2 To Do.md', '_Users/JD.md']) assert.strictEqual(order(page), all, page);
  const said = [];
  t.mock.method(console, 'log', (l) => said.push(l));
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(b.at('.'));
  assert.strictEqual(main(['assign', 'S1', '@nobody']), 0);
  assert.strictEqual(said.filter((l) => l.endsWith(': nobody')).map((l) => l.split(':')[0]).join(), all, 'the terminal');
  assert.strictEqual(order('users.md'), `First,${all}`, 'by status first');
  const git = (...args) => execFileSync('git', ['-C', b.at('.'), ...args], { stdio: 'ignore' });
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Jane', '-c', 'user.email=jane@example.com', 'commit', '-qm', 'one');
  b.update();
  assert.strictEqual(order('history.md'), 'Step 2,Step 10,Zip,Middle,Apples,First', 'the history');
  assert.strictEqual(order('_Epics/AUTH.md'), 'Step 2,Step 10,Zip');
});

test('closed sprints can be reduced to a line, from the settings', (t) => {
  const b = makeBoard(t);
  b.write('5 Done/Old/Finished.md', 'x\n');
  b.write('.vscode/settings.json', '{\n  // "margile.showClosedSprints": true,\n  "margile.showClosedSprints": false,\n}\n');
  b.update();
  assert.match(b.read('boards.md'), /Closed sprints: \[Old\]\(_Sprints\/Old\.md\) \(1 done\)/);
  assert.doesNotMatch(b.read('boards.md'), /## \[Old\]/);
});

test('a board without a backlog or done type is warned about, without failing', (t) => {
  const b = makeBoard(t);
  b.write('Ideas/One.md', 'x\n');
  assert.strictEqual(b.update(), 0);
  assert.match(b.read('boards.md'), /To fix[\s\S]*type "backlog"[\s\S]*type "done"/);
  b.write('_Status/Ideas.md', b.read('_Status/Ideas.md').replace('Type := open', 'Type := backlog'));
  b.write('Shipped done/Two.md', 'y\n');
  b.update();
  assert.doesNotMatch(b.read('boards.md'), /To fix/);
});

test('summary pages do not repeat the detail pages, only what has no page', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/S1/AA-Grouped @JD.md', 'x\n');
  b.write('1 Backlog/Alone.md', 'y\n');
  b.update();
  for (const [page, none] of [['epics.md', 'No epic'], ['sprints.md', 'No sprint'], ['users.md', 'Unassigned']]) {
    const text = b.read(page);
    assert.doesNotMatch(text, /Grouped/, page);
    assert.match(text, new RegExp(`## ${none}[\\s\\S]*Alone`), page);
  }
  assert.doesNotMatch(b.read('status.md'), /Grouped|Alone|## /);
});

test('a detail page shows its family in bold in the menu', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/S1/AA-One.md', 'x\n');
  b.update();
  for (const [rel, label] of [['_Sprints/S1.md', 'Sprints'], ['_Epics/AA.md', 'Epics'], ['_Status/2 To Do.md', 'Status']]) {
    assert.match(b.read(rel), new RegExp(`\\*\\*\\[${label}\\]\\(\\.\\./${label.toLowerCase()}\\.md\\)\\*\\*`), rel);
    assert.strictEqual(b.read(rel).split('\n')[2].match(/\*\*/g).length, 2, rel);
  }
});

test('a detail page shows its file, and its label as title', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/S1/AA-One.md', 'x\n');
  b.update();
  assert.match(b.read('_Status/2 To Do.md'), /\n\n_Status \/ 2 To Do\.md\n\n[\s\S]*\n# To Do\n/);
  assert.match(b.read('_Epics/AA.md'), /_Epics \/ AA\.md\n[\s\S]*\n# AA\n/);
  b.write('_Epics/AA.md', b.read('_Epics/AA.md').replace('\n# AA\n', '\n# Accounts\n'));
  b.update();
  assert.match(b.read('_Epics/AA.md'), /_Epics \/ AA\.md\n[\s\S]*\n# Accounts\n/);
  b.write('_Epics/AA.md', b.read('_Epics/AA.md').replace('\n# Accounts\n', '\n'));
  b.update();
  assert.match(b.read('_Epics/AA.md'), /\n# AA\n/);
});

test('recommendations say what is left to fill in, and can be hidden', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/S1/AA-One @Bob.md', 'x\n');
  b.update();
  const advice = () => b.read('boards.md').split('## 💡 Recommendations')[1] || '';
  for (const expected of [/name.*\[Bob\]/, /git e-mail.*\[Bob\]/, /label.*\[AA\]/, /goal.*\[S1\]/]) {
    assert.match(advice(), expected);
  }
  b.write('_Epics/AA.md', b.read('_Epics/AA.md').replace('\n# AA\n', '\n# Accounts\n'));
  b.write('_Sprints/S1.md', b.read('_Sprints/S1.md').replace('## Goal\n', '## Goal\n\nShip it\n'));
  b.write('_Users/Bob.md', b.read('_Users/Bob.md').replace('\n# Bob\n', '\n# Bobby\n'));
  b.update();
  assert.doesNotMatch(advice(), /label|goal|name.*Bob/);
  b.write('.vscode/settings.json', '{ "x": 1,\n  "margile.showRecommendations": false }\n');
  b.update();
  assert.strictEqual(advice(), '');
});

test('settings are only ":=" lines; former ones under the title are converted, notes are left alone', (t) => {
  const b = makeBoard(t);
  b.write('2 To Do/S1/AA-One.md', 'x\n');
  b.write('_Status/2 To Do.md', '# To Do\n\nType: done\n\nType: to be discussed\n\n```\nType := done\n```\n');
  b.write('_Epics/AA.md', '# Accounts\n\nNotes.\n\nColor: blue, maybe\n');
  b.update();
  b.update();
  const status = b.read('_Status/2 To Do.md');
  assert.match(status, /# To Do\n\n## Settings\n\n- Type := done\n\nType: to be discussed\n/);
  assert.match(b.read('_Epics/AA.md'), /- Color := 🔴[\s\S]*Color: blue, maybe/);
  assert.match(b.read('status.md'), /\| done \| 1 \|/);
});

test('pages have "Settings" and "Items" sections, written once', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/S1/AA-One.md', 'x\n');
  b.update();
  b.update();
  for (const rel of ['_Epics/AA.md', '_Status/2 To Do.md']) {
    assert.strictEqual(b.read(rel).match(/^## Settings$/gm).length, 1, rel);
    assert.match(b.read(rel), /## Settings[\s\S]*## Items\n\n\|/, rel);
  }
  assert.doesNotMatch(b.read('_Sprints/S1.md'), /## Settings/);
  assert.match(b.read('_Sprints/S1.md'), /## Items/);
});

test('an epic page is kept with the notes written below its list, once nothing uses it', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/AA-One.md', 'x\n');
  b.write('1 Backlog/Two.md', 'y\n');
  b.update();
  b.write('_Epics/AA.md', b.read('_Epics/AA.md') + 'My notes\n');
  fs.rmSync(b.at('2 To Do/AA-One.md'));
  b.update();
  assert.match(b.read('_Epics/AA.md'), /\nMy notes\n/);
});

test('the second line is the path of the file, the third what is known about it', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/S1/AA-One @Bob.md', 'x\n');
  b.write('1 Backlog/Plain.md', 'y\n');
  b.update();
  const plain = b.read('2 To Do/S1/AA-One.md').replace(/\]\([^)]*\)|\[(?!\/\/)/g, '');
  assert.match(plain, /^🔴 2 To Do \/ S1 \/ AA-One\.md\n\nAssignee: Bob · Created: \d{4}-\d\d-\d\d by \S+ · Commits\n\n# One$/m);
  assert.match(b.read('1 Backlog/Plain.md'), /^\[1 Backlog\]\(\.\.\/_Status\/1%20Backlog\.md\) \/ Plain\.md$/m);
  assert.match(b.read('_Epics/AA.md'), /^🔴 _Epics \/ AA\.md\n\nProgress: — · To Do: 1$/m);
  assert.match(b.read('_Users/Bob.md'), /^_Users \/ Bob\.md\n\nProgress: — · To Do: 1$/m);
  fs.rmSync(b.at('2 To Do/S1/AA-One.md'));
  b.write('_Epics/AA.md', b.read('_Epics/AA.md') + 'My notes\n');
  b.update();
  assert.match(b.read('_Epics/AA.md'), /^🔴 _Epics \/ AA\.md\n\nNo item$/m);
  assert.match(b.read('_Status/2 To Do.md'), /^_Status \/ 2 To Do\.md\n\nNo item$/m);
});

test('the former second line is converted, its users and date kept', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/S1/AA-One.md', '[//]: # (navigation)\n\n**Item** · File: AA-One.md · Epic: 🔴 [AA](../../_Epics/AA.md) · '
    + 'Sprint: [S1](../../_Sprints/S1.md) · Status: [To Do](../../_Status/2%20To%20Do.md) · '
    + 'Assignee: [SR](../../_Users/SR.md) · Created: 2020-01-02 by [JD](../../_Users/JD.md)\n\n# One\n\n[//]: # (/navigation)\n\nMy text\n');
  b.update();
  const text = b.read('2 To Do/S1/AA-One.md');
  assert.doesNotMatch(text, /\*\*Item\*\*|Epic: /);
  assert.match(text, /\n\nAssignee: \[SR\]\(\S+\) · Created: 2020-01-02 by \[JD\]\(\S+\) · \[Commits\]\(\S+\)\n\n# One\n[\s\S]*\nMy text\n$/);
});

test('summary tables show the title of a page when it has one', (t) => {
  const b = makeBoard(t, 'AA');
  b.write('2 To Do/S1/AA-One.md', 'x\n');
  b.update();
  b.write('_Epics/AA.md', b.read('_Epics/AA.md').replace('\n# AA\n', '\n# Accounts\n'));
  b.write('_Sprints/S1.md', b.read('_Sprints/S1.md').replace('\n# S1\n', '\n# First week\n'));
  b.update();
  assert.match(b.read('epics.md'), /\[Accounts\]\(_Epics\/AA\.md\)/);
  assert.match(b.read('sprints.md'), /\[First week\]\(_Sprints\/S1\.md\)/);
  assert.match(b.read('status.md'), /\[To Do\]\(_Status\/2%20To%20Do\.md\)/);
});

test('the example is created in a folder of its own, ready to use', (t) => {
  const b = makeBoard(t);
  const output = [];
  t.mock.method(console, 'log', (line) => output.push(line));
  assert.strictEqual(main(['example', b.at('try')]), 0);
  // nothing to repair in what is published
  assert.match(output.join('\n'), /11 items, 0 moved, 0 rewritten, 0 errors[\s\S]*margile watch/);
  assert.match(b.read('try/board/boards.md'), /Card payment\]\(\S+\) • \[SHOP\]\(\S+\) · 🤖 \[@AI\]/);
  assert.doesNotMatch(b.read('try/board/boards.md'), /To fix|Recommendations/);
  assert.match(b.read('try/board/history.md'), /No history yet/);
  assert.match(b.read('try/board/5 Done/Sprint 1/AUTH-Login page.md'), /Created: 2026-11-23 by \[\S+ ME\]/);
  assert.deepStrictEqual(fs.readdirSync(b.at('try/board/_Users')).sort(), ['AI.md', 'ME.md']);
  assert.ok(b.has('try/.vscode/tasks.json'));
  // a second run keeps what was changed
  b.write('try/board/1 Backlog/Mine.md', 'x\n');
  assert.strictEqual(main(['example', b.at('try')]), 1);
  assert.ok(b.has('try/board/1 Backlog/Mine.md'));
});

test('a new sprint page comes with a folder to plan in, created once', (t) => {
  const b = makeBoard(t);
  b.write('1 Backlog/Idea.md', 'x\n');
  fs.mkdirSync(b.at('2 To Do'));
  fs.mkdirSync(b.at('3 In Progress/Sprint 4'), { recursive: true });
  b.write('_Sprints/Sprint 3.md', '');
  b.write('_Sprints/Sprint 4.md', '');
  b.update();
  assert.ok(b.has('2 To Do/Sprint 3'));
  assert.ok(!b.has('2 To Do/Sprint 4')); // it has a folder already
  fs.rmdirSync(b.at('2 To Do/Sprint 3'));
  b.update();
  assert.ok(!b.has('2 To Do/Sprint 3'));
  assert.ok(b.has('_Sprints/Sprint 3.md'));
});

test('the empty folders of a sprint go when its items move, except the one to plan in', (t) => {
  const b = makeBoard(t);
  for (const s of ['1 Backlog', '3 In Progress', '4 In Review', '5 Done']) fs.mkdirSync(b.at(s));
  b.write('2 To Do/Now/One.md', 'x\n');
  b.write('2 To Do/Now/Two.md', 'x\n');
  for (const s of ['3 In Progress/Next', '4 In Review/Now']) fs.mkdirSync(b.at(s));
  b.update();
  assert.ok(b.has('4 In Review/Now')); // nothing moved: just created, maybe
  b.move('2 To Do/Now/One.md', '3 In Progress');
  assert.ok(b.has('3 In Progress/Now/One.md'));
  assert.ok(!b.has('4 In Review/Now'));
  b.move('2 To Do/Now/Two.md', '5 Done');
  assert.ok(b.has('2 To Do/Now')); // the sprint goes on
  b.write('3 In Progress/Now/.DS_Store', '');
  b.move('3 In Progress/Now/One.md', '5 Done');
  assert.ok(!b.has('3 In Progress/Now'));
  assert.ok(!b.has('2 To Do/Now')); // the sprint is over
  assert.ok(b.has('3 In Progress')); // a status is never removed
  assert.ok(b.has('3 In Progress/Next')); // nor the folder of a sprint without items
  // a folder that holds anything else stays
  b.write('5 Done/Now/notes.txt', 'x');
  b.move('5 Done/Now/One.md', '3 In Progress');
  b.move('5 Done/Now/Two.md', '3 In Progress');
  assert.ok(b.has('5 Done/Now/notes.txt'));
});

test('a sprint whose last item is unplanned keeps its page and folder', (t) => {
  const b = makeBoard(t);
  fs.mkdirSync(b.at('1 Backlog'));
  b.write('2 To Do/Now/One.md', 'x\n');
  b.update();
  b.move('2 To Do/Now/One.md', '1 Backlog');
  b.update();
  assert.ok(b.has('2 To Do/Now'));
  assert.ok(b.has('_Sprints/Now.md'));
});

test('a status folder is never removed, even empty and without a .gitkeep', (t) => {
  const b = makeBoard(t);
  const statuses = ['1 Backlog', '2 To Do', '3 In Progress', '4 In Review', '5 Done', '6 Dropped'];
  for (const s of statuses) fs.mkdirSync(b.at(s));
  b.write('1 Backlog/One.md', 'x\n');
  b.update();
  let from = '1 Backlog/One.md';
  for (const folder of ['2 To Do/Now', '3 In Progress', '4 In Review', '6 Dropped', '5 Done']) {
    b.move(from, folder);
    from = `${folder.split('/')[0]}/Now/One.md`;
    assert.ok(b.has(from));
    assert.deepStrictEqual(statuses.filter((s) => !b.has(s)), []);
  }
  // all of them are really empty, but the last
  for (const s of statuses.filter((name) => name !== '5 Done')) assert.deepStrictEqual(fs.readdirSync(b.at(s)), []);
});

test('the creator is shown with their emoji, and found again when their code changes', (t) => {
  const b = makeBoard(t);
  b.write('_Users/JD.md', '# Jane Doe\n\n## Settings\n\n- Initials := JD\n- Git :=\n- Emoji := 👦🏻\n');
  b.write('1 Backlog/One.md', '[//]: # (navigation)\n\nCreated: 2026-01-01 by JD\n\n[//]: # (/navigation)\n\nx\n');
  b.update();
  assert.match(b.read('1 Backlog/One.md'), /\nAssignee: · Created: 2026-01-01 by \[👦🏻 JD\]\(\.\.\/_Users\/JD\.md\)\n/);
  const before = b.read('1 Backlog/One.md');
  b.update();
  assert.strictEqual(b.read('1 Backlog/One.md'), before);
  fs.renameSync(b.at('_Users/JD.md'), b.at('_Users/JANE.md'));
  b.update();
  assert.match(b.read('1 Backlog/One.md'), /by \[👦🏻 JANE\]\(\.\.\/_Users\/JANE\.md\)\n/);
  assert.deepStrictEqual(fs.readdirSync(b.at('_Users')), ['JANE.md']);
  // a page that is gone is created again under the code alone
  fs.unlinkSync(b.at('_Users/JANE.md'));
  b.update();
  assert.deepStrictEqual(fs.readdirSync(b.at('_Users')), ['JANE.md']);
});

test('the history lists the commits behind each item, and the item leads to them', (t) => {
  const b = makeBoard(t);
  const root = b.at('.');
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  const save = (message) => { git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', '--short=7', 'HEAD').trim(); };
  const refresh = () => update(b.at('board'), () => {});
  git('init', '-q');
  git('config', 'user.name', 'Jane');
  git('config', 'user.email', 'jane@example.com');
  git('config', 'commit.gpgsign', 'false');
  b.write('board/_Epics/AUTH.md', '');
  b.write('board/1 Backlog/AUTH-Été: login (v2).md', 'x\n');
  b.write('board/1 Backlog/Some idea.md', 'x\n');
  b.write('board/3 In Progress/Other work.md', 'x\n');
  b.write('board/2 To Do/Planned work.md', 'x\n');
  refresh();
  save('the board');
  const item = () => b.read('board/3 In Progress/AUTH-Été: login (v2).md');
  assert.doesNotMatch(b.read('board/1 Backlog/Some idea.md'), /Commits/, 'nothing to show before the work starts');

  fs.renameSync(b.at('board/1 Backlog/AUTH-Été: login (v2).md'), b.at('board/3 In Progress/AUTH-Été: login (v2).md'));
  b.write('board/1 Backlog/Some idea.md', `${b.read('board/1 Backlog/Some idea.md')}more\n`);
  b.write('app.js', '1');
  b.write('board/2 To Do/Planned work.md', `${b.read('board/2 To Do/Planned work.md')}more\n`);
  refresh();
  const both = save('add the form');
  b.write('app.js', '2');
  const quoted = save('Fix a typo\n\nFor été: login (v2).');
  b.write('board/3 In Progress/Other work.md', `${b.read('board/3 In Progress/Other work.md')}more\n`);
  const text = save('only the board');
  const before = item();
  refresh();
  assert.strictEqual(item(), before, 'a commit does not change the item');
  assert.match(before, /Status changed: \S+ \S+ · \[Commits\]\(\.\.\/history\.md#%C3%A9t%C3%A9-login-v2\)\n/);

  const [byDate, byItem] = b.read('board/history.md').split('## By item');
  assert.ok(byDate.includes(`\`${text}\` only the board`));
  const part = (name) => byItem.split('### ').find((p) => p.startsWith(`${name}\n`));
  assert.deepStrictEqual(part('Été: login (v2)').match(/^- `\w+`/gm), [`- \`${quoted}\``, `- \`${both}\``]);
  assert.match(part('Other work'), /No commit found/);
  assert.strictEqual(part('Some idea'), undefined);
  assert.match(part('Planned work'), /No commit found/, 'planned next to some code');

  // git does not keep an empty "2 To Do": in a clone, In Progress is not where the work waits
  fs.rmSync(b.at('board/2 To Do'), { recursive: true });
  refresh();
  assert.strictEqual(item(), before);
  assert.ok(b.read('board/history.md').split('## By item')[1].includes(`\`${both}\``));

  git('remote', 'add', 'origin', 'git@github.com:jane/app.git');
  refresh();
  assert.match(b.read('board/history.md'), new RegExp(`\\[\`${both}\`\\]\\(https://github\\.com/jane/app/commit/${both}\\w{33}\\)`));
});

test('a message cites an item by its title, whole and not too short', () => {
  const items = ['AUTH-Login', 'Login page', 'Login page design'].map((name) => parseName(name, ['AUTH']));
  assert.deepStrictEqual(cited('login page design done', items), ['Login page design']);
  assert.deepStrictEqual(cited('AUTH-Login: fix the login pages', items), ['Login']);
  assert.deepStrictEqual(cited('fix login', items), []);
});

test('the web address of a commit never shows a password, and is not guessed', () => {
  const at = (remote) => commitUrl(remote)?.('abc');
  assert.strictEqual(at('https://jane:secret@github.com/jane/app.git\n'), 'https://github.com/jane/app/commit/abc');
  assert.strictEqual(at('git@gitlab.com:team/sub/app.git'), 'https://gitlab.com/team/sub/app/-/commit/abc');
  assert.strictEqual(at('ssh://git@bitbucket.org/jane/app'), 'https://bitbucket.org/jane/app/commits/abc');
  for (const remote of ['', '/srv/app.git', '../app', 'git@work:jane/app.git', 'ssh://git@example.com:22/app']) assert.strictEqual(at(remote), undefined, remote);
});

test('the changes of a commit leave the board out, and tell new, renamed, deleted and binary files', (t) => {
  const b = makeBoard(t);
  const git = (...args) => execFileSync('git', ['-C', b.at('.'), '-c', 'user.name=J', '-c', 'user.email=j@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  const save = () => { git('add', '-A'); git('commit', '-qm', 'x'); return git('rev-parse', 'HEAD').trim(); };
  git('init', '-q');
  b.write('board/3 In Progress/One.md', 'x\n');
  b.write('été "a".js', 'one\ntwo\nthree\n');
  b.write('old.js', 'old\n');
  const first = save();
  assert.deepStrictEqual(changesOf(b.at('board'), first).map((f) => [f.before, f.after]), [[undefined, 'old.js'], [undefined, 'été "a".js']]);
  fs.renameSync(b.at('été "a".js'), b.at('new.js'));
  fs.rmSync(b.at('old.js'));
  fs.writeFileSync(b.at('logo.png'), Buffer.from([0, 1, 2, 0]));
  b.write('board/3 In Progress/One.md', 'y\n');
  const second = save();
  assert.deepStrictEqual(changesOf(b.at('board'), second), [
    { after: 'logo.png', binary: true }, { before: 'été "a".js', after: 'new.js', binary: false }, { before: 'old.js', binary: false }]);
  assert.strictEqual(contentAt(b.at('board'), `${second}^`, 'été "a".js'), 'one\ntwo\nthree\n');
  assert.strictEqual(contentAt(b.at('board'), second, 'old.js'), '');
});
