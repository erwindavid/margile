# Changelog

## 0.5.0

- **An epic is a page in `_Epics`, and nothing else.** Create `_Epics/Plane.md`, then start the name of an item with it and a
  dash between spaces, `_` or `:`, such as `Plane - Engine.md`. In uppercase, the spaces are optional: `HOM-Plan.md`. An uppercase word no longer creates an epic: `API design.md` is now a title.
- Your epics stay as they are: they already have a page. Only names with a space alone, such as `HOM Plan.md`, leave their
  epic: write `HOM-Plan.md`.
- When a name could start with an epic that has no page, such as `Home - Paint.md`, the board says so under "Recommendations".
- Margile no longer removes the page of an epic that has no items.
- The progress also says what waits for a review: `25 % · 50 % to review`.
- The guide: when you tell your AI assistant in the chat that an item is good, it moves it to Done.

## 0.4.11

- The name of an epic no longer has to be in uppercase. Create its page, such as `_Epics/Plane.md`, then start the name of an
  item with it and a dash, `_` or `:`: `Plane - engine.md`. Accents and several words work too. `Plane ticket.md` stays a title.
- Uppercase words work as before: `AUTH-Login page.md` creates the epic `AUTH` by itself.
- If you already have an item named `Plane - engine`, its title becomes `engine` once `_Epics/Plane.md` exists.

## 0.4.10

- The guide for your AI assistant is lighter: shorter items, and a sprint, an epic or a new item offered when it sees the need.
- The example shows how an item grows, from one line to questions and a result.
- When you create a board in a project without git, a button offers to create a git repository, to keep the history of your
  code and of the board. The guide asks your AI assistant to offer it too.

## 0.4.9

- The button in the status bar, the notifications and the "Open the Board" command open the board only: the side bar stays as
  it is. The icon in the activity bar still shows the explorer next to the board.

## 0.4.8

- The page of the extension shows the logo once, in its header.

## 0.4.7

- The icon has an outline instead of a black square, and the page of the extension has a new image, with the notification.

## 0.4.6

- An item that you delete, then create again with the same title, is a new item: there is no more notification that it moved.

## 0.4.5

- The button and the notifications use the name of your own folder: "2 In Review" by default, "2 Testing" if you renamed it.
- The links of the board work again after VS Code restarts the extensions, for example to update one. The previews that were
  open used to stay on screen without answering: they are now replaced by a new one.

## 0.4.4

- One button in the status bar instead of two. It counts the items to review, and a click opens the board. If the updates are
  stopped, it says "Board not updating", and a click starts them again. To stop them, hover the button, then click "Stop".

## 0.4.3

- The preview of the board is the ordinary one of VS Code again, no longer locked.

## 0.4.2

- The board stays open when you create or open an item. Its preview used to show that item instead, blank for a new one.
- The board of a project is kept up to date as soon as VS Code opens it, like with `margile watch`. There is no question to
  answer any more.
- A button in the status bar shows whether the board is up to date. Click it to stop the updates, or to start them again.
  The choice is kept for each board.

## 0.4.1

- In a new project, the explorer hides the `.gitkeep` files, which are only there for git to keep the empty folders.

## 0.4.0

- "Show Commits", with a right-click on an item, lists the commits behind it and shows the code that each one changed.
- The History page has the number of each commit, and the commits of each item. Each item outside the backlog leads to its own.

## 0.3.0

- "Close Sprint", with a right-click on the folder or the page of a sprint, moves what is not finished to the next sprint,
  to another one or to the backlog.
- "Try an Example" creates a board already filled in, in a folder of its own.
- The Sprints page shows the latest sprint first.

## 0.2.0

Without the `margile` command: a button creates the board, and the extension keeps it up to date once you agree.
The rules for an AI assistant are in `board/guide.md`, which follows the names of your statuses and users.

## 0.1.0

First version: the board from the activity bar, the items to review in the status bar, and a notification when an item
changes status.
