'use strict';
// What is left to fill in to get the most out of Margile. Unlike "To fix", nothing here is wrong.
const B = require('./board');

const own = (page) => B.own(page.text);
const setting = (page, key) => B.readSetting(page.text, key);
/** A "Color:" or "Type:" line, when the page has no "Color :=" or "Type :=" to be read. */
const oldSettings = (page, key) => new RegExp(`^(?:[-*+][ \\t]+)?${key}:(?!=)`, 'mi').test(own(page))
  && setting(page, key) === undefined;
const heading = (page) => own(page).match(/^# (.+?)[ \t]*$/m)?.[1];
/** A sprint page whose "Goal" section holds nothing. */
const noGoal = (page) => /^## Goal[ \t]*\n\s*(?=^## |(?![\s\S]))/m.test(own(page));

/** [{ text, folder, names }]: one line per kind of advice, with the pages it is about, or without "folder", what to write. */
function advise(data) {
  const running = (name) => [...data.items.values()].some((i) => i.sprint === name
    && !data.backlog.has(i.status) && !data.done.has(i.status));
  const rule = (text, folder, test) => ({ text, folder,
    names: data.pages.filter((p) => p.kind === folder && test(p)).map((p) => p.name).sort(B.compare) });
  const expected = { [B.EPICS]: 'Color', [B.STATUS]: 'Type', [B.USERS]: 'Initials|Git|Emoji' };
  return [
    ...Object.entries(expected).map(([folder, keys]) => rule('Settings are written with ":=", not ":"', folder,
      (p) => keys.split('|').some((key) => oldSettings(p, key)))),
    rule('Users without a name, replace the code in the "#" title', B.USERS, (p) => heading(p) === p.name),
    rule('Users without a git e-mail, add "Git :="', B.USERS, (p) => !setting(p, 'Git')),
    rule('Epics without a label, replace the code in the "#" title', B.EPICS,
      (p) => heading(p) === p.name && B.isCode(p.name)),
    { text: 'Names that could start with an epic, create its empty page to group them',
      names: B.possibleEpics(data).map(({ epic }) => `\`${B.EPICS}/${epic}.md\``) },
    rule('Sprints in progress without a goal', B.SPRINTS, (p) => running(p.name) && noGoal(p)),
  ].filter((r) => r.names.length);
}

module.exports = { advise };
