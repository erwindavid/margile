<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/erwindavid/margile/main/site/logo-light.svg">
  <img src="site/logo-dark.svg" width="96" height="96" alt="">
</picture>

# Margile

**Agile boards made of Markdown files. Move a file, move the work.**

For solo developers whose project is outgrowing its `TODO.md`, and for the AI assistants that code with them.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/erwindavid/margile/main/example/media/margile-demo-light.webp">
  <img src="example/media/margile-demo-dark.webp" alt="In VS Code, the file SHOP-Order refund.md is created in a sprint folder of To Do and gets a header with links once saved; a click opens the board, which shows its card; the file is then dragged to Done, its card changes column, and a notification says it">
</picture>

*Create a file, write, save, and it is on the board. Drag it to another folder: the board follows.*

Each item is a Markdown file, and each status is a folder. You work in the VS Code explorer, and __Margile__ writes the boards, the summaries and the links between pages.

**No server, no database, no account: your board lives in your repository, next to your code.**

There is little to learn: **the folder is the status, the file name is the title.**

## Quick start

### In VS Code, without a terminal

1. Install the [VS Code extension](https://margile.erwindavid.com/docs#extension).
2. Open your project, click the Margile icon on the left, then **Create a Board**. **Try an Example** creates one
   that is already filled in, to play with.

The board stays up to date while VS Code is open, and a notification tells you when an item is ready for review.

### With the command line

Install it once, with Node.js 18 or later:

```
npm install -g margile
```

or with Python 3.10 or later, without Node.js:

```
uv tool install margile
```

`pipx install margile` works too. On a Mac, [Homebrew](https://brew.sh) installs everything it needs:

```
brew install erwindavid/tap/margile
```

Then, in your project:

```
margile init
margile watch
```

`init` creates the board and the VS Code settings in your project. `watch` updates the boards and links in real time as
you work on your files.

To try it first without installing, run `npx margile example`, or `uvx margile example` with Python: it creates a `margile-example` folder with a board
to play with. Delete the folder when you are done.

### Your first items

Create your first items, such as `board/1 Backlog/Login page.md`. No title needed, the file name is
the title: just focus on the content, and Margile takes care of the metadata.

To see your board, click the Margile icon. Without the extension, right-click `board/boards.md` and choose **Open
Preview**. Click a card, a sprint or an epic: its page opens in the same tab, as on a website. [Other
editors](https://margile.erwindavid.com/docs#start) with a Markdown preview work too.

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
| create an item | create a file, such as `An idea.md`, or run `margile add "An idea"` |
| create an epic | create an empty page, such as `_Epics/Plane.md` |
| attach an item to it | start its name with the epic: `Plane - Engine.md` |
| change its status | drag it onto a status folder: it keeps its sprint |
| start a sprint | create an empty `_Sprints/Sprint 3.md`: Margile fills it in and creates `2 To Do/Sprint 3` |
| plan it in a sprint | drag it into `2 To Do/Sprint 3` |
| close a sprint | right-click its folder, then **Close Sprint** (with the extension) |
| see the code behind an item | click **Commits** in the item, or right-click it, then **Show Commits** (with the extension) |
| assign it | write `ME` after `Assignee:` in its header |

Epics, sprints, statuses and users each get their own page, and all pages are linked. Margile also writes a roadmap,
progress figures and a history read from git.

This repository contains an example project: open [`example/board/boards.md`](example/board/boards.md) to see
a board with its epics, sprints, users and items.

## Working with an AI assistant

Your board is just files, so any assistant that can edit your project can use it: no plugin, no connector, no API key.
The **Create a Board** button writes the rules for it in `board/guide.md`, and leads it there from `AGENTS.md`.
`margile init` adds this line to `AGENTS.md`, included by `CLAUDE.md`, instead. If your project already has one of
these files, add it yourself:

```
Work is tracked in board/. Before working on it, run `margile guide` and follow it.
```

Then "go on with the next item" is enough: the assistant picks the item, does the work, writes the result in it and
moves it to In Review. You run `margile next` to see what waits for you.
[See a day together](https://margile.erwindavid.com/docs#ai).

## Commands

| Command | Effect |
|---|---|
| `margile init` | creates an empty board, without overwriting any file |
| `margile example` | creates a folder with an example board to try |
| `margile watch` | updates the board each time you save or move a file, and does what you type: `add An idea`, `move An idea > Done`, `review`, `next`, `help` |
| `margile update` | updates the board once |
| `margile add "An idea"` | creates an item in the backlog |
| `margile next` | shows what to review, what is in progress, and what to start |
| `margile check` | shows what is wrong, such as titles used twice or broken links |
| `margile guide` | shows the rules of the board for an AI assistant |
| `margile assign "Login page" @ME` | assigns items |
| `margile move "Login page" "In Progress"` | moves items to a status or a sprint |

## Good to know

- **Nothing leaves your computer**: Margile makes no network access.
- **Your git e-mail is written in your `_Users` page**, to link your commits to you. If your repository is
  public, use the `noreply` address of your git host.
- **Titles are unique**, even across epics: `AUTH-Login page` and `SHOP-Login page` conflict.
- **Statuses are yours**: add, rename or delete the folders, and number them to order them.

The [documentation](https://margile.erwindavid.com/docs) covers the rest on one page: sprints, statuses, users, colors,
settings, and what to do when something is wrong. What is new in each version is in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE)
