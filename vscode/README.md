<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/erwindavid/margile/main/site/logo-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/erwindavid/margile/main/site/logo-dark.png">
  <img src="https://raw.githubusercontent.com/erwindavid/margile/main/vscode/icon.png" width="96" height="96" alt="">
</picture>

# Margile for VS Code

Shows the board of a [Margile](https://github.com/erwindavid/margile) project, where each item is a Markdown file and each
status is a folder.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/erwindavid/margile/main/site/demo-still-light.webp">
  <img src="https://raw.githubusercontent.com/erwindavid/margile/main/site/demo-still-dark.webp" alt="In VS Code, the explorer shows the folders of the statuses, next to a board with a column per status and a card per item; a notification says that the item Order refund is done">
</picture>

- The icon in the activity bar opens the preview of the board.
- The status bar counts the items to review. Hover to read their titles, or click to open the board.
- A notification says when an item changes status, with a button to open it.
- The board stays up to date while VS Code is open. If `margile watch` is running, the extension leaves it to it.
- To stop the updates, hover the button in the status bar, then click "Stop". The button then says "Board not updating":
  click it to start them again.

If the project has no board, click the icon, then "Create a Board". The `margile` command is not needed.
"Try an Example" creates a board already filled in, in a folder of its own.

To close a sprint, right-click its folder or its page, then "Close Sprint": what is not finished goes where you choose.

To see the code behind an item, right-click it, then "Show Commits". A commit belongs to an item if it changes both the item
and the code, or if its message has the title of the item.

The extension only updates a board made by Margile: it writes its pages and the header of its items. To report a problem,
[open an issue](https://github.com/erwindavid/margile/issues).
