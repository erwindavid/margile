<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/erwindavid/margile/main/site/logo-light.svg">
  <img src="site/logo-dark.svg" width="96" height="96" alt="">
</picture>

# Margile

**Agile boards made of Markdown files. Move a file, move the work.**

For solo developers whose project is outgrowing its `TODO.md`, and for the AI assistants that code with them.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/erwindavid/margile/main/example/media/margile-demo-light.webp">
  <img src="example/media/margile-demo-dark.webp" alt="In VS Code, the file SHOP-Order refund.md is created in a sprint folder of To Do and gets a header with links once saved; a click opens the board, which shows its card; the file is then dragged to Done, and its card changes column">
</picture>

*With `margile watch` running: create a file, write, save, and it is on the board. Drag it to another folder: the board follows.*

Each item is a Markdown file, and each status is a folder. You work in the VS Code explorer, and __Margile__ writes the boards, the summaries and the links between pages.

**No server, no database, no account: your board lives in your repository, next to your code.**

There is little to learn: **the folder is the status, the file name is the title.**

## Quick start

__Margile__ requires Node.js 18 or later and has no other dependency:

```
npm install -g margile
```

To try it first without installing, run `npx margile example`: it creates a `margile-example` folder with a board
to play with. Delete the folder when you are done.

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

## See your board

In VS Code, right-click `board/boards.md` and choose **Open Preview**, or open the file and press `Cmd+Shift+V`
(`Ctrl+Shift+V` on Windows and Linux). The preview shows the board instead of its text. Click a card, a sprint or an
epic: its page opens in the same tab, as on a website.

Margile is designed for VS Code. Other editors with a Markdown preview, such as Zed or the JetBrains IDEs, also show
the board, but they open each page in another tab.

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
| start a sprint | create an empty `_Sprints/Sprint 3.md`: Margile fills it in and creates `2 To Do/Sprint 3` |
| plan it in a sprint | drag it into a folder under a status, such as `2 To Do/Sprint 2` |
| change its status | drag it onto a status folder: it keeps its sprint |
| unplan it | drag it onto the backlog |
| assign it | write `ME` after `Assignee:` in its header, or run `margile assign "Login page" @ME`. Until then it belongs to nobody |
| close a sprint | create `_Sprints/Sprint 3.md`, then run `margile move "Sprint 2" "Sprint 3"`: only the open items move. You can also drag them yourself |

Epics, sprints, statuses and users each get their own page, where you can add notes, and all pages are linked.
To add a user, a sprint or an epic yourself, create an empty file, such as `_Users/SR.md`: Margile fills it in.
Margile also writes a roadmap, progress figures and a history read from git.

This repository contains an example project: open [`example/board/boards.md`](example/board/boards.md) to see
a board with its epics, sprints, users and items.

## Working with an AI assistant

Your board is just files, so any assistant that can edit your project can use it: no plugin, no connector,
no API key. It reads the board to see where things stand, writes new items, and moves them as the work
progresses. You see it all on the same board.

You can assign items to it too: give it a page, such as `_Users/AI.md`, and an emoji such as 🤖.

`margile init` adds this line to `AGENTS.md`, included by `CLAUDE.md`. If your project already has one of these files,
add it yourself:

```
Work is tracked in board/. Before working on it, run `margile guide` and follow it.
```

`margile guide` prints the rules for the assistant: how to choose an item, write down the decisions and the result,
and report to you. They come with Margile, so they stay up to date. Keep the rules of your own project in your file.

Then "go on with the next item" is enough. The assistant runs `margile next @AI`, does the work and moves the item to
In Review. You run `margile next` to see what waits for you:

```
To review: 1
  Order receipt · @AI · since yesterday

In progress: none

To Do: 2
  Next: Gift cards · Sprint 2 · @ME
  File: board/2 To Do/Sprint 2/SHOP-Gift cards.md
  To start it: margile move "Gift cards" "In Progress"
  1 for others: @AI
```

`margile watch` also tells you when an item comes to be reviewed.

## Commands

| Command | Effect |
|---|---|
| `margile init [folder]` | creates an empty board, without overwriting any file |
| `margile example [folder]` | creates a `margile-example` folder, or the one you name, with an example board to try |
| `margile watch [folder]` | updates the board each time you save or move a file, until you press `Ctrl+C` |
| `margile update [folder]` | updates the board once |
| `margile check [folder]` | shows what is wrong, with the file and the line: titles used twice, misplaced files, broken links. It changes nothing, and ends with an error code for your scripts |
| `margile next [@<user>]` | shows the items to review, those in progress, and the next one for you, from the oldest sprint. Name a user, such as `@AI`, to see only theirs, with the text of the item to work on. It changes nothing |
| `margile guide [folder]` | shows the rules of the board for an AI assistant |
| `margile assign "<item>"... @<user>...` | assigns items to users who have a page, such as `_Users/ME.md`; `@nobody` removes them |
| `margile move "<item>"... "<destination>"` | moves items to a status, a sprint or both |

Name an epic, a sprint or a status to take all its items at once. When you name an epic or a sprint, the items
in Done or Dropped are skipped, and the terminal lists them. To take one anyway, name the item itself:

```
margile assign AUTH @ME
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
- **Empty sprint folders tidy themselves up** when an item moves. The one in To Do stays until the sprint is over,
  and the status folders always stay.
- **Move files, not whole folders**, and save an item before you move it.
- **The items to review are those of the last `open` status**, here In Review, when there are at least three.
  `margile next` shows them all, whoever they are assigned to.
- **Statuses are yours**: add, rename or delete the folders, and number them to order them. The page of each
  one, in `_Status/`, says whether it counts as `backlog`, `open` or `done`.
- **The last item moved comes first** in the columns of the work started or finished. The header of each item
  says when it last changed status, after `Status changed:`.
- **The rest is listed in the order of the explorer**, by file name. Only the board shows the latest sprint first:
  give sprints a number, such as `Sprint 3`, or the year and week, such as `2026S02`.
- **The board shows up to 10 cards per column in each sprint**, to stay short. Below them, a link such as
  `+ 5 more` opens the page of the sprint, which shows them all. The figures always count every item.
- **To rename a sprint or an epic, change the `#` title of its page**, in `_Sprints/` or `_Epics/`. Keep the file
  name: it links the page to its items.
- **Epics have a color**: change the emoji after `Color :=` in their page, in `_Epics/`.
- **The page of a user, in `_Users/`, holds their initials and an emoji if they want one.** Change the initials
  there or rename the file: the other follows, and so do the items.
- **What is new** in each version is in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE)
