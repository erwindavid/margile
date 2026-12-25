# Margile

**Agile boards made of Markdown files. Move a file, move the work.**

[//]: # "![Dragging an item to another status folder updates the board](docs/move.gif)"

Each item is a Markdown file, each status is a folder. You drag files in the VS Code explorer, and
Margile writes the boards, the summaries and the links between pages:

> **Sprint 2** · 5 items · 20 %
>
> | To Do (2) | In Progress (1) | In Review (1) | Done (1) |
> |---|---|---|---|
> | 🟢 Order receipt • *SHOP · @LK* | 🟢 Card payment • *SHOP · @JD* | 🟢 Cart summary • *SHOP · @LK* | 🟡 Payment help page • *DOC · @SR* |
> | 🔵 Reset password • *AUTH · @SR* | | | |

No server, no database, no account: your board lives in your repository, next to your code.

## Quick start

Margile requires Node.js 18 or later and has no other dependency:

```
npm install -g margile
```

Then, in your project:

```
margile init
margile watch
```

1. Create the file `board/1 Backlog/AUTH-Login page.md` and write what you want in it. Margile adds a
   header to it, and creates a page for the epic `AUTH`.
2. Create the folder `board/2 To Do/Sprint 1` and drag the item into it. The sprint gets its page too.
3. Drag the item onto `board/3 In Progress`. It keeps its sprint.
4. Right-click `board/boards.md` and choose **Open Preview** to see the board.

[//]: # "![A new file gets its header, and its epic gets a page](docs/create.gif)"

To look around a board that is already filled, open [the example](example/board/boards.md).

## Concepts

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
├── _Epics/        AUTH.md
├── _Sprints/      Sprint 2.md
├── _Status/       1 Backlog.md, 2 To Do.md…
├── _Users/        SR.md
└── boards.md, epics.md, sprints.md, status.md, users.md, history.md
```

| To… | You… |
|---|---|
| create an item | create a file, such as `AUTH-Login page.md` or `An idea.md` |
| attach it to an epic | start its name with the epic in uppercase: `AUTH-`, `AUTH_` or `AUTH ` |
| create a sprint | create a folder under a status, such as `2 To Do/Sprint 2` |
| plan an item | drag it into a sprint folder |
| change its status | drag it onto a status folder: it keeps its sprint |
| unplan it | drag it onto the backlog: it loses its sprint |
| assign it | run `margile assign "Login page" @JD` |

**Items** are free text: Margile never uses what you write in them. It only manages the header at the
top, which you should not edit.

**Statuses** are the folders of `board/`. Add, rename or delete them as you like, and number them to
order them: the number is never displayed. Each has a type, written in its page:

| Type | Effect |
|---|---|
| `backlog` | not planned yet: an item dragged there loses its sprint |
| `open` | work to do or in progress |
| `done` | counts as done in the progress |

**Sprints** are the folders inside a status, with any name. Their page has a goal, a review and the
board of the sprint.

**Epics** come from the prefix of the items. Their page lists the items of all sprints.

**Users** have one page each. An item belongs to its creator until you assign it to
someone else. Its header holds its users, and each user must have a page: to add one, create
`_Users/JD.md`.

Epic, sprint, status and user pages are created for you. The file name is the **code** (`AUTH`, `SR`)
and the `#` heading is the **title** (`# Sign-in`, `# Sam Roe`), which you can change. Cards and
headers show codes, tables and headings show titles.

## Generated pages

| Page | Content |
|---|---|
| **Boards** | the sprints in progress, then the finished ones, with what to fix and what is left to fill in |
| **Epics** | the progress of each epic, and a roadmap of epics against sprints |
| **Sprints**, **Status**, **Users** | the figures of each one, with links to their pages |
| **History** | what changed, day by day, read from git: it only knows what is committed |

[//]: # "![Going from a board to an epic, then to a sprint](docs/browse.gif)"

As in Scrum, a sprint is in progress as soon as one of its items is neither in the backlog nor done:
there is nothing to declare. The columns of the Boards page stop at 10 cards, while the page of a
sprint shows them all.

The roadmap needs no dates. Each block is an item, filled when it is done:

> | Epic | Sprint 1 | Sprint 2 | No sprint |
> |---|---|---|---|
> | 🔵 Sign-in | ███ 3/3 | ░ 0/1 | ░ 0/1 |
> | 🟡 Documentation | | █ 1/1 | ░ 0/1 |
> | 🟢 Checkout | | ░░░ 0/3 | ░ 0/1 |

To browse in a single tab, open pages with **Open Preview** from the explorer. The preview opened by
`Cmd+Shift+V` (`Ctrl+Shift+V`) opens one tab per link instead.

## Commands

| Command | Effect |
|---|---|
| `margile init [folder]` | creates an empty board and the VS Code settings, without overwriting any file |
| `margile watch [folder]` | updates the board on every save or move |
| `margile update [folder]` | updates the board once |
| `margile assign "<item>"... @<user>...` | assigns items, replacing their previous users |

After `init`, VS Code runs `margile watch` when the folder opens, once you allow automatic tasks.

```
margile assign "Login page" @JD
margile assign "Login page" "Reset password" @JD "@Sam Roe"
```

A user is a code, a full name or a first name. In PowerShell, always quote them: `"@JD"`.

## Settings

Epic, status and user pages have a `## Settings` section, with one `Key := value` per line:

| Page | Setting | Value |
|---|---|---|
| Epic | `- Color := 🔵` | an emoji shown before its items, or nothing |
| Status | `- Type := open` | `backlog`, `open` or `done` |
| User | `- Git := sam@example.com` | the git e-mails of this person, separated by commas |

The `Git` setting links commits to people. Margile fills it when it is empty, and applies your
`.mailmap` if you have one. **These e-mails are written in your repository**: if it is public, use the
`noreply` address of your git host.

Two options go in `.vscode/settings.json`:

| Option | When `false` |
|---|---|
| `"margile.showClosedSprints"` | finished sprints become a line of links on the Boards page |
| `"margile.showRecommendations"` | the recommendations below the boards are hidden |

## Good to know

- **Titles are unique.** An item is identified by its file name without the epic.
  Links to it follow its moves, but not a change of title.
- **Any uppercase first word is an epic**: `API design` belongs to the epic `API`. A single letter
  followed by a space does not count, as in `A new idea`.
- **Move files, not whole folders**, and save an item before you move it.
- **Rename a status while `margile watch` runs**, so that its page follows. Otherwise, set its type
  again.
- **Renaming a sprint folder creates a new page.** Copy your notes from the old one, then delete it.
- **Unused epic and sprint pages are removed**, unless you wrote in them.
- **Names are sorted naturally**: `Sprint 2` comes before `Sprint 10`.

## Development

From a clone of this repository:

```
npm test
npm install -g .    # use the clone as the margile command
```

## License

[MIT](LICENSE)
