'use strict';
// Writes margile/order.txt: the order in which Node.js sorts names, which the Python version has to follow.
//   node python/order.js
// S: characters one after the other; R: a range of them, in hexadecimal; G: the variants of one letter, such as "aA";
// M: the accents, after any letter; E: a character sorted as others, such as "ﬁ" as "fi"; J: the same, with an accent, as "æ".
const fs = require('node:fs');
const path = require('node:path');

const collator = (sensitivity) => new Intl.Collator('en', { numeric: true, sensitivity }).compare;
const [all, accent, base] = ['variant', 'accent', 'base'].map(collator);
const hex = (s) => s.codePointAt(0).toString(16);

const chars = [];
for (let c = 1; c < 0x20000; c += 1) {
  const s = String.fromCodePoint(c);
  // Chinese characters and Hangul syllables are sorted by a rule
  if ((c >= 0xD800 && c < 0xF900) || /\p{Cn}|\p{Co}/u.test(s) || (c >= 0xAC00 && c <= 0xD7A3)
    || (/\p{Script=Han}/u.test(s) && /\p{Lo}/u.test(s))) continue;
  const parts = s.normalize('NFD');
  // "é" is "e" and an accent, but "й" is a letter of its own
  if (parts === s || (parts.normalize('NFC') === s && base(s, parts.replace(/\p{M}+$/u, '')) !== 0 && !/^\p{M}/u.test(parts))) chars.push(s);
}
const ignored = chars.filter((s) => base(s, '') === 0);
const marks = ignored.filter((s) => accent(s, '') !== 0).sort(all);
const lines = [];
const same = [];
const joined = [];
// digits written in another way do not count as numbers
const plain = (s) => s.normalize('NFKD').replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
const letters = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const pairs = letters.flatMap((a) => letters.map((b) => a + b));
const groups = [];
let last;
for (const s of chars.filter((c) => base(c, '') !== 0).sort(all)) {
  if (last && base(last[0], s) === 0) last.push(s);
  else if (last && all(`${last[0]}\uffff`, s) > 0) {
    // "æ" has no parts for Unicode, but is sorted as "ae"
    const found = [plain(s), s.normalize('NFKD'), ...pairs].filter((t) => t !== s && base(t, s) === 0);
    const close = found.find((t) => all(t, s) === 0) || found.find((t) => accent(t, s) === 0);
    const capital = found.filter((t) => t === t.toUpperCase());
    if (close || !found.length) same.push([s, close || last[0]]);
    else joined.push([s, (s !== s.toLowerCase() && capital[0]) || found[0]]);
  } else groups.push(last = [s]);
}
let run = '';
const flush = () => {
  const list = [...run];
  if (list.length > 4) lines.push(`R ${hex(list[0])} ${hex(list.at(-1))}`);
  else if (list.length) lines.push(`S ${list.map(hex).join(' ')}`);
  run = '';
};
for (const group of groups) {
  // a variant with an accent of its own: "đ" is "d" and a bar
  const own = group.filter((s, i) => {
    if (!i || accent(group[0], s) === 0) return true;
    const mark = marks.find((m) => accent(group[0] + m, s) === 0);
    // "Đ" is "D" and a bar
    if (mark) same.push([s, (group.find((g) => all(g + mark, s) === 0) || group[0]) + mark]);
    return !mark;
  });
  if (own.length > 1) { flush(); lines.push(`G ${own.map(hex).join(' ')}`); continue; }
  if (run && own[0].codePointAt(0) !== [...run].at(-1).codePointAt(0) + 1) flush();
  run += own[0];
}
flush();
for (const m of marks) lines.push(`M ${hex(m)}`);
for (const m of ignored.filter((s) => !marks.includes(s))) lines.push(`I ${hex(m)}`);
for (const [s, text] of same) lines.push(`E ${hex(s)} ${[...text].map(hex).join(' ')}`);
for (const [s, text] of joined) lines.push(`J ${hex(s)} ${[...text].map(hex).join(' ')}`);
// one line per kind when they follow each other
const short = lines.reduce((out, l) => {
  if (/^[SMI]/.test(l) && out.at(-1)?.[0] === l[0]) out[out.length - 1] += l.slice(1);
  else out.push(l);
  return out;
}, []);
fs.writeFileSync(path.join(__dirname, 'margile', 'order.txt'), `${short.join('\n')}\n`);
console.log(`${chars.length} characters, ${short.length} lines, Unicode ${process.versions.unicode}`);
