'use strict';
// A colour per epic, as an emoji: it shows everywhere. Written in the epic page, where it can be changed.
const fs = require('node:fs');
const path = require('node:path');
const B = require('./board');

const PALETTE = ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '🟤', '⚫', '🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '🟫', '⬛'];

/** Gives each epic page a "Color :=" line if it has none, then each item the colour of its epic. */
function paint(board, data) {
  const pages = data.pages.filter((p) => p.kind === B.EPICS).sort((a, b) => B.compare(a.name, b.name));
  const read = (page) => B.readSetting(page.text, 'Color');
  const used = pages.map(read).filter(Boolean);
  const times = (color) => used.filter((c) => c === color).length;
  data.colors = new Map();
  for (const page of pages) {
    let color = read(page);
    if (color === undefined) { // an empty "Color :=" line means no colour
      color = [...PALETTE].sort((a, b) => times(a) - times(b))[0];
      used.push(color);
      const line = `- Color := ${color}`;
      const after = [/^## Settings[ \t]*$/m, /^# .*$/m].find((heading) => heading.test(page.text));
      const added = after?.source.startsWith('^## ') ? line : `## Settings\n\n${line}`;
      const text = after ? page.text.replace(after, (title) => `${title}\n\n${added}`)
        : `${page.text.trimEnd()}\n\n${added}\n`;
      page.text = text;
      fs.writeFileSync(path.join(board, page.path), text);
    }
    data.colors.set(page.name, color);
  }
  for (const item of data.items.values()) item.color = data.colors.get(item.epic) || '';
}

module.exports = { paint, PALETTE };
