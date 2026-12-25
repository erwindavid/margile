'use strict';
// Margile's options live in the VS Code settings of the project, as "margile.<name>".
const fs = require('node:fs');
const path = require('node:path');

/** The settings files that may apply to a board: its own, then the one of the folder holding it. */
const files = (board) => [board, path.dirname(board)].map((d) => path.join(d, '.vscode', 'settings.json'));

/** A true/false option. Read with a pattern, since VS Code allows comments and trailing commas. */
function option(board, name, byDefault) {
  const pattern = new RegExp(`^[^/\\n]*"margile\\.${name}"\\s*:\\s*(true|false)`, 'm');
  for (const file of files(board)) {
    const found = fs.existsSync(file) && fs.readFileSync(file, 'utf8').match(pattern);
    if (found) return found[1] === 'true';
  }
  return byDefault;
}

module.exports = { files, option };
