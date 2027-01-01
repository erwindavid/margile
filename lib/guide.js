'use strict';
// "margile guide": the rules for an AI assistant. They come with the installed version, so that a project only
// holds the line that leads here. A board made by the VS Code extension has them in board/guide.md, kept up to date:
// they only use files, since the command may not be installed.
const path = require('node:path');
const B = require('./board');
const { readUser } = require('./users');
const { tracked } = require('./history');

const POINTER = 'Work is tracked in board/. Before working on it, run `margile guide` and follow it.';
const FILE_POINTER = `Work is tracked in board/. Before working on it, read \`board/${B.GUIDE}\` and follow it.`;

/** The rules, with the names of the folders and users of this board. */
function rules(board, data, commands) {
  const folder = path.basename(board);
  const users = data.pages.filter((p) => p.kind === B.USERS).map(readUser);
  const [ideas] = data.backlog;
  const planned = B.planning(data);
  const started = data.statuses.find((s) => data.open.has(s) && s !== planned);
  const review = B.reviewing(data);
  const end = review || [...data.done][0];
  const name = (status) => `"${B.label(status)}"`;
  // with the command, or by hand
  const by = (command, hand) => (commands ? command : hand);
  return `# Working with the board

Each item is a Markdown file in ${folder}/. Its folder is its status, its file name is its title.
Statuses: ${data.statuses.map(B.label).join(', ')}.
Users: ${users.map((u) => `${u.name} (${u.title})`).join(', ') || 'none yet'}. Find yours; if you have none, create an empty ${folder}/${B.USERS}/AI.md${by(', then run \`margile update\`', ': Margile fills it in')}.

${tracked(board) ? '' : `This project has no git repository: before you change any file, offer the user to create one, with a .gitignore
and a first commit. The user decides.

`}Keep it simple: the user chooses how much to write and to plan. When you see that something is missing, offer it once, with
the reason, and let the user decide.

## Choose

${by('- Run \`margile next @AI\`, with your user: it shows what you have started, the next item to take, and its text.',
    `- Take an item from ${planned ? `${folder}/${planned}/` : 'the board'}, the oldest sprint first: one with your user after \`Assignee:\`, or else one that belongs to nobody.`)}
- Finish what you have started before taking another item. ${ideas ? `Never take one from ${name(ideas)}: the user plans.` : ''}
${review ? `- The items in ${name(review)} wait for the user. When the user says in the chat that one is good, move it to ${name([...data.done][0] || '')}
  yourself; to change it, write their words in it and move it back to ${name(started)}. Leave the others.\n` : ''}- If the sprint or the epic of an item has a goal, in \`## Goal\` on its page, let it guide what you choose, do and advise.

## Work

- ${started ? by(`Before you start, run \`margile move "<item>" ${name(started)}\``, `Before you start, move the file to ${folder}/${started}/, in the folder of the same sprint if it has one`) : 'Before you start, tell the user which item you take'}. If the item belongs to nobody, ${by('run \`margile assign "<item>" @AI\`', 'write your user after \`Assignee:\`')}.
- The item is the memory: write in it each decision made in the chat, with its reason, before you act on it.
- To create an item, ${by('run \`margile add "Epic - Title"\`', `add ${folder}/${ideas || planned || '<status>'}/Epic - Title.md: Margile adds the header`)}. Titles are unique. The epic is
  optional: it is the name of a page in ${folder}/${B.EPICS}/. For a new epic, create an empty page there.
- Never edit the header at the top of an item, except the names after \`Assignee:\`, nor the pages at the root of ${folder}/.

## Write

An item starts with its goal, in one sentence: what will be different once it is done. The context comes after. For a small
item, this line is enough, and the user's own way of writing comes first. Add a section only when you have something to put
in it, in this order:

- \`## Q&A\`: your questions to the user and their answers, such as \`### AI, 2026-12-30: Keep it?\`. Two or three lines each,
  added at the end, with the user's own words.
- \`## Result\`: written when you hand the item over, or drop it. What changed, in one plain sentence, then five points at
  most, with a line for each attempt that failed, and why. Replace it at each attempt.

An item is not a log: git has the history. Delete your working notes when you hand it over.

## Offer, when you see the need

- The goal of an item changed on the way: a new item, linked to this one.
- Items pile up and the user does not know what comes first: an order, or a sprint with a goal that can be checked.
${review ? `- Items pile up in ${name(review)}: show them in one line each, how to try them, and go through them with the user.\n` : ''}- Several items are about the same thing: an epic.
- A sprint is over: a few lines in its \`## Review\`, reached, missed, to take up again.
- The user corrects the same thing twice: a rule in the instructions of the project.

## Finish

- Write what changed in the item, before you move it.
- ${end ? `Then ${by(`run \`margile move "<item>" ${name(end)}\``, `move the file to ${folder}/${end}/, in the folder of the same sprint if it has one`)}.${review ? ' The user reviews it, and decides that it is done.' : ''}` : 'Then tell the user.'}
${by('- Run \`margile check\`, and fix the errors it shows.\n', '')}- In the chat, say in a few lines what changed, where the goal stands if there is one, and what the user has to decide, so
  that they need not open the item.

The instructions of the project come first when they say otherwise.`;
}

/** "margile guide" */
function guide(board, log = console.log) {
  log(rules(board, B.load(board), true));
  return 0;
}

/** The text of board/guide.md. */
const guideFile = (board) => `${B.GENERATED}${rules(board, B.load(board), false)}\n`;

module.exports = { guide, guideFile, POINTER, FILE_POINTER };
