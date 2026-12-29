'use strict';
// A button for the board, the number of items to review, and a notification when an item changes status.
// It can also create the board, and keep it up to date once the user agrees.
const { fork } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
// the code of margile, copied by build.js
const B = require('./margile/lib/board');
const { held } = require('./margile/lib/lock');
const { init, example } = require('./margile/lib/init');
const S = require('./margile/lib/sprints');

const TITLES_MAX = 10;
const TOASTS_MAX = 3;
const LATE = 5000; // "margile watch" writes the header of an item within a second or two
const CHECK = 5000; // leaves the time to a "margile watch" started with the project to come first
const FAILURES_MAX = 3;
const YES = 'Keep Up to Date';
const NEVER = 'Not for This Project';
const REVIEW = 'Write the Review';
const DETAILS = 'Show Details';

function activate(context) {
  let page; // the boards.md of this project
  let watcher;
  let timer;
  let lateTimer;
  let late = 0; // since when an item has waited for its header
  let offered = false;
  let places; // the status of each item, by title, at the last count
  let updating; // the process that updates the board
  let failures = 0;
  let problems = ''; // the errors already told
  const output = vscode.window.createOutputChannel('Margile');
  let closable = ''; // where the menu "Close Sprint" shows
  const api = {
    toast: vscode.window.showInformationMessage,
    pick: vscode.window.showQuickPick,
    ask: vscode.window.showInputBox,
    folder: vscode.window.showOpenDialog,
    openFolder: (uri, options) => vscode.commands.executeCommand('vscode.openFolder', uri, options),
  }; // replaced in the tests
  const bar = vscode.window.createStatusBarItem('margile.review', vscode.StatusBarAlignment.Left);
  bar.name = 'Margile';
  bar.command = 'margile.open';

  /** Opens the preview of an item, wherever it is by now. */
  const openItem = async (name) => {
    const item = B.load(path.dirname(page.fsPath)).items.get(name);
    if (item) await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.joinPath(page, '..', item.path));
  };

  const details = (answer) => answer === DETAILS && output.show(true);

  // whether the user wants this board kept up to date: true, false, or undefined when never asked
  const choice = () => page && context.workspaceState.get(`watch:${page.fsPath}`);
  const choose = async (value) => {
    if (!page) return;
    await context.workspaceState.update(`watch:${page.fsPath}`, value);
    failures = 0;
    if (value) keep();
    else stop();
  };

  const stop = () => {
    updating?.kill();
    updating = undefined;
  };

  /** Tells the errors of the board, which nobody would see otherwise, once each time they change. */
  const tellProblems = (text) => {
    const found = text.split('\n').filter((l) => l.startsWith('ERROR ')).map((l) => l.replace(/^ERROR +/, ''));
    if (found.length && found.join('\n') !== problems) {
      api.toast(`${found[0]}${found.length > 1 ? ` (+ ${found.length - 1} more)` : ''}`, DETAILS).then(details);
    }
    problems = found.join('\n');
  };

  /** Updates the board, if the user agreed and if no "margile watch" does. */
  const keep = () => {
    if (updating || !choice() || failures >= FAILURES_MAX) return;
    const board = path.dirname(page.fsPath);
    if (!fs.existsSync(board) || held(board)) return;
    const child = fork(path.join(__dirname, 'watch.js'), [board], {
      silent: true, execArgv: [], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    updating = child;
    child.stdout.setEncoding('utf8').on('data', (text) => {
      output.append(text);
      tellProblems(text);
    });
    child.stderr.setEncoding('utf8').on('data', (text) => output.append(text));
    const ended = (code) => {
      if (updating !== child) return; // stopped on purpose
      updating = undefined;
      if (!code) return; // a "margile watch" took over
      failures += 1;
      if (failures === FAILURES_MAX) api.toast('The board cannot be kept up to date.', DETAILS).then(details);
    };
    child.on('exit', (code, signal) => ended(code ?? signal));
    child.on('error', (e) => {
      output.appendLine(e.message);
      ended(1);
    });
  };

  /** "margile init", in the folder of the project. */
  const create = async () => {
    const folders = vscode.workspace.workspaceFolders || [];
    const folder = folders.length > 1 ? await vscode.window.showWorkspaceFolderPick() : folders[0];
    if (!folder) return;
    const lines = [];
    try {
      init(folder.uri.fsPath, (line) => lines.push(line), true);
    } catch (e) {
      lines.push(`ERROR  ${e.message}`);
    }
    output.appendLine(lines.join('\n'));
    const failed = lines.find((l) => l.startsWith('ERROR '));
    if (failed) {
      api.toast(failed.replace(/^ERROR +/, ''), DETAILS).then(details);
      return;
    }
    await find();
    await choose(true); // the button says it
    await open();
    if (lines.some((l) => l.startsWith('TO DO '))) {
      api.toast('The board is created. Your own settings were left as they are: some lines are to add.', DETAILS).then(details);
    }
  };

  // the example that was just created: its window opens the board by itself
  const fresh = path.join(context.globalStorageUri.fsPath, 'example.txt');

  /** "margile example", in a folder that the user chooses, then opened in a window of its own. */
  const tryExample = async () => {
    const [parent] = await api.folder({
      canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
      title: 'Where to create the folder "margile-example"?', openLabel: 'Create the Example Here',
    }) || [];
    if (!parent) return;
    let project = path.join(parent.fsPath, 'margile-example');
    for (let n = 2; fs.existsSync(project); n += 1) project = path.join(parent.fsPath, `margile-example-${n}`);
    try {
      example(project, (line) => output.appendLine(line), true);
      fs.mkdirSync(path.dirname(fresh), { recursive: true });
      fs.writeFileSync(fresh, project);
    } catch (e) {
      output.appendLine(`ERROR  ${e.message}`);
      api.toast(`The example was not created: ${e.message}`, DETAILS).then(details);
      return;
    }
    await api.openFolder(vscode.Uri.file(project), { forceNewWindow: !!vscode.workspace.workspaceFolders?.length });
  };

  /** In the window of a new example: opens its board and keeps it up to date, as the button said. */
  const welcome = async () => {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!page || !fs.existsSync(fresh) || path.relative(fs.readFileSync(fresh, 'utf8'), root)) return;
    fs.rmSync(fresh);
    await choose(true);
    await open();
    api.toast('This is an example, to play with: drag a file to another status folder, and the board follows. When you are done, delete the folder.');
  };

  /** Shows "Close Sprint" on the folders and the pages of the sprints to close. */
  const markSprints = (data) => {
    const board = path.dirname(page.fsPath);
    const names = new Set(S.closable(data).map((s) => s.name));
    const found = [...data.statuses, B.SPRINTS].flatMap((folder) => {
      const dir = path.join(board, folder);
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter((f) => names.has(B.nfc(folder === B.SPRINTS ? f.replace(/\.md$/i, '') : f)))
        .map((f) => path.join(dir, f));
    });
    if (found.join('\n') === closable) return;
    closable = found.join('\n');
    vscode.commands.executeCommand('setContext', 'margile.closable', found);
  };

  /** Opens the page of a sprint where its review is written. */
  const openReview = async (file) => {
    const document = await vscode.workspace.openTextDocument(file);
    const line = document.getText().split(/\r?\n/).findIndex((l) => /^## Review\s*$/.test(l));
    const at = new vscode.Position(line < 0 ? document.lineCount - 1 : Math.min(line + 1, document.lineCount - 1), 0);
    await vscode.window.showTextDocument(document, { selection: new vscode.Range(at, at), preview: false });
  };

  /** Closes a sprint, given by its folder or its page, or else chosen: its unfinished items go where the user says. */
  const closeSprint = async (uri) => {
    if (!page) return;
    const board = path.dirname(page.fsPath);
    const size = (n) => `${n} item${n > 1 ? 's' : ''}`;
    try {
      const data = B.load(board);
      const list = S.closable(data);
      const asked = uri && B.nfc(path.basename(uri.fsPath).replace(/\.md$/i, ''));
      let sprint = list.find((s) => s.name === asked);
      if (!sprint && list.length > 1) {
        sprint = (await api.pick(list.map((s) => ({ label: s.title, description: `${s.left.length} not finished`, value: s })),
          { title: 'Close a sprint' }))?.value;
        if (!sprint) return;
      }
      sprint ||= list[0];
      if (!sprint) {
        api.toast('There is no sprint to close.');
        return;
      }
      const next = S.nextName(data, sprint.name);
      const others = S.sprints(data).filter((s) => s.name !== sprint.name && (s.left.length || !s.items.length));
      const later = (s) => B.compare(s.name, sprint.name) > 0;
      const existing = [...others.filter(later), ...others.filter((s) => !later(s))]
        .map((s) => ({ label: s.title, description: later(s) ? '' : 'earlier sprint', to: { sprint: s.name } }));
      const choices = [
        ...(sprint.left.length ? existing.filter((c) => !c.description) : []),
        { label: next, description: 'new sprint', to: { sprint: next } },
        { label: 'New sprint…', description: 'with another name', ask: true },
        ...(sprint.left.length ? [
          ...existing.filter((c) => c.description),
          ...[...data.backlog].map((status) => ({ label: B.label(status), description: 'out of any sprint', to: { status } })),
        ] : []),
      ];
      const chosen = await api.pick(choices, {
        title: `Close ${sprint.title}`,
        placeHolder: sprint.left.length ? `${size(sprint.left.length)} not finished: move to…`
          : 'Everything is finished: create the next sprint',
      });
      if (!chosen) return;
      let { to } = chosen;
      if (chosen.ask) {
        const name = await api.ask({ title: 'Name of the new sprint', value: next, validateInput: (v) => S.badName(data, v) });
        if (!name) return;
        to = { sprint: B.nfc(name.trim()) };
      }
      const moved = S.closeSprint(board, sprint.name, to, (line) => output.appendLine(line));
      places = undefined; // these moves are told below
      count();
      const target = to.sprint ? (existing.find((c) => c.to.sprint === to.sprint)?.label || to.sprint) : B.label(to.status);
      const file = path.join(board, B.SPRINTS, `${sprint.name}.md`);
      const buttons = [...(fs.existsSync(file) ? [REVIEW] : []), 'Open the Board'];
      api.toast(`${sprint.title} is closed: ${moved ? `${size(moved)} moved to ${target}` : `${target} is ready`}`, ...buttons)
        .then((answer) => (answer === REVIEW ? openReview(file) : answer && open()));
    } catch (e) {
      output.appendLine(`ERROR  ${e.message}`);
      api.toast(`The sprint was not closed: ${e.message}`, DETAILS).then(details);
    }
  };

  /** Offers to keep the board up to date, once, when nothing does. */
  const checkWatch = (data) => {
    if (fs.existsSync(page.fsPath) && ![...data.items.values()].some((i) => !i.duplicate && i.text.trim() && B.lastStatus(i.text) !== i.status)) {
      late = 0;
      offered = false;
      return;
    }
    late ||= Date.now();
    const left = LATE - (Date.now() - late);
    if (left > 0) {
      clearTimeout(lateTimer);
      lateTimer = setTimeout(count, left + 50);
    } else if (!offered && choice() === undefined) {
      offered = true;
      api.toast('The board is not up to date. Margile can update its files while VS Code is open.', YES, NEVER)
        .then((answer) => answer && choose(answer === YES));
    }
  };

  /** Notifies of the items that changed status since the last count. */
  const tell = (data) => {
    const before = places;
    // an item that is missing, in the middle of a move, keeps its last place
    places = new Map([...(before || []), ...[...data.items.values()].filter((i) => !i.duplicate).map((i) => [i.name, i.status])]);
    if (!before) return;
    // a status that is gone was renamed: its items did not move
    const moved = [...places].filter(([name, status]) => before.has(name) && before.get(name) !== status
      && data.statuses.includes(before.get(name)));
    if (moved.length > TOASTS_MAX) {
      const ready = moved.filter(([, status]) => status === B.reviewing(data)).length;
      api.toast(`${moved.length} items changed status${ready ? `, 👀 ${ready} ready for review` : ''}`, 'Open the Board').then((answer) => answer && open());
      return;
    }
    for (const [name, status] of moved) {
      // only the first "done" status: the others hold what was dropped
      const text = status === B.reviewing(data) ? `👀 Ready for review: ${name}`
        : status === [...data.done][0] ? `✅ ${B.label(status)}: ${name}`
          : `${name}: ${B.label(before.get(name))} → ${B.label(status)}`;
      api.toast(text, 'Open', 'Open the Board')
        .then((answer) => (answer === 'Open' ? openItem(name) : answer && open()));
    }
  };

  /** Counts the items to review. */
  const count = () => {
    if (!page) return bar.hide();
    try {
      const data = B.load(path.dirname(page.fsPath));
      tell(data);
      checkWatch(data);
      markSprints(data);
      const status = B.reviewing(data);
      const names = [...data.items.values()].filter((i) => i.status === status).map((i) => i.name);
      bar.text = status ? `$(eye) ${names.length} to review` : '$(eye) Board';
      bar.tooltip = [...names.slice(0, TITLES_MAX), names.length > TITLES_MAX && `+ ${names.length - TITLES_MAX} more`,
        'Click to open the board'].filter(Boolean).join('\n');
    } catch {
      return undefined; // a file has just moved: the next change counts again
    }
    return bar.show();
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(count, 300);
  };

  /** The board closest to the root of the project. */
  const find = async () => {
    const depth = (uri) => uri.path.split('/').length;
    // git ignores boards.md: in a new clone, only the pages of the statuses tell where the board is
    const found = (await vscode.workspace.findFiles('**/{boards.md,_Status/*.md}', '**/node_modules/**'))
      .map((uri) => (uri.path.endsWith('/boards.md') ? uri : vscode.Uri.joinPath(uri, '..', '..', 'boards.md')));
    const [first] = found.sort((a, b) => depth(a) - depth(b) || a.path.localeCompare(b.path));
    if (first?.toString() !== page?.toString()) {
      stop();
      failures = 0;
      problems = '';
      page = first;
      places = undefined;
      late = 0;
      offered = false;
      watcher?.dispose();
      watcher = page && vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(page, '..'), '**'));
      watcher?.onDidCreate(later);
      watcher?.onDidDelete(later);
      watcher?.onDidChange(later);
    }
    await vscode.commands.executeCommand('setContext', 'margile.hasBoard', !!page);
    await vscode.commands.executeCommand('setContext', 'margile.noBoard', !page);
    count();
  };

  const open = async () => {
    if (!page) await find();
    if (!page) return; // the panel shows the button that creates a board
    if (fs.existsSync(page.fsPath)) await vscode.commands.executeCommand('markdown.showPreview', page);
    await vscode.commands.executeCommand('workbench.view.explorer');
  };

  // VS Code has no button on the left, only icons that show a panel: this one opens the board, then gives way
  const view = vscode.window.createTreeView('margile.board', {
    treeDataProvider: { getChildren: () => [], getTreeItem: (item) => item },
  });
  const boards = vscode.workspace.createFileSystemWatcher('**/boards.md', false, true, false);
  const keeper = setInterval(keep, CHECK);
  context.subscriptions.push(bar, view, boards, output,
    vscode.commands.registerCommand('margile.open', open),
    vscode.commands.registerCommand('margile.create', create),
    vscode.commands.registerCommand('margile.example', tryExample),
    vscode.commands.registerCommand('margile.closeSprint', closeSprint),
    vscode.commands.registerCommand('margile.keep', () => choose(true)),
    vscode.commands.registerCommand('margile.stop', () => choose(false)),
    view.onDidChangeVisibility(({ visible }) => { if (visible) open(); }),
    boards.onDidCreate(find), boards.onDidDelete(find),
    vscode.workspace.onDidChangeWorkspaceFolders(find),
    { dispose: () => { clearTimeout(timer); clearTimeout(lateTimer); clearInterval(keeper); stop(); watcher?.dispose(); } });
  return find().then(welcome).then(() => Object.assign(api, { bar, view, choice, closable: () => closable.split('\n').filter(Boolean), updating: () => updating?.pid })); // for the tests
}

module.exports = { activate };
