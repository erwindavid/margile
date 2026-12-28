'use strict';
// "margile init", also behind the "Create a Board" button of the VS Code extension.
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');
const { update } = require('./update');
const { POINTER, FILE_POINTER } = require('./guide');

/**
 * Never overwrites a file. With "extension", the project does not need the margile command: no task runs it, and
 * the rules for the AI assistant are in a file of the board.
 */
function init(project, log = console.log, extension = false) {
  const board = path.join(project, 'board');
  if (fs.existsSync(board) && fs.readdirSync(board).length) {
    log(`ERROR  ${board} is not empty: nothing was changed`);
    return 1;
  }
  for (const status of B.DEFAULT_STATUSES) {
    // git ignores empty folders: a placeholder keeps them in a clone
    fs.mkdirSync(path.join(board, status), { recursive: true });
    fs.writeFileSync(path.join(board, status, '.gitkeep'), '');
  }
  fs.mkdirSync(path.join(board, B.USERS));
  fs.writeFileSync(path.join(board, B.USERS, '.gitkeep'), '');
  fs.writeFileSync(path.join(board, '.gitignore'), '# Generated views\n' + B.MENU.map(([, p]) => `/${p}\n`).join(''));
  if (extension) fs.writeFileSync(path.join(board, B.GUIDE), B.GENERATED); // the update writes the rest
  editorSettings(project, log, extension ? ['settings.json'] : undefined);
  assistantFiles(project, log, extension ? FILE_POINTER : POINTER);
  return update(board, log);
}

/** The VS Code settings, unless the project has its own. */
function editorSettings(project, log = console.log, names = ['settings.json', 'tasks.json']) {
  fs.mkdirSync(path.join(project, '.vscode'), { recursive: true });
  for (const name of names) {
    const template = path.join(__dirname, '..', 'templates', name);
    const target = path.join(project, '.vscode', name);
    if (fs.existsSync(target)) log(`TO DO  ${target} already exists: merge ${template} into it`);
    else fs.copyFileSync(template, target);
  }
}

/** The line that leads an AI assistant to the rules, unless the project has its own instructions. */
function assistantFiles(project, log, text) {
  const [agents, claude] = ['AGENTS.md', 'CLAUDE.md'].map((name) => path.join(project, name));
  const present = [agents, claude].filter((f) => fs.existsSync(f));
  if (!present.length) {
    fs.writeFileSync(agents, `${text}\n`);
    // Claude Code reads CLAUDE.md, where this line includes the other file
    fs.writeFileSync(claude, '@AGENTS.md\n');
  } else if (!present.some((f) => /margile guide|board\/guide\.md/.test(fs.readFileSync(f, 'utf8')))) {
    log(`TO DO  for your AI assistant, add this line to ${present[0]}:\n\n  ${text}\n`);
  }
}

module.exports = { init, editorSettings };
