# Margile

**Agile boards made of Markdown files. Move a file, move the work.**

For solo developers whose project is outgrowing its `TODO.md`, and for the AI assistants that code with them.

![In VS Code, the file SHOP-Order refund.md is created in a sprint folder and gets a header with links once saved; a click opens the board, which shows its card; the file is then dragged to Done, and its card changes column](example/media/margile-demo.gif)

*Create a file, write, save: it is on the board. Drag it to another folder: the board follows.*

Each item is a Markdown file, and each status is a folder. You work in the VS Code explorer, and __Margile__ writes the boards, the summaries and the links between pages.

**No server, no database, no account: your board lives in your repository, next to your code.**

There is little to learn: **the folder is the status, the file name is the title.**

## Quick start

__Margile__ requires Node.js 18 or later and has no other dependency:

```
npm install -g margile
```

Then, in your project, create the base folders and the VS Code settings:

```
margile init
```

Then start Margile. It updates the boards and links in real time as you work on your files:

```
margile watch
```

Now create your first items, such as `board/1 Backlog/AUTH-Login page.md`. No title needed, the file name is
the title: just focus on the content, and Margile takes care of the metadata.

To see the board, right-click `board/boards.md` and choose **Open Preview**.

## How it works

```
board/
├── 1 Backlog/
│   └── AUTH-Two-factor sign-in.md
├── 2 To Do/
│   └── Sprint 2/
│       └── AUTH-Reset password.md
├── 3 In Progress/
├── 4 In Review/
├── 5 Done/
├── 6 Dropped/
└── boards.md
```

| To… | You… |
|---|---|
| create an item | create a file, such as `An idea.md` |
| attach it to an epic | start its name with the epic in uppercase: `AUTH-Login page.md` |
| plan it in a sprint | drag it into a folder under a status, such as `2 To Do/Sprint 2` |
| change its status | drag it onto a status folder: it keeps its sprint |
| unplan it | drag it onto the backlog |
| assign it | run `margile assign "Login page" @JD`, or name an epic, a sprint or a status |

Epics, sprints, statuses and users each get their own page, where you can add notes, and all pages are linked.
Margile also writes a roadmap, progress figures and a history read from git.

This repository contains an example project: open [`example/board/boards.md`](example/board/boards.md) to see
a board with its epics, sprints, users and items.

## Closing a sprint

Items in a `done` status, such as Done and Dropped, stay in their sprint. You only sort the open ones:

1. Move what you will not carry over to the backlog, or to Dropped: `margile move "Order receipt" Backlog`
2. Create the page of the next sprint, `board/_Sprints/Sprint 3.md`, and write its goal.
3. Carry over the rest, each item keeping its status: `margile move "Sprint 2" "Sprint 3"`
4. Write the review in the page of the sprint you are closing.

A sprint with no open item left is shown as closed.

## Working with an AI assistant

Your board is just files, so any assistant that can edit your project can use it: no plugin, no connector,
no API key. It reads the board to see where things stand, writes new items, and moves them as the work
progresses. You see it all on the same board.

Add this to your `CLAUDE.md` or `AGENTS.md`:

```
Work is tracked in board/. Each item is a Markdown file, and its folder is its status.
- Read board/boards.md for an overview.
- To create an item, add board/1 Backlog/EPIC-Title.md. Titles must be unique.
  EPIC is one uppercase word, A to Z and digits only.
- To change its status, move the file to another status folder.
- Never edit the header at the top of an item, or the generated pages.
- If `margile watch` is not running, run `margile update` after your changes.
```

## Commands

| Command | Effect |
|---|---|
| `margile init [folder]` | creates an empty board, without overwriting any file |
| `margile watch [folder]` | updates the board each time you save or move a file, until you press `Ctrl+C` |
| `margile update [folder]` | updates the board once |
| `margile assign "<item>"... @<user>...` | assigns items to users who have a page, such as `_Users/JD.md` |
| `margile move "<item>"... "<destination>"` | moves items to a status, a sprint or both |

Name an epic, a sprint or a status to take all its items at once. When you name an epic or a sprint, the items
in Done or Dropped are skipped, and the terminal lists them. To take one anyway, name the item itself:

```
margile assign AUTH @JD
margile move "Login page" "In Progress"
margile move "Sprint 1" "Sprint 2"          # carry over the open items; Sprint 2 must exist
margile move AUTH "To Do/Sprint 3"          # create the sprint if needed
```

VS Code can run `margile watch` for you when the folder opens, once you allow automatic tasks.

## Good to know

- **Nothing leaves your computer**: Margile makes no network access.
- **Your git e-mail is written in your `_Users` page**, to link your commits to you. If your repository is
  public, use the `noreply` address of your git host.
- **Titles are unique**, even across epics: `AUTH-Login page` and `SHOP-Login page` conflict.
- **Any uppercase first word is an epic**: `API design` belongs to the epic `API`.
- **Move files, not whole folders**, and save an item before you move it.
- **Statuses are yours**: add, rename or delete the folders, and number them to order them. The page of each
  one, in `_Status/`, says whether it counts as `backlog`, `open` or `done`.
- **Epics have a color**: change the emoji in their page, in `_Epics/`.

## License

[MIT](LICENSE)
