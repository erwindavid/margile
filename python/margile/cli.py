"""The command line."""
import os
import re
import sys

from . import board as B
from . import pages as P
from .check import check
from .files import Failure, exists, join, relative_path, say, write
from .guide import guide
from .init import example, init
from .next import show_next
from .text import js, nfc, trim
from .update import update, watch
from .users import known, users_of

USAGE = """Usage:
  margile init [folder]     install an empty board and the VS Code settings (default: current folder)
  margile example [folder]  create a folder with an example board, to try Margile (default: margile-example)
  margile watch [folder]    update the board on every save or move, and do what you type, such as "add An idea"
  margile update [folder]   update the board once
  margile check [folder]    show what is wrong: titles used twice, misplaced files, broken links; nothing is changed
  margile next [@<user>]    show what waits for you, or for this user: items to review, in progress, to start;
                            with a user, also the text of the item to work on now; nothing is changed
  margile guide [folder]    show the rules of the board for an AI assistant
  margile add "<title>"     create an item in the backlog; "Epic - Title" puts it in an epic that has a page
  margile assign "<item>"... @<user>...
                            assign items to users, or to @nobody; an epic, a sprint or a status
                            stands for all its items, and a user is a code or a full name
  margile move "<item>"... "<destination>"
                            move items, named as above, to a status, a sprint or "status/sprint":
                            a status keeps the sprint, a sprint keeps the status, and only
                            "status/sprint" creates a sprint

With assign and move, naming an epic or a sprint skips its finished items (Done, Dropped).

The board is looked for in the folder (or the current one) and its parents."""


def _try_example(project):
    """ "margile example": the copy, then what to do with it."""
    status = example(project)
    if not status:
        say(f"""
The example is in {project}

  1. Open this folder in VS Code, then right-click board/boards.md and choose "Open Preview"
  2. In its terminal, run: margile watch (or: npx margile watch)
  3. Drag a file to another status folder: the board follows

When you are done, delete the folder.""")
    return status


def _groups(data, name):
    """The epics, sprints and statuses with this name, code or title, each with its items: [(kind, name, items, skipped)]."""
    def same(*names):
        return any(n.lower() == name.lower() for n in names)
    items = list(data.items.values())

    def named(folder, names):
        return [n for n in dict.fromkeys(names) if n and same(n, P.title_of(data, folder, n))]

    def pages(folder):
        return [p.name for p in data.pages if p.kind == folder]
    found = [*(("epic", n) for n in named(B.EPICS, [*pages(B.EPICS), *(i.epic for i in items)])),
             *(("sprint", n) for n in named(B.SPRINTS, [*pages(B.SPRINTS), *data.folders])),
             *(("status", s) for s in data.statuses if same(s, B.label(s), P.title_of(data, B.STATUS, s)))]
    out = []
    for kind, n in found:
        every = [i for i in items if getattr(i, kind) == n]
        # who did a finished item does not change when the rest of its epic or sprint is given to someone else
        taken = every if kind == "status" else [i for i in every if i.status not in data.done]
        out.append((kind, n, taken, [i for i in every if i not in taken]))
    return out


def _several(name, found):
    return Failure(f'"{name}" names several things: {", ".join(f"{kind} {n}" for kind, n, *_ in found)}')


def _choose(data, names):
    """
    The items meant by these names: a file name, a title, or a group. Raises when one is not clear.
    Also returns the finished items of the epics and sprints named, unless named in another way.
    """
    items = list(data.items.values())
    chosen: dict = {}
    skipped: dict = {}
    for name in map(nfc, names):
        # the file name as seen in the explorer ("HOM-Move out"), or the title alone ("Move out")
        asked = B.parse_name(name, data.epics)
        item = (next((i for i in items if i.name.lower() == name.lower()), None)
                or next((i for i in items if (i.name.lower(), i.epic.lower()) == (asked["name"].lower(), asked["epic"].lower())), None))
        found = [("item", "", [item], [])] if item else _groups(data, name)
        if not found:
            raise Failure(f'no item, epic, sprint or status is named "{name}"')
        if len(found) > 1:
            raise _several(name, found)
        kind, n, taken, left = found[0]
        if not taken:
            raise Failure(f'{kind} "{n}" has no item {"" if kind == "status" else "left "}to take')
        twin = next((i for i in taken if i.duplicate), None)
        if twin:
            raise Failure(f'several items are named "{twin.name}": rename one of them first')
        skipped.update(dict.fromkeys(left))
        chosen.update(dict.fromkeys(taken))
    return list(chosen), [i for i in skipped if i not in chosen]


def _report_skipped(skipped):
    """Says which finished items were left as they are."""
    for item in skipped:
        say(f"{item.name}: skipped, already in {B.label(item.status)}")


def _assign_items(board, names, refs):
    """Replaces the users of some items, in their headers. All or nothing."""
    data = B.load(board)
    asked = [nfc(re.sub(r"\A@", "", trim(r))) for r in refs]
    # a reserved word, never written in a file
    nobody = any(ref.lower() == "nobody" for ref in asked)
    if nobody and len(asked) > 1:
        raise Failure('"@nobody" removes the users of an item: write it alone')
    users = users_of(data)
    codes = [] if nobody else [known(users, ref).name for ref in asked]
    items, skipped = _choose(data, names)
    for item in items:
        say(f"{item.name}: {' '.join(f'@{c}' for c in codes) or 'nobody'}")
    _report_skipped(skipped)
    return update(board, assigned={i.name: codes for i in items})


def _destination(data, text):
    """ "Done", "Sprint 2" or "To Do/Sprint 2" -> a status, a sprint, or both. Only the last form creates a sprint."""
    parts = [p for p in map(trim, nfc(text).split("/")) if p and p != "."]
    if len(parts) > 1 and parts[0].lower() == "board":
        parts.pop(0)  # a path completed by the shell
    if not parts or len(parts) > 2:
        raise Failure(f'"{text}" is not a destination: write a status, a sprint or "status/sprint"')
    first, second = (parts + [""])[:2]

    def find(name, *kinds):
        return [g for g in _groups(data, name) if g[0] in kinds]
    open_ = B.planning(data)
    found = find(first, "status") if second else find(first, "status", "sprint")
    if not found and second:
        raise Failure(f'no status is named "{first}"')
    if not found:
        also = f', or write "{B.label(open_)}/{first}" to also move the items to {B.label(open_)}' if open_ else ""
        raise Failure(f'no status or sprint is named "{first}". To create a sprint, add the page "{B.SPRINTS}/{first}.md"{also}')
    if len(found) > 1:
        raise _several(first, found)
    kind, name, *_ = found[0]
    if not second:
        return {kind: name}
    if name in data.backlog:
        raise Failure(f'"{B.label(name)}" is a backlog: its items have no sprint')
    if second.startswith("."):
        raise Failure(f'"{second}" cannot be the name of a sprint')
    sprint = find(second, "sprint")
    return {"status": name, "sprint": sprint[0][1] if sprint else second}


def _relocate(board, data, items, target):
    """Moves the files of some items to a status, a sprint or both, as dragging them would. All or nothing."""
    moves = []
    for item in items:
        # an item planned in a sprint leaves the backlog
        status = target.get("status") or (B.planning(data) if item.status in data.backlog else item.status)
        if not status:
            raise Failure('no status has the type "open": name one, as in "status/sprint"')
        sprint = "" if status in data.backlog else target.get("sprint") or item.sprint
        rel = "/".join(p for p in (status, sprint, os.path.basename(item.rel)) if p)
        if rel != item.rel and exists(join(board, rel)):
            raise Failure(f"{rel} already exists")
        moves.append((item, rel, B.place(status, sprint)))
    for item, rel, place in moves:
        if rel == item.rel:
            say(f"{item.name}: already in {place}")
            continue
        os.makedirs(os.path.dirname(join(board, rel)), exist_ok=True)
        os.replace(join(board, item.path), join(board, rel))
        say(f"{item.name}: {B.place(item.status, item.sprint)} → {place}")


def _add_item(board, words, asks):
    """Creates an item in the backlog, with its header."""
    data = B.load(board)
    stem = trim(js(r"\s+").sub(" ", js(r"\.md\s*$", "i").sub("", nfc(" ".join(words)))))
    if not stem:
        raise Failure('write a title, as in: margile add "Login page"')
    wrong = re.search(r'[<>:"/\\|?*]|^\.' if os.name == "nt" else r"[/\\]|^\.", stem)
    if wrong:
        raise Failure(f'a title is also the name of a file: it cannot {"start with" if wrong[0] == "." else "contain"} "{wrong[0]}"')
    status = next(iter(data.backlog), None) or B.planning(data)
    if not status:
        raise Failure('no status has the type "backlog" or "open": there is nowhere to add an item')
    rel = f"{status}/{stem}.md"
    name = B.parse_name(rel, data.epics)["name"]
    twin = next((i for i in data.items.values() if i.name.lower() == name.lower()), None)
    if twin:
        raise Failure(f'another item is already named "{twin.name}" ({twin.rel})')
    file = join(board, rel)
    if exists(file):
        raise Failure(f"{rel} already exists")
    write(file, "")
    say(f"Added: {relative_path(file, os.getcwd())}")
    code = update(board, assigned={name: None})
    for epic, items in B.possible_epics(B.load(board)):
        # "margile watch" asks it by itself
        if not asks and any(i.name == name for i in items):
            say(f'Is "{epic}" an epic? To create it, add an empty file: {relative_path(join(board, B.EPICS, f"{epic}.md"), os.getcwd())}')
    return code


def _move_items(board, names, to):
    data = B.load(board)
    target = _destination(data, to)
    items, skipped = _choose(data, names)
    _relocate(board, data, items, target)
    _report_skipped(skipped)
    return update(board, tell=False)  # the moves are already told


def _find_board(folder):
    """The board of a folder or of its closest parent: a "board" subfolder, or the folder itself."""
    while True:
        # never treat an ordinary folder as a board: its Markdown files would be rewritten
        for found in (join(folder, "board"), folder):
            if any(exists(join(found, s)) for s in ("boards.md", "board.md", B.EPICS, B.SPRINTS)):
                return found
        if folder == os.path.dirname(folder):
            return None
        folder = os.path.dirname(folder)


_ON_FOLDER = {"init": init, "example": _try_example, "update": update, "check": check, "guide": guide}


def main(argv, here=None):
    """ "here" is the board, when it is already known."""
    command, *args = argv or [""]
    # the words starting with "@" are people, the others items
    users = [a for a in args if a.startswith("@")]
    titles = [a for a in args if not a.startswith("@")]
    if command in _ON_FOLDER or command == "watch":
        good = len(args) < 2
    elif command == "next":
        good = len(args) < 2 and all(re.match("@.", a) for a in args)
    elif command == "add":
        good = args and not args[0].startswith("--")
    elif command == "assign":
        good = titles and users
    else:
        good = command == "move" and len(args) > 1
    if not good:
        say(USAGE)
        return 0 if command == "--help" else 2
    on_folder = command in _ON_FOLDER or command == "watch"
    folder = args[0] if on_folder and args else "margile-example" if command == "example" else "."
    project = os.path.abspath(folder)
    if command in ("init", "example"):
        return _ON_FOLDER[command](project)
    # a mistyped path must not end up on a parent's board
    if not exists(project):
        say(f"ERROR  no such folder: {project}")
        return 1
    board = here or _find_board(project)
    if not board:
        say(f'ERROR  no board found in {project} or above: run "margile init" first')
        return 1
    if on_folder:
        if command == "watch":
            say(f"Watching {board}")
            return watch(board, lambda typed: main(typed, board))
        return _ON_FOLDER[command](board)
    try:
        if command == "next":
            return show_next(board, nfc(trim(args[0][1:])) if args else None)
        if command == "add":
            return _add_item(board, args, bool(here))
        return _assign_items(board, titles, users) if command == "assign" else _move_items(board, args[:-1], args[-1])
    except (Failure, OSError, ValueError) as e:
        say(f"ERROR  {e}")
        return 1


def run():
    """The "margile" command."""
    for stream in (sys.stdout, sys.stderr):
        # Windows has its own encoding, without emoji
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace", newline="\n")
    try:
        return main(sys.argv[1:])
    except KeyboardInterrupt:
        return 130
    except BrokenPipeError:  # as in "margile guide | head"
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
        return 1
