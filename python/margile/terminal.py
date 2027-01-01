"""
The commands typed in the terminal of "margile watch", and its only question: whether a name starts with an epic.
Nobody has to answer: the board goes on being updated.
"""
import os
import posixpath
import queue
import re
import select
import sys
import threading
import time

from . import board as B, pages as P
from .files import Failure, exists, join, read, say, write
from .text import js, nfc, trim


def _rename(board, names):
    """Gives other names to files of items, and the links to them follow. "names": before -> after."""
    data = B.load(board)
    files = [*data.items.values(), *data.pages]
    for file in files:
        text = read(join(board, file.path))
        after = P.follow_names(text, file.rel, names)
        if after != text:
            write(join(board, file.path), after)
    for file in files:
        if file.rel in names:
            os.replace(join(board, file.path), join(board, names[file.rel]))


def _same_file(a, b):
    """A name whose case changes is still the same file on macOS and Windows."""
    return a.lower() == b.lower()


def _base(rel):
    return re.sub(r"\.md\Z", "", posixpath.basename(rel))


class Session:
    """Does commands with "run", and remembers the moves they made, to undo them. What was answered is not asked again."""

    def __init__(self, board, run, log=say):
        self.board, self.run, self.log = board, run, log
        self.moves: list = []
        self.answered: list = []
        self.asked = ""

    def _possible(self):
        return [(epic, items) for epic, items in B.possible_epics(B.load(self.board)) if epic.lower() not in self.answered]

    def look(self):
        """Asks about one name at a time, once, so that "1" has only one meaning."""
        found = self._possible()
        if any(epic.lower() == self.asked for epic, _ in found):
            return
        self.asked = found[0][0].lower() if found else ""
        if not found:
            return
        epic, (first, *others) = found[0]
        more = f" and {len(others)} more" if others else ""
        self.log(f'❓ {first.name}{more}: epic "{epic}"? 1 yes · 2 no · 3 other name')

    def answer(self, text):
        """ "1", "2", or "3 HAB": the epic gets this name, and so do its items."""
        found = next((epic for epic, _ in self._possible() if epic.lower() == self.asked), None)
        if not found:
            self.log("There is no question to answer")
            return
        number, wanted = js(r"^(\d+)\s*(.*)$").search(trim(text)).groups()
        wanted = nfc(trim(js(r"\s+").sub(" ", js(r"\.md$", "i").sub("", wanted))))
        if number not in ("1", "2", "3") or number != "3" and wanted:
            self.log("Type 1, 2, or 3 and a name, as in: 3 HAB")
            return
        if number == "3" and not wanted:
            self.log("Type the name after 3, as in: 3 HAB")
            return
        said = "OK, just a title" if number == "2" else self._name_epic(found, wanted or found)
        if said:
            self.log(said)
            self.answered.append(self.asked)
            self.asked = ""

    def _name_epic(self, found, wanted):
        """Creates the page of an epic, and names its items after it if this is another name. Returns what to say."""
        data = B.load(self.board)
        epic = next((e for e in data.epics if e.lower() == wanted.lower()), wanted) if wanted != found else found
        if epic != found and (re.search(r'^[._]|[\\/:*?"<>|@]', epic) or B.parse_name(f"{epic} - x", [epic])["epic"] != epic):
            self.log(f'"{epic}" cannot be the name of an epic')
            return None
        names = {}
        # those that are done too: they belong to the same epic
        for item in data.items.values() if epic != found else ():
            if item.epic or B.possible_epic(item.name).lower() != self.asked:
                continue
            users = [f"@{u}" for u in item.users if f"@{u}" in item.rel]
            title = " ".join([f"{epic} - {B.parse_name(item.rel, [found])['name']}", *users])
            names[item.rel] = posixpath.join(posixpath.dirname(item.rel), f"{title}.md")
        for rel, to in names.items():
            if exists(join(self.board, to)) and not _same_file(rel, to):
                self.log(f"{to} already exists")
                return None
        said = []
        page = f"{B.EPICS}/{epic}.md"
        if epic not in data.epics:
            os.makedirs(join(self.board, B.EPICS), exist_ok=True)
            write(join(self.board, page), "")  # the next update fills it in
            said.append(f"{page} created")
        if names:
            _rename(self.board, names)
            rel, to = next(iter(names.items()))
            said.append(f"{_base(rel)} → {_base(to)}" + (f" and {len(names) - 1} more" if len(names) > 1 else ""))
            self.moves.append([{"name": B.parse_name(now, [epic])["name"], "rel": rel, "to": now} for rel, now in names.items()])
        return " · ".join(said)

    def command(self, args):
        if args[0] != "move":
            self.run(args)
            return
        before = B.load(self.board).items
        self.run(args)
        now = B.load(self.board).items
        moved = [{"name": n, "rel": i.rel, "text": i.text, "to": now[n].rel, "written": now[n].text}
                 for n, i in before.items() if n in now and now[n].rel != i.rel]
        if moved:
            self.moves.append(moved)

    def undo(self):
        """Takes back the last move typed here."""
        if not self.moves:
            self.log("Nothing to undo: only the moves typed here can be")
            return
        last = self.moves.pop()
        items = B.load(self.board).items
        for move in last:
            item, target = items.get(move["name"]), join(self.board, move["rel"])
            if not item or item.rel != move["to"] or exists(target) and not _same_file(move["rel"], move["to"]):
                self.log(f"{move['name']}: changed since, left where it is")
                continue
            if _base(move["rel"]) != _base(move["to"]):
                _rename(self.board, {move["to"]: move["rel"]})
                self.log(f"{_base(move['to'])} → {_base(move['rel'])}")
                continue
            os.makedirs(os.path.dirname(target), exist_ok=True)
            os.replace(join(self.board, item.path), target)
            # with its dates, unless something else was written since
            if item.text == move["written"]:
                write(target, move["text"])
            place = B.locate(move["rel"])
            self.log(f"{move['name']}: back in {B.place(place['status'], place['sprint'])}")


HELP = """  add An idea                   create an item in the backlog
  move An idea > In Progress    move an item to a status or a sprint
  assign An idea @ME            give an item to someone, or to @nobody
  undo                          take back the last move typed here
  next                          show what waits for you
  check                         show what is wrong
  Ctrl+C                        stop

For several items, use quotes: move "An idea" "Another one" > Sprint 2"""


def _names(text):
    quoted = [trim(t) for t in re.findall(r'"([^"]+)"', text)]
    return quoted or [t for t in [trim(text)] if t]


def typed(line):
    """A line typed in the terminal -> the arguments of the command, None if it is not clear. Quotes are only for several items."""
    m = js(r"^(\S+)\s*(.*)$").search(js(r"^margile\s+", "i").sub("", trim(line)))
    command, rest = (m[1].lower(), m[2]) if m else ("", "")
    if command == "next" and js(r"^(@\S.*)?$").search(rest):
        return [command, rest] if rest else [command]
    if command == "check" and not rest:
        return [command]
    if command == "add" and rest:
        return [command, js(r'^"(.*)"$').sub(lambda m: m[1], rest)]
    if command == "assign":
        at = js(r"\s@").search(rest)
        if not at or not at.start():
            return None
        return [command, *_names(rest[:at.start()]), *js(r"\s+(?=@)").split(trim(rest[at.start():]))]
    if command == "move":
        items, arrow, to = rest.rpartition(">")
        if arrow:
            return [command, *_names(items), _names(to)[0]] if _names(items) and _names(to) else None
        words = [m[1] or m[0] for m in js(r'"([^"]+)"|\S+').finditer(rest)]
        # without ">", "move An idea Done" is not clear
        return [command, *words] if len(words) == 2 or len(words) > 2 and len(_names(rest)) == len(words) else None
    return None


TOO_SOON = 0.3  # seconds: a number typed before the question is not its answer


class Terminal:
    """Listens to the terminal while "margile watch" waits for the next change: "run" does what is typed."""

    def __init__(self, board, run):
        # not for a script, an AI assistant or the VS Code extension
        self.open = all(stream is not None and stream.isatty() for stream in (sys.stdin, sys.stdout))
        self.session, self.since = Session(board, run), 0.0
        self.typed: queue.Queue = queue.Queue()
        self.reading = False
        if self._here():
            say("\n  add An idea · move An idea > Done · assign An idea @ME\n  undo · next · check · help\n")

    def look(self):
        """To call when the board has changed."""
        if self._here():
            before = self.session.asked
            self.session.look()
            if self.session.asked != before:
                self.since = time.monotonic()

    def wait(self, seconds):
        """Waits for the next look at the board, or less if something is typed. Returns whether something was."""
        if not self._here():
            time.sleep(seconds)
            return False
        text = self._read(seconds)
        if text is None:
            return False
        for line in map(trim, text.split("\n")):
            try:
                self._obey(line)
            except (OSError, Failure, ValueError) as e:
                say(f"ERROR  {e}")
        return True

    def _obey(self, line):
        if not line:
            return
        if line.lower() == "undo":
            self.session.undo()
        elif re.match(r"[0-9]+(\s|\Z)", line):
            if time.monotonic() - self.since >= TOO_SOON:
                self.session.answer(line)
        elif line.lower() in ("help", "?"):
            say(HELP)
        else:
            args = typed(line)
            if args:
                self.session.command(args)
            else:
                say(f'"{line}" is not clear. What you can type:\n\n{HELP}')

    def _here(self):
        """Whether what is typed comes to this process: one in the background is stopped by the system if it reads."""
        if not self.open or os.name == "nt":
            return self.open
        try:
            return os.tcgetpgrp(0) == os.getpgrp()
        except OSError:
            return False

    def _read(self, seconds):
        """What the user typed, None if there is nothing in time."""
        if os.name == "nt":  # no "select" on a terminal there
            if not self.reading:
                self.reading = True
                threading.Thread(target=self._listen, daemon=True).start()
            try:
                data = self.typed.get(timeout=seconds)
            except queue.Empty:
                return None
        else:
            if not select.select([0], [], [], seconds)[0]:
                return None
            data = os.read(0, 4096)
        if not data:  # Ctrl+D: nothing more will be typed
            self.open = False
            return None
        return data.decode("utf-8", "replace")

    def _listen(self):
        while True:
            data = os.read(0, 4096)
            self.typed.put(data)
            if not data:
                return
