# Margile

**Agile boards made of Markdown files. Move a file, move the work.**

For solo developers whose project is outgrowing its `TODO.md`, and for the AI assistants that code with them.

<img src="https://raw.githubusercontent.com/erwindavid/margile/main/site/demo-still-light.webp" alt="In VS Code, the explorer shows the folders of the statuses, next to a board with a column per status and a card per item">

Each item is a Markdown file, and each status is a folder. Drag a file to another folder: the board follows. No server, no
database, no account: your board lives in your repository, next to your code.

## Install

```
uv tool install margile
```

or `pipx install margile`. Both make the `margile` command available in all your projects. Then, in a project:

```
margile init
margile watch
```

To try it first, `uvx margile example` creates a folder with a board to play with.

## Good to know

- It is written in Python, without any dependency. It needs Python 3.10 or later, and git to show the history.
- It does the same as Margile [on npm](https://www.npmjs.com/package/margile), with the same version numbers, on the same
  boards: some can use one, and others the other. Both are tested to write identical files.

The [documentation](https://margile.erwindavid.com/docs) covers the rest, and the
[changelog](https://github.com/erwindavid/margile/blob/main/CHANGELOG.md) says what is new.

[MIT](https://github.com/erwindavid/margile/blob/main/LICENSE) license.
