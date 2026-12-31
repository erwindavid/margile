""" "margile check": what is wrong in the board, without changing anything."""
import os
import posixpath

from . import board as B
from . import pages as P
from .files import exists, join, read, say
from .history import git
from .text import decode, js, nfc, trim
from .update import stray_statuses
from .users import taken_codes


def _written(text):
    """What the user wrote, each line at its place: the front matter, blocks of margile, code and comments are blank."""
    def blank(match):
        return "\n" * match[0].count("\n")
    for pattern, count in ((B.FRONT, 1), (B.NAV, 1), (B.LIST, 1), (P.CODE, 0), (js(r"<!--[\s\S]*?-->"), 0)):
        text = pattern.sub(blank, text, count=count)
    return text


def _broken_links(board, file, data, roots):
    """The links of a file that lead nowhere: [(line, target, repairable)]. Web addresses are not visited."""
    text = _written(read(join(board, file.path)))
    broken = []
    for m in P.LINK.finditer(text):
        target = js(r"^<|>$").sub("", m[1])
        plain = js(r"[?#]").split(target)[0]
        # "\" is an escape, and "//" a web address
        if not plain or js(r"^(?:[a-z][a-z0-9+.-]*:|//)|\\", "i").search(plain):
            continue
        try:
            decoded = nfc(decode(plain))
        except ValueError:
            decoded = plain  # a lone "%" is part of the name
        folders = roots if plain.startswith("/") else [join(board, posixpath.dirname(file.path))]
        if any(exists(join(f, p)) for f in folders for p in (decoded, plain)):
            continue
        broken.append((text.count("\n", 0, m.start()) + 1, target,
                       not plain.startswith("/") and B.MD.search(decoded) and B.parse_name(decoded, data.epics)["name"] in data.items))
    return broken


def check(board, log=say):
    """Prints every problem; returns 1 if there are errors."""
    data = B.load(board)
    items = list(data.items.values())
    errors = [*data.errors, *stray_statuses(data), *taken_codes(board, data)]
    # "/docs/x.md" starts from the folder open in VS Code, or from the repository on GitHub
    roots = [r for r in (os.path.dirname(board), trim(git(board, "rev-parse", "--show-toplevel") or "")) if r]
    # an empty file has just been created: margile leaves it alone too
    late = {i: True for i in items if trim(i.text) and (B.last_status(i.text), B.last_sprint(i.text)) != (i.status, i.sprint)}
    for file in [*items, *data.pages]:
        # an item without a header is new; one that has just moved may not be in its final folder yet
        if file in late and B.last_status(file.text):
            continue
        for line, target, repairable in _broken_links(board, file, data, roots):
            if repairable:
                late[file] = True
            else:
                errors.append(f"{file.rel}:{line}: broken link to {target}")
    if late:
        errors.append(f"{len(late)} file{'s are' if len(late) > 1 else ' is'} not up to date, such as {next(iter(late)).rel}: "
                      'run "margile update", then check again')
    for error in errors:
        log(f"ERROR  {error}")
    for warning in data.warnings:
        log(f"WARNING  {warning}")
    log(f"{len(items)} items checked, {len(errors)} errors, {len(data.warnings)} warnings")
    return 1 if errors else 0
