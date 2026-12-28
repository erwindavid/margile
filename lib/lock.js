'use strict';
// One "margile watch" per board. The one that runs keeps a file alive in the temporary folder, never in the project.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const STALE = 5000;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // it runs, for someone else
  }
};

const lockOf = (board) => path.join(os.tmpdir(),
  `margile-${createHash('sha1').update(fs.realpathSync(board)).digest('hex').slice(0, 16)}.lock`);

/** The process that updates this board, if any. */
function holder(file) {
  if (!fs.existsSync(file)) return undefined;
  const pid = Number(fs.readFileSync(file, 'utf8'));
  // after a crash or a restart, its number may belong to another program: the date tells
  return pid && Date.now() - fs.statSync(file).mtimeMs < STALE && alive(pid) ? pid : undefined;
}

/** Whether a "margile watch" updates this board. */
function held(board) {
  try {
    return !!holder(lockOf(board));
  } catch {
    return false;
  }
}

/** Holds the board for this process, to be called again every few seconds. Returns the process that already holds it, if any. */
function hold(board) {
  try {
    const file = lockOf(board);
    const pid = holder(file);
    if (pid && pid !== process.pid) return pid;
    if (pid && Date.now() - fs.statSync(file).mtimeMs < STALE / 2) return undefined;
    fs.writeFileSync(file, String(process.pid));
  } catch {
    // no temporary folder to write in: two may run, as before
  }
  return undefined;
}

module.exports = { hold, held };
