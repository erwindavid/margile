# Changelog

What changes for you in each version of Margile, the latest first. To update: `npm install -g margile@latest`,
then restart `margile watch`.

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
