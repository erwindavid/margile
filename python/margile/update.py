"""Moves the files where they belong, and writes every page again."""
import os
import posixpath
import re
import time
from datetime import datetime

from . import board as B
from . import history, settings
from . import pages as P
from .advice import advise
from .terminal import Terminal
from .colors import paint
from .files import Failure, Record, exists, join, read, say, write, write_if_changed
from .guide import guide_file
from .lock import hold
from .next import Reminder
from .text import decode, group, js, key, nfc, trim
from .users import assign

MOVES_MAX = 10


def _changes(data):
    """The items that are not where their header says: [(item, status, sprint)]. A status that is gone was renamed: nothing moved."""
    before = [(item, B.last_status(item.text), B.last_sprint(item.text)) for item in data.items.values()]
    return [(i, status, sprint) for i, status, sprint in before
            if status in data.statuses and (status, sprint) != (i.status, i.sprint)]


def _tidy(board, data):
    """Puts items back into their sprint folder; never overwrites a file."""
    moved = []
    for item in data.items.values():
        # an empty file has just been created: leave it until it is written
        if item.duplicate or not trim(item.text):
            continue
        if not item.sprint and item.status not in data.backlog:
            item.sprint = B.last_sprint(item.text)
        wanted = "/".join(p for p in (item.status, item.sprint, posixpath.basename(item.rel)) if p)
        if wanted == item.rel:
            continue
        target = join(board, wanted)
        if exists(target):
            data.errors.append(f"{item.rel}: a file with the same name is already in {posixpath.dirname(wanted)}")
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        os.replace(join(board, item.path), target)
        item.rel = item.path = wanted
        moved.append(item)
    return moved


def _drop_folders(board, data):
    """
    Removes the empty folders of the sprints whose items have just moved. The one to plan in is kept until the
    sprint is over, and a status folder is never removed. A sprint without items keeps its folders: they may
    have just been created.
    """
    items = data.items.values()
    changed = {}
    for i in items:
        status, sprint = B.last_status(i.text), B.last_sprint(i.text)
        if status and (status, sprint) != (i.status, i.sprint):
            changed.update({sprint: True, i.sprint: True})
    for sprint in filter(None, changed):
        here = [i for i in items if i.sprint == sprint]
        if not here:
            continue
        over = all(i.status in data.done for i in here)
        for status in data.statuses:
            folder = join(board, status, sprint)
            if (status == B.planning(data) and not over) or not exists(folder):
                continue
            files = os.listdir(folder)
            # what macOS adds by itself does not count
            if any(f != ".DS_Store" and not f.startswith("._") for f in files):
                continue
            try:
                for f in files:
                    if exists(join(folder, f)):  # macOS removes a "._" file with the one it goes with
                        os.remove(join(folder, f))
                os.rmdir(folder)
            except OSError:
                pass  # in use, or a file has just arrived: it stays


def _drop_mentions(board, data):
    """Takes the "@..." words of earlier versions out of the file names, once their users are known."""
    renamed = []
    for item in data.items.values():
        if item.duplicate or not trim(item.text):
            continue
        wanted = posixpath.join(posixpath.dirname(item.rel), B.bare_name(item.rel))
        if wanted == item.rel:
            continue
        if exists(join(board, wanted)):
            data.errors.append(f"{item.rel}: cannot be renamed, {wanted} already exists")
            continue
        os.replace(join(board, item.path), join(board, wanted))
        item.rel = item.path = wanted
        renamed.append(item)
    return renamed


def _status_template(name, type_):
    return f"# {B.label(name)}\n\n## Settings\n\n- Type := {type_}"


def _is_stray(data, p):
    """A status page whose folder is gone, but that holds a type or notes written by the user."""
    return (p.kind == B.STATUS and p.name not in data.statuses
            and trim(B.without_list(B.without_header(p.text), "")) != _status_template(p.name, "open"))


def stray_statuses(data):
    return [f"{p.rel}: no status folder has this name any more: report its type, then delete it" for p in data.pages if _is_stray(data, p)]


def _status_pages(board, data):
    """A page per status folder, holding its type."""
    # earlier versions put the number of the folder in the title
    for p in data.pages:
        if p.kind == B.STATUS:
            p.text = p.text.replace(f"\n# {p.name}\n", f"\n# {B.label(p.name)}\n", 1)
    data.errors += stray_statuses(data)
    kept = []
    for p in data.pages:
        # a type or notes written by the user are not thrown away
        if p.kind != B.STATUS or p.name in data.statuses or _is_stray(data, p):
            kept.append(p)
        else:
            os.remove(join(board, p.path))
    data.pages = kept
    for name in data.statuses:
        if not any(p.kind == B.STATUS and p.name == name for p in data.pages):
            rel = P.page_path(B.STATUS, name)
            text = P.navigation(rel) + _status_template(name, B.guess_type(name)) + "\n"
            write_if_changed(join(board, rel), text)
            data.pages.append(Record(kind=B.STATUS, name=name, rel=rel, path=rel, text=text))


def rename_status(board, before, after):
    """A renamed status folder takes its page, and so its type, along."""
    gone = [s for s in before if s not in after]
    added = [s for s in after if s not in before]
    if len(gone) != 1 or len(added) != 1:
        return
    old, new = (join(board, P.page_path(B.STATUS, s[0])) for s in (gone, added))
    if not exists(old) or exists(new):
        return
    titles = (f"# {gone[0]}", f"# {B.label(gone[0])}")
    text = "\n".join(f"# {B.label(added[0])}" if line in titles else line for line in read(old).split("\n"))
    os.replace(old, new)
    write(new, text)


_CREATED = js(r"Created: (\d{4}-\d\d-\d\d) by (?:\[([^\]]*)\]\([^)]*_Users/([^)/]+)\.md\)|([^·\n]*[^·\s]))")


def _born(path):
    """When a file was created. Python does not tell it on every system: the oldest date it knows is used there."""
    info = os.stat(path)
    if getattr(info, "st_birthtime", 0):
        return info.st_birthtime
    return info.st_ctime if os.name == "nt" else min(info.st_ctime, info.st_mtime)


def _stamp(board, data):
    """
    Sets the creation date and author of each item. Written once, then read back from the navigation
    block, so they survive moves, renames and clones.
    """
    known = None
    for item in data.items.values():
        if not trim(item.text):
            continue
        # "by [JD](../_Users/Jane%20Doe.md)", or a plain name
        written = _CREATED.search(B.header_of(item.text))
        if written:
            date, initials, page, name = written.groups()
            # "[🦊 JD]": the emoji is not part of the code
            item.created = Record(date=date, by=re.sub(r"\A[\W_]+ ", "", initials or "") or name, link=page and nfc(decode(page)))
            continue
        known = known or history.creations(board, data)
        item.created = known.get(item.name) or Record(date=time.strftime("%Y-%m-%d", time.localtime(_born(join(board, item.path)))))


def _stamp_moves(board, data):
    """
    When each item last changed status, kept in its header: the date of the file changes at every update.
    Asked to git for the items moved before margile wrote it.
    """
    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    known = None
    for item in data.items.values():
        before = B.last_status(item.text)
        # a status that is gone was renamed: its items did not move
        if before and before != item.status and before in data.statuses:
            item.moved = now
            continue
        item.moved = B.status_changed(item.text)
        if item.moved or not trim(item.text) or item.status in data.backlog or item.status == B.planning(data):
            continue
        known = known or history.moves(board, data)
        move = known.get(item.name)
        if move and move.status == item.status:
            item.moved = move.date


def _create_pages(board, data):
    """A sprint folder without a page gets one, and the empty pages are filled in. Returns the names of the epics and sprints."""
    items = data.items.values()
    kinds = [(B.EPICS, "", [i.epic for i in items]),
             (B.SPRINTS, "\n## Goal\n\n## Review\n", [*data.folders, *(i.sprint for i in items)])]
    names = []
    for folder, body, used in kinds:
        wanted = dict.fromkeys(filter(None, used))

        def template(name, folder=folder, body=body):
            return P.navigation(P.page_path(folder, name)) + f"# {name}\n{body}"
        for p in data.pages:
            if p.kind != folder or trim(p.text):
                continue
            p.text = f"{template(p.name)}\n{B.KEPT}\n"
            write(join(board, p.path), p.text)
            # a new sprint gets a folder to drag its items into, once: deleted, it does not come back
            status = B.planning(data)
            if folder == B.SPRINTS and status and p.name not in data.folders:
                os.makedirs(join(board, status, p.name), exist_ok=True)
        # nothing uses it any more and nothing was written in it: it was only made by margile, which never makes an epic
        kept = []
        for p in data.pages:
            written = trim(B.without_list(B.without_header(p.text)))
            if p.kind != folder or folder == B.EPICS or p.name in wanted or written != trim(f"# {p.name}\n{body}"):
                kept.append(p)
            else:
                os.remove(join(board, p.path))
        data.pages = kept
        there = [p.name for p in kept if p.kind == folder]
        wanted.update(dict.fromkeys(there))
        for name in wanted:
            if name not in there:
                rel = P.page_path(folder, name)
                write_if_changed(join(board, rel), template(name))
                data.pages.append(Record(kind=folder, name=name, rel=rel, path=rel, text=template(name)))
        names.append(sorted(wanted, key=key))
    return names


def update(board, log=say, assigned=None, tell=True):
    """
    "assigned" gives new users to some items: a dict of item names to user codes, None to keep those they have. "tell" prints where each item
    was and where it is now.
    """
    # former names of the boards page: drop the ones margile generated
    for name in ("backlog.md", "board.md"):
        old = join(board, name)
        if exists(old) and re.match(r"(<!-- |\[//\]: # \()Generated by margile", read(old)):
            os.remove(old)
    data = B.load(board)
    for name, users in (assigned or {}).items():
        item = data.items[name]
        if users is not None:
            item.users = users
        # an empty file has no header yet: it gets one, to hold its users
        if not trim(item.text):
            item.text = f"{B.NAV_START}\n\n{B.NAV_END}\n"
    moved = set(_tidy(board, data))
    changed = _changes(data)
    moved.update(item for item, *_ in changed)
    _drop_folders(board, data)
    epics, sprints = _create_pages(board, data)
    _status_pages(board, data)
    paint(board, data)
    _stamp(board, data)
    _stamp_moves(board, data)
    assign(board, data)
    moved.update(_drop_mentions(board, data))
    items = list(data.items.values())
    for item in items:
        item.idea = item.status in data.backlog
    rewritten = 0
    for file in [*data.pages, *items]:
        if not trim(file.text):
            continue
        text = (P.expected(board, file, data) if not file.kind
                else P.status_page(board, file, data) if file.kind == B.STATUS else P.group_page(board, file, data))
        rewritten += write_if_changed(join(board, file.path), text)
    views = {
        "boards.md": P.board(items, sprints, data, settings.option(board, "showClosedSprints", True),
                             advise(data) if settings.option(board, "showRecommendations", True) else []),
        "epics.md": P.groups("epics.md", "Epics", B.EPICS, "epic", "sprint", epics, items, data,
                             P.roadmap(epics, sprints, items, data)),
        # the latest first, as on the board
        "sprints.md": P.groups("sprints.md", "Sprints", B.SPRINTS, "sprint", "epic", sprints[::-1], items, data),
        "status.md": P.status_view(items, data),
        "users.md": P.groups("users.md", "Users", B.USERS, "user", "sprint", [u.name for u in data.users], items, data),
        "history.md": history.view(board, data),
    }
    for page, text in views.items():
        write_if_changed(join(board, page), text)
    if data.guide:
        write_if_changed(join(board, B.GUIDE), guide_file(board))
    if tell:
        for item, status, sprint in changed[:MOVES_MAX]:
            log(f"{posixpath.basename(item.rel)}: {B.place(status, sprint)} → {B.place(item.status, item.sprint)}")
        if len(changed) > MOVES_MAX:
            log(f"+ {len(changed) - MOVES_MAX} more moved")
    for error in data.errors:
        log(f"ERROR  {error}")
    for warning in data.warnings:
        log(f"WARNING  {warning}")
    log(f"{len(items)} items, {len(moved)} moved, {rewritten} rewritten, {len(data.errors)} errors")
    return 1 if data.errors else 0


def _snapshot(board):
    """Changes whenever a file or folder of the board does, or a commit is made."""
    files = [rel if rel.endswith("/") else (rel, os.stat(join(board, rel)).st_mtime_ns)
             for rel in B.walk(board) if rel not in B.VIEWS]
    options = [os.stat(f).st_mtime_ns for f in settings.files(board) if exists(f)]
    return history.git(board, "rev-parse", "HEAD"), options, files


def watch(board, run):
    """Updates the board at every change, until it is stopped. "run" does a command typed in the terminal. Returns an exit code."""
    seen = None
    statuses = []
    told = ""
    remind = Reminder(board)
    terminal = Terminal(board, run)
    typed = False
    while True:
        # moved, deleted or on an ejected disk: updating would create an empty board in its place
        if not exists(board):
            say(f"ERROR  {board} is gone: stopped watching")
            return 1
        other = hold(board)
        if other:
            say(f'Another "margile watch" already updates this board (process {other}): this one stops')
            return 0
        try:
            now = _snapshot(board)
            if now != seen:
                current = B.load(board).statuses
                rename_status(board, statuses, current)
                statuses = current
                lines: list = []
                update(board, lines.append)
                # nothing is printed when it only repeats the previous one
                problems = "\n".join(line for line in lines if re.match("(ERROR|WARNING) ", line))
                if told != problems or " 0 moved, 0 rewritten," not in lines[-1]:
                    told = problems
                    say("\n".join(lines))
                remind()
                seen = now
                terminal.look()
            elif typed:
                terminal.look()
        except (OSError, Failure, ValueError) as e:
            problem = f"ERROR  the board cannot be updated, trying again every second: {e}"
            if problem != told:
                say(problem)
            told = problem
        typed = terminal.wait(1)
