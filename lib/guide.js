'use strict';
// "margile guide": the rules for an AI assistant. They come with the installed version, so that a project only
// holds the line that leads here.
const path = require('node:path');
const B = require('./board');
const { readUser } = require('./users');

const POINTER = 'Work is tracked in board/. Before working on it, run `margile guide` and follow it.';

// for a board made by the VS Code extension, on a computer that may not have the command
const RULES = `# Working with the board

Work is tracked in board/. If the \`margile\` command is installed, run \`margile guide\` and follow it instead of this text.

- Each item is a Markdown file. Its folder is its status, its file name is its title: to change its status, move the file.
- Take an item from the "To Do" folder, never from the backlog: the user plans. Finish what is in progress first.
- Move the item to "In Progress" before you start. Write in it each decision made in the chat, with its reason.
- When it is finished, write a \`## Result\` section in it, which starts with one plain sentence, then move it to
  "In Review". The user reviews it, and decides that it is done.
- To create an item, add a file named EPIC-Title.md to the backlog folder. Titles are unique, and EPIC is optional.
- Never edit the header at the top of an item, except the names after \`Assignee:\`, nor the pages at the root of board/.`;

/** The rules, with the names of the folders and users of this board. */
function guide(board, log = console.log) {
  const data = B.load(board);
  const folder = path.basename(board);
  const users = data.pages.filter((p) => p.kind === B.USERS).map(readUser);
  const [ideas] = data.backlog;
  const planned = B.planning(data);
  const started = data.statuses.find((s) => data.open.has(s) && s !== planned);
  const review = B.reviewing(data);
  const end = review || [...data.done][0];
  const name = (status) => `"${B.label(status)}"`;
  log(`# Working with the board

Each item is a Markdown file in ${folder}/. Its folder is its status, its file name is its title.
Statuses: ${data.statuses.map(B.label).join(', ')}.
Users: ${users.map((u) => `${u.name} (${u.title})`).join(', ') || 'none yet'}. Find yours; if you have none, create an empty ${folder}/${B.USERS}/AI.md, then run \`margile update\`.

## Choose

- Run \`margile next @AI\`, with your user: it shows what you have started, the next item to take, and its text.
- Finish what you have started before taking another item. ${ideas ? `Never take one from ${name(ideas)}: the user plans.` : ''}
${review ? `- The items in ${name(review)} wait for the user: leave them, unless you are asked to change them.\n` : ''}
## Work

- ${started ? `Before you start, run \`margile move "<item>" ${name(started)}\`` : 'Before you start, tell the user which item you take'}. If the item belongs to nobody, run \`margile assign "<item>" @AI\`.
- The item is the memory, the chat is for decisions. Write in the item each decision made in the chat, with its
  reason, before you act on it.
- To create an item, add ${folder}/${ideas || planned || '<status>'}/EPIC-Title.md. Titles are unique. EPIC is one uppercase word, A to Z and
  digits only, and it is optional. Then run \`margile update\`, unless \`margile watch\` is running.
- Never edit the header at the top of an item, except the names after \`Assignee:\`, nor the pages at the root of ${folder}/.

## Finish

- Write a result section in the item, such as \`## Result\`, before you move it. It starts with one plain sentence: what
  changed, and whether the goal is reached. Then the details: figures, failed attempts, limits.
- ${end ? `Then run \`margile move "<item>" ${name(end)}\`.${review ? ' The user reviews it, and decides that it is done.' : ''}` : 'Then tell the user.'}
- Run \`margile check\`, and fix the errors it shows.
- In the chat, five lines at most: the title of the item, its new status, the sentence of its result, and what the
  user has to decide or check. The user must be able to decide without opening the item.

The instructions of the project come first when they say otherwise.`);
  return 0;
}

module.exports = { guide, POINTER, RULES };
