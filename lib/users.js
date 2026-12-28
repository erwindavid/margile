'use strict';
// One page per person, _Users/<code>.md: the code is what headers and "margile assign" name, the "#" title is their name.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const B = require('./board');
const P = require('./pages');
const history = require('./history');

const field = (text, key) => B.readSetting(text, key) || '';
const titleOf = (page) => B.own(page.text).match(/^# (.+?)[ \t]*$/m)?.[1] || page.name;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
/** A code can only hold letters, digits, "_", "." and "-". */
const isCode = (word) => /^[\p{L}\p{N}_.-]*[\p{L}\p{N}_]$/u.test(word);

/** "Jane van Doe" -> "JVD"; a single word is its own code. */
function deduce(name) {
  if (isCode(name)) return name;
  return name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => w[0]).join('').toUpperCase() || 'USER';
}

const template = (code, title, email) => `# ${title}\n\n## Settings\n\n- Initials := ${code}\n- Git :=${email ? ` ${email}` : ''}\n- Emoji :=\n`;

const readUser = (page) => ({ name: page.name, title: titleOf(page), page, emoji: P.emojiOf(page),
  git: field(page.text, 'Git').split(/[,;\s]+/).filter(Boolean) });

/** A person by code, else by full name, else by first name. */
function lookup(users, ref) {
  const only = (list) => (list.length === 1 ? list[0] : undefined);
  return users.find((u) => same(u.name, ref)) || only(users.filter((u) => same(u.title, ref)))
    || only(users.filter((u) => same(u.title.split(' ')[0], ref)));
}

/** Same, for a person named in a command: throws when there is no such page. */
function known(users, ref) {
  const user = lookup(users, ref);
  if (user) return user;
  const list = users.map((u) => `${u.name} (${u.title})`).join(', ') || 'none yet';
  throw new Error(`unknown user "${ref}". Known: ${list}. To add one, create ${B.USERS}/<name>.md`);
}

const line = (key) => new RegExp(`^(?:[-*+][ \\t]+)?${key}[ \\t]*:=.*$`, 'mi');

/** Writes the initials, and the settings that are missing, so that all of them can be seen. */
function fillSettings(text, code) {
  let out = B.readSetting(text, 'Initials') !== undefined ? text.replace(line('Initials'), () => `- Initials := ${code}`) : text;
  const first = `- Initials := ${code}`;
  if (B.readSetting(out, 'Initials') === undefined) {
    const next = [line('Git'), line('Emoji')].find((l) => l.test(out));
    if (next) out = out.replace(next, (l) => `${first}\n${l}`);
    else if (/^## Settings[ \t]*$/m.test(out)) out = out.replace(/^## Settings[ \t]*$/m, (l) => `${l}\n\n${first}`);
    else if (/^# .*$/m.test(out)) out = out.replace(/^# .*$/m, (l) => `${l}\n\n## Settings\n\n${first}`);
    else out = `${out.trimEnd()}\n\n## Settings\n\n${first}\n`;
  }
  for (const [key, before] of [['Git', 'Initials'], ['Emoji', 'Git']]) {
    if (B.readSetting(out, key) === undefined) out = out.replace(line(before), (l) => `${l}\n- ${key} :=`);
  }
  return out;
}

/** The code of a page at the previous run, from the path in its header. */
const formerCode = (text) => {
  const header = text.match(B.NAV)?.[0] || '';
  return B.nfc((header.match(/^(?:\S+ )?_Users ?\/ ?(.+)\.md$/m) || header.match(/ · File: (.+?)\.md(?= · |$)/m))?.[1] || '');
};

/** The code a page asks for, from its "Initials" if they were changed, else from its name; "taken" if another page has it. */
function claim(board, page) {
  const initials = field(page.text, 'Initials');
  const former = formerCode(page.text);
  const code = deduce(initials && initials !== (former || page.name) ? initials : page.name);
  const rel = P.pagePath(B.USERS, code);
  const taken = !same(code, page.name) && fs.existsSync(path.join(board, rel))
    && `${page.rel}: its code "${code}" is already taken by ${rel}: rename one of the two`;
  return { former, code, rel, taken };
}

const takenCodes = (board, data) => data.pages.filter((p) => p.kind === B.USERS)
  .map((p) => claim(board, p).taken).filter(Boolean);

/**
 * The name of a page and its "Initials" are the same code: whichever was changed, the other follows.
 * Returns the codes that changed, by their former one, for the items to follow too.
 */
function settle(board, data) {
  const renamed = new Map();
  const pages = data.pages.filter((p) => p.kind === B.USERS);
  const names = new Set(pages.map((p) => p.name.toLowerCase()));
  for (const page of pages) {
    // an empty page, created by hand: "Jane Doe.md" gives both the name and the initials
    const empty = !page.text.trim();
    if (empty) page.text = `${P.navigation(page.rel)}${template(deduce(page.name), page.name, '')}\n${B.KEPT}\n`;
    const { former, code, rel, taken } = claim(board, page);
    // a page copied to add someone still holds the code of the first one, whose page is there
    const was = former && (same(former, page.name) || !names.has(former.toLowerCase())) ? former : page.name;
    if (taken) {
      data.errors.push(taken);
      continue;
    }
    if (was !== code) renamed.set(was.toLowerCase(), code);
    const text = fillSettings(page.text, code);
    if (!empty && code === page.name && text === page.text) continue;
    if (code !== page.name) fs.renameSync(path.join(board, page.path), path.join(board, rel));
    fs.writeFileSync(path.join(board, rel), text);
    Object.assign(page, { name: code, rel, path: rel, text });
  }
  return renamed;
}

/** Writes an e-mail on the "Git" line of a page that has none; "Session" lines are obsolete. */
function fillGit(board, user, email) {
  if (!email || user.git.length) return;
  const { page } = user;
  let text = page.text.replace(/^(?:- )?Session[ \t]*:=.*\n/m, '');
  const filled = `- Git := ${email}`;
  const git = /^(?:- )?Git[ \t]*:=.*$/m;
  if (git.test(text)) text = text.replace(git, filled);
  else text = text.replace(/^# .*$/m, (m) => `${m}\n\n## Settings\n\n${filled}`);
  if (text === page.text) return;
  page.text = text;
  user.git = [email];
  fs.writeFileSync(path.join(board, page.path), text);
}

/** Replaces the codes written in "Assignee:" and "Created: by" by their user page. */
function assign(board, data) {
  const renamed = settle(board, data);
  const users = data.pages.filter((p) => p.kind === B.USERS).map(readUser);
  const find = (ref) => lookup(users, renamed.get(ref.toLowerCase()) || ref);
  /** A new person, under a code nobody has yet. */
  const create = (title, email = '') => {
    let code = deduce(title);
    for (let n = 2; users.some((u) => same(u.name, code)); n += 1) code = `${deduce(title)}${n}`;
    const rel = P.pagePath(B.USERS, code);
    const text = P.navigation(rel) + template(code, title, email);
    fs.mkdirSync(path.join(board, B.USERS), { recursive: true });
    fs.writeFileSync(path.join(board, rel), text);
    const page = { kind: B.USERS, name: code, rel, path: rel, text };
    data.pages.push(page);
    const user = { name: code, title, page, emoji: '', git: email ? [email] : [] };
    users.push(user);
    return user;
  };
  const byEmail = (email) => email && users.find((u) => u.git.some((e) => same(e, email)));
  /** The page of a commit author: by e-mail, else by name. */
  const author = (name, email) => {
    const known = byEmail(email) || find(name);
    if (!known) return create(name, email);
    fillGit(board, known, email);
    return known;
  };

  const account = os.userInfo().username;
  const { name: gitName, email } = history.identity(board);
  const myName = gitName || account;
  // my page, if there is one: it gets my e-mail, so that my commits find it
  let me = byEmail(email)
    || users.find((u) => same(field(u.page.text, 'Session'), account)) || find(myName);
  if (me) fillGit(board, me, email);
  const current = () => (me ||= create(myName, email));

  const used = new Set();
  const use = (user) => {
    used.add(user);
    return user;
  };
  for (const item of data.items.values()) {
    item.assignees = [...new Set(item.users.map((ref) => use(find(ref) || create(ref))))];
    if (!item.text.trim()) continue;
    const { link, by, email: from } = item.created;
    // a link names the page; if that page was renamed, the text of the link still finds the person
    item.creator = use(link ? find(link) || find(by) || create(by)
      : by ? author(by, from) : current());
  }
  // nothing uses it and nothing was written in it: a former assignee, or my page after my only item was deleted
  data.pages = data.pages.filter((p) => {
    if (p.kind !== B.USERS || [...used].some((u) => u.page === p)) return true;
    const plain = (text) => text.replace(B.NAV, '').replace(B.LIST, '').replace(/^- /gm, '').trim();
    const made = [template(p.name, p.name), template(p.name, p.name, email), template(p.name, myName, email)];
    if (!made.some((text) => plain(p.text) === plain(text))) return true;
    fs.unlinkSync(path.join(board, p.path));
    return false;
  });
  data.users = users.filter((u) => data.pages.includes(u.page)).sort((a, b) => B.compare(a.name, b.name));
}

module.exports = { assign, deduce, readUser, lookup, known, takenCodes };
