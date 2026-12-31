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

- Margile is written in JavaScript. This package brings its own Node.js, as a dependency (40 to 65 MB to download, about 200 MB on disk): there is
  nothing else to install, and it does not touch a Node.js that you already have.
- It is the same tool as [on npm](https://www.npmjs.com/package/margile), with the same version numbers. Install one or the
  other.

The [documentation](https://margile.erwindavid.com/docs) covers the rest, and the
[changelog](https://github.com/erwindavid/margile/blob/main/CHANGELOG.md) says what is new.

[MIT](https://github.com/erwindavid/margile/blob/main/LICENSE) license.
