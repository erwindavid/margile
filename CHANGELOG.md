# Changelog

What changes for you in each version of Margile, the latest first. To update: `npm install -g margile@latest`,
`uv tool upgrade margile` with Python or `brew upgrade margile` with Homebrew, then restart `margile watch`.

## 0.8.0

- **An epic is a page in `_Epics`, and nothing else.** Create `_Epics/Plane.md`, then start the name of an item with it and a
  dash between spaces, `_` or `:`, such as `Plane - Engine.md`. In uppercase, the spaces are optional: `HOM-Plan.md`. An
  uppercase word no longer creates an epic: `API design.md` is now a title.
- Your epics stay as they are: they already have a page. Only names with a space alone, such as `HOM Plan.md`, leave their
  epic: write `HOM-Plan.md`.
- When a name could start with an epic that has no page, such as `Home - Paint.md`, the board says so under "Recommendations".
- Margile no longer removes the page of an epic that has no items.
- **Type your commands in `margile watch`**, without `margile` nor quotes: `add An idea`, `move An idea > Done`, `next`, `help`.
- `margile watch` offers an epic, or a sprint once five items wait to be done, and says what it is for. Type the number of your
  answer, or just go on working.
- **Type `review` in `margile watch`** to go through the items that wait for you, one by one: accept, send back with a remark, or
  later. It offers it once three items wait. When a sprint is over, it offers to write its review and to start the next one.
- It also asks for the goal of a sprint that has none, and what comes next when To Do is empty. `undo` takes back the last move.
- The progress also says what waits for a review: `25 % · 50 % to review`.
- `margile guide`: when you tell your AI assistant in the chat that an item is good, it moves it to Done.
- New: `margile add "An idea"` creates an item in the backlog.

## 0.7.9 (2026-12-31)

- The name of an epic no longer has to be in uppercase. Create its page, such as `_Epics/Plane.md`, then start the name of an
  item with it and a dash, `_` or `:`: `Plane - engine.md`. Accents and several words work too. `Plane ticket.md` stays a title.
- Uppercase words work as before: `AUTH-Login page.md` creates the epic `AUTH` by itself.
- If you already have an item named `Plane - engine`, its title becomes `engine` once `_Epics/Plane.md` exists.

## 0.7.8 (2026-12-31)

- The Python version is now written in Python. It no longer brings Node.js, which took 200 MB: it takes less than 1 MB, and
  has no dependency. Nothing changes in your boards: both versions write the same files. To update: `uv tool upgrade margile`.
- Nothing changes with npm, nor in the VS Code extension.

## 0.7.7 (2026-12-30)

- Margile is also [on PyPI](https://pypi.org/project/margile/), for Python users: `uv tool install margile`. It brings its own Node.js.
- `margile guide` is lighter: your AI assistant writes shorter items, and adds a section only when it has something to put in
  it. It offers a sprint, an epic or a new item when it sees the need, and you decide.
- The example shows how an item grows, from one line to questions and a result, and so does the
  [documentation](https://margile.erwindavid.com/docs#grow).
- `margile next @AI` shows the goal of the sprint and of the epic, if you wrote one under `## Goal` in their page.
- A project without git is offered a repository, to keep the history of its code and of its board: `margile init` says how to
  create it, and `margile guide` asks your AI assistant to offer it. Margile never creates it without asking.
- The [VS Code extension](https://margile.erwindavid.com/docs#extension) has a button for it when it creates a board. To get
  it, install the new file.

## 0.7.6 (2026-12-29)

- In a new project, the VS Code explorer hides the `.gitkeep` files, which are only there for git to keep the empty folders.
  In a project you already have, add this line to `.vscode/settings.json`: `"files.exclude": { "**/.gitkeep": true },`
- The [VS Code extension](https://margile.erwindavid.com/docs#extension) does the same when it creates a board.

## 0.7.5 (2026-12-29)

- The History page lists the commits behind each item: those that change both the item and the code, or whose message has
  the title of the item. Each item outside the backlog has a link to its own, so the first update changes the header of
  these files once.
- The History page shows the number of each commit. If the project is on a site such as GitHub, it leads to the commit there.
- The [VS Code extension](https://margile.erwindavid.com/docs#extension) shows the code behind an item: right-click it, then
  "Show Commits". To get it, install the new file.

## 0.7.4 (2026-12-28)

- The Sprints page shows the latest sprint first, like the board.
- The [VS Code extension](https://margile.erwindavid.com/docs#extension) closes a sprint: right-click its folder, then
  "Close Sprint", and choose where the unfinished items go. To get it, install the new file.
- The extension also has a "Try an Example" button, which creates a board already filled in.

## 0.7.3 (2026-12-28)

- The [VS Code extension](https://margile.erwindavid.com/docs#extension) no longer needs the `margile` command: it creates
  the board with a button, and keeps it up to date while VS Code is open. If you installed it before, install the new file.
- In a board created by the extension, the rules for an AI assistant are in `board/guide.md`. The command keeps this file
  up to date too; earlier versions report it as a misplaced item.

## 0.7.2 (2026-12-28)

- There is now an [extension for VS Code](https://margile.erwindavid.com/docs#extension): it opens the board in one click,
  counts the items to review, and notifies you when an item changes status.
- The [documentation](https://margile.erwindavid.com/docs) is now a page of the site, and the README is shorter.
- A second `margile watch` on the same board says so and stops, instead of repeating every message.
- The page that Margile creates for you with your first item goes away with it, if you wrote nothing in the page.

## 0.7.1 (2026-12-27)

- `margile next` always shows its three parts, even when one is empty: to review, in progress and to do. Without a user,
  it shows what everyone has in progress, and how many items of To Do are for others.

## 0.7.0 (2026-12-27)

- New command `margile next`: what waits for you, from the items to review to the next one to start. An AI assistant runs
  `margile next @AI`, and also gets the text of the item to work on.
- New command `margile guide`: the rules of the board for an AI assistant. A single line in `CLAUDE.md` or `AGENTS.md`
  leads to it, and replaces the block to copy from the README. `margile init` writes this line in a new project.
- New command `margile check`: what is wrong in the board, such as titles used twice, misplaced files, and links in your
  text that lead nowhere. It changes nothing, and ends with an error code, for a script or a git hook.
- The last item moved comes first in In Progress, In Review, Done and Dropped. The header of an item says when it last
  changed status, after `Status changed:`. For the items moved before, the date comes from git: the first update writes
  it in their files.
- When an item moves, the links in its text to your code, images and other files keep working. Until now, planning an
  item in a sprint broke them. The links with a title, as in `[text](page.md "title")`, are repaired too.
- `margile watch` shows each item that moves, as in `SHOP-Order receipt.md: To Do/Sprint 2 → In Progress/Sprint 2`, and
  tells you when one comes to be reviewed.
- The developer of the example is now Morgan Ellis, whose initials are `ME`.

## 0.6.0 (2026-12-26)

- New command `margile example`: it creates a folder with an example board, to try Margile without touching your project.
- An empty page created in `_Sprints/` also gives the sprint a folder in To Do, ready for its items.
- When an item moves, the empty folders of its sprint are removed. The one in To Do stays until the sprint is over.
- The emoji of a user is also shown after `Created: … by` in the header of the items.
- The example shows a solo developer and their AI assistant, instead of a team of three.
- When a column of the board has more than 10 cards, `+ 5 more` opens the page of the sprint, which shows them all,
  instead of the page of the status, which mixes the sprints.

## 0.5.0 (2026-12-26)

- A new item belongs to nobody until you assign it, instead of its creator. Items you already have keep their users.
- To assign an item, you can write `JD` after `Assignee:` in its header. Empty it, or run
  `margile assign "Login page" @nobody`, to remove its users.
- A user can have an emoji, shown before their name: write it after `Emoji :=` in their page, in `_Users/`.
- The page of a user shows their initials, after `Initials :=`. Change them there or rename the file: the other
  follows, and so do the items. Before, the items stayed with a new page under the former initials.
- An empty page created in `_Users/`, `_Sprints/` or `_Epics/` is filled in with its sections and settings.
- Everything is listed in the order of the explorer, by file name: items come by epic, then by title.
  One exception: the board shows the latest sprint first, those in progress before the closed ones.
- The cards of a board are no longer in italics.

## 0.4.1 (2026-12-26)

- The path in a header has spaces around its slashes: `3 In Progress / Sprint 2 / SHOP-Card payment.md`.

## 0.4.0 (2026-12-26)

**The header of every page is rewritten once, at the first update.** Commit your board before, to keep this change
apart from yours. The text, users and dates of your items are kept.

- The header of an item shows its path, where each folder leads to its page, then its users and creation date.
- Epic, sprint, status and user pages show their path too, then their progress and figures. Statuses without
  items are left out.
- The menu follows the path: Status, Sprints, Epics.
- The help of `margile move` says what it keeps, creates and skips.
- Fixed: an epic page could be deleted with a note written below its list, once no item used the epic.

## 0.3.1 (2026-12-25)

- `margile move` and `margile assign` list the finished items they skip in an epic or a sprint.
- When a sprint does not exist, the error says how to create it.

## 0.3.0 (2026-12-25)

- New command `margile move`: moves items, or all those of an epic, a sprint or a status, to a status, a sprint
  or both.
- `margile init` creates the `_Users` folder.

## 0.2.0 (2026-12-25)

- `margile assign` takes an epic, a sprint or a status, to assign all its items at once.

## 0.1.1 (2026-12-25)

- A warning says why a file is ignored, or why a prefix is not read as an epic.
- `margile watch` no longer repeats the same messages, and says why a board cannot be updated.

## 0.1.0 (2026-12-25)

- First version.
