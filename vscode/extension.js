'use strict';
// A button for the board, the number of items to review, and a notification when an item changes status. It only reads: "margile watch" does the work.
const path = require('node:path');
const vscode = require('vscode');
const B = require('./board'); // the one of margile, copied when the extension is packaged

const TITLES_MAX = 10;
const TOASTS_MAX = 3;
const LATE = 5000; // "margile watch" writes the header of an item within a second or two
const START = 'Start margile watch';

function activate(context) {
  let page; // the boards.md of this project
  let watcher;
  let timer;
  let lateTimer;
  let late = 0; // since when an item has waited for its header
  let offered = false;
  let places; // the status of each item, by title, at the last count
  const api = { toast: vscode.window.showInformationMessage }; // replaced in the tests
  const bar = vscode.window.createStatusBarItem('margile.review', vscode.StatusBarAlignment.Left);
  bar.name = 'Margile';
  bar.command = 'margile.open';

  /** Opens the preview of an item, wherever it is by now. */
  const openItem = async (name) => {
    const item = B.load(path.dirname(page.fsPath)).items.get(name);
    if (item) await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.joinPath(page, '..', item.path));
  };

  /** Runs the task that "margile init" installs, or the command in a terminal. */
  const startWatch = async () => {
    const task = (await vscode.tasks.fetchTasks()).find((t) => t.name === 'Margile: watch');
    if (task) {
      await vscode.tasks.executeTask(task);
      return;
    }
    const terminal = vscode.window.createTerminal({ name: 'Margile: watch', cwd: vscode.Uri.joinPath(page, '..') });
    terminal.sendText('margile watch');
    terminal.show(true);
  };

  /** Offers to start "margile watch", once, when items stay without an up to date header. */
  const checkWatch = (data) => {
    if (![...data.items.values()].some((i) => !i.duplicate && i.text.trim() && B.lastStatus(i.text) !== i.status)) {
      late = 0;
      offered = false;
      return;
    }
    late ||= Date.now();
    const left = LATE - (Date.now() - late);
    if (left > 0) {
      clearTimeout(lateTimer);
      lateTimer = setTimeout(count, left + 50);
    } else if (!offered) {
      offered = true;
      api.toast('The board is not being updated.', START).then((answer) => answer && startWatch());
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
    const found = await vscode.workspace.findFiles('**/boards.md', '**/node_modules/**');
    const [first] = found.sort((a, b) => depth(a) - depth(b) || a.path.localeCompare(b.path));
    if (first?.toString() !== page?.toString()) {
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
    count();
  };

  const open = async () => {
    if (!page) await find();
    if (page) await vscode.commands.executeCommand('markdown.showPreview', page);
    await vscode.commands.executeCommand('workbench.view.explorer');
  };

  // VS Code has no button on the left, only icons that show a panel: this one opens the board, then gives way
  const view = vscode.window.createTreeView('margile.board', {
    treeDataProvider: { getChildren: () => [], getTreeItem: (item) => item },
  });
  const boards = vscode.workspace.createFileSystemWatcher('**/boards.md', false, true, false);
  context.subscriptions.push(bar, view, boards,
    vscode.commands.registerCommand('margile.open', open),
    view.onDidChangeVisibility(({ visible }) => { if (visible) open(); }),
    boards.onDidCreate(find), boards.onDidDelete(find),
    vscode.workspace.onDidChangeWorkspaceFolders(find),
    { dispose: () => { clearTimeout(timer); clearTimeout(lateTimer); watcher?.dispose(); } });
  return find().then(() => Object.assign(api, { bar, view })); // for the tests
}

module.exports = { activate };
