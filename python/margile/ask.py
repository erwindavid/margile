"""What "margile watch" asks and understands in its terminal. Nobody has to answer: the board goes on being updated."""
import os
import queue
import re
import select
import sys
import threading
import time
from datetime import date

from . import board as B
from .files import Failure, exists, join, read, relative_path, say, write
from .next import age, in_review, read_all
from .text import group, js, key as order, trim, trim_end

MANY = 5  # items to do: from there, choosing what comes first gets hard
PILE = 3  # items to review: from there, they hold up the rest
RESULT_MAX = 8  # lines
IDEAS_MAX = 5


def week():
    """ "2026-W53": the week of today, from Monday, in the year that holds its Thursday."""
    year, number, _ = date.today().isocalendar()
    return f"{year}-W{number:02}"


def _today():
    return date.today().isoformat()


def _section(text, title):
    """What is under a "##" heading of a text, None without this heading."""
    m = js(rf"^## {title}[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))", "m").search(text.replace(B.KEPT, "", 1))
    return trim(m[1]) if m else None


def _add_to(text, title, lines, before=""):
    """Adds lines at the end of a section, which is created if needed: before "before" if it is there, else last."""
    found = B.LIST.search(text)
    end_ = found.start() if found else len(text)

    def at(heading, start=0):
        m = heading and js(rf"^## {heading}[ \t]*$", "m").search(text[start:end_])
        return start + m.start() if m else -1
    start = at(title)
    next_ = at(before) if start < 0 else at(".*", start + 3)
    end = end_ if next_ < 0 else next_
    head, rest = trim_end(text[:end]), text[end:].lstrip("\n")
    if head.endswith(B.KEPT):  # the mark of margile stays last
        head = trim_end(head[:-len(B.KEPT)])
        rest = B.KEPT + "\n" + (rest and f"\n{rest}")
    return f"{head}\n\n{f'## {title}{chr(10) * 2}' if start < 0 else ''}{lines}\n" + (rest and f"\n{rest}")


def _create(board, folder, name):
    """An empty page, which the next update fills in."""
    file = join(board, folder, f"{name}.md")
    os.makedirs(os.path.dirname(file), exist_ok=True)
    if not exists(file):
        write(file, "")
    return f"{folder}/{name}.md created"


def _started(data):
    """Where the work goes back to: the first open status after the one where it is planned."""
    return next((s for s in data.statuses if s in data.open and s != B.planning(data)), None)


def _numbered(labels):
    return "".join(f"  {i}: {label}\n" for i, label in enumerate(labels, 1))


def _needs(board, asker):
    """What the board seems to need now: [(key, text, why, [(label, action)])]. An action returns what to say."""
    data, _, items, _ = read_all(board)
    found = []
    pile = in_review(data, items)
    if len(pile) >= PILE:
        since = f", the first one {age(pile[0].since)}" if pile[0].since else ""
        found.append((f"review {_today()}",  # asked again the next day
                      f"{len(pile)} items wait for your review{since}: go through them now?",
                      "The ones you accept move to Done, and the progress follows.",
                      [("yes, one by one", asker.start_review), ("later", lambda: "To start when you want: review")]))
    for epic, (first, *others) in B.possible_epics(data):
        more = f" (+ {len(others)} more)" if others else ""
        found.append((f"epic {epic.lower()}", f'{first.name}{more}: is "{epic}" an epic?',
                      "Its items will be together on one page, with their progress.",
                      [(f"yes, create {B.EPICS}/{epic}.md", lambda epic=epic: _create(board, B.EPICS, epic)),
                       ("no, it is part of the title", lambda epic=epic: f'"{epic}" stays in the title')]))
    pages = {p.name: p for p in data.pages if p.kind == B.SPRINTS}
    sprints = sorted(dict.fromkeys([*data.folders, *pages]), key=order)
    of = {s: [i for i in items if i.sprint == s] for s in sprints}
    ended = [s for s in sprints if of[s] and all(i.status in data.done for i in of[s])]
    over = ended[-1] if ended else ""

    def blank(sprint, title):
        return sprint in pages and _section(B.without_list(pages[sprint].text), title) == ""
    aimless = next((s for s in sprints if any(i.status in data.open for i in of[s]) and blank(s, "Goal")), None)
    if aimless:
        found.append((f"goal {aimless}", f"{aimless} has no goal: write one?",
                      "It shows on the page of the sprint, and your AI assistant reads it.",
                      [("yes", lambda: asker.ask("Goal", aimless)), ("no", lambda: "OK, no goal")]))
    if over and blank(over, "Review"):
        size = len(of[over])
        found.append((f"over {over}", f"{over} is over ({size} item{'s' if size > 1 else ''}): write its review?",
                      "One line is enough, such as what worked and what did not.",
                      [("yes", lambda: asker.ask("Review", over)), ("no", lambda: "OK, no review")]))
    waiting = sum(i.status == B.planning(data) and not i.sprint for i in items)
    left = sum(i.status not in data.done for i in items)

    def start(name):
        return name, lambda: f"{_create(board, B.SPRINTS, name)}\n{asker.ask('Goal', name)}"
    # a sprint without items has just been created: it waits for them
    if len(ended) == len(sprints) and (waiting >= MANY or over and left):
        last = max([0, *(int(group(js(r"^Sprint (\d{1,6})$", "i").search(s)) or 0) for s in sprints)])
        found.append((f"sprint {over}",
                      f"No sprint in progress, and {left} item{'s' if left > 1 else ''} left: start the next one?" if over
                      else f"{waiting} items to do and no sprint in progress: start one?",
                      "A sprint sets a few items apart, to do first.",
                      [*(start(n) for n in (f"Sprint {last + 1}", week()) if n not in sprints), ("no", lambda: "OK, no sprint")]))
    planned = B.planning(data)
    ideas = sorted((i for i in items if i.status in data.backlog and not i.duplicate), key=lambda i: B.by_file(i.rel))
    # a board that only holds ideas has not started: nothing is missing
    if planned and 0 < len(ideas) < len(items) and not any(i.status == planned for i in items):
        current = [s for s in sprints if s not in ended][-1:]
        more = f" (+ {len(ideas) - IDEAS_MAX} more in the backlog)" if len(ideas) > IDEAS_MAX else ""

        def plan(item):
            return item.name, lambda: asker.command(["move", item.name, "/".join([planned, *current])])
        found.append(("plan", f"Nothing left in {B.label(planned)}: what comes next?{more}",
                      "Your AI assistant takes its next item from there.",
                      [*map(plan, ideas[:IDEAS_MAX]), ("nothing for now", lambda: "OK, nothing for now")]))
    return found


class Asker:
    """
    One question at a time, so that "1" has only one meaning. What was answered is not asked again, and each kind of
    question is explained once, until the end of the process. "run" does a command.
    """

    def __init__(self, board, log=say, run=None):
        self.board, self.log, self.run = board, log, run
        self.answered: list = []
        self.explained: list = []
        self.asked = ""
        self.review = None
        self.prompt = None
        self.moves: list = []

    def _list(self):
        return [q for q in _needs(self.board, self) if q[0] not in self.answered]

    def _queue(self):
        data, _, items, _ = read_all(self.board)
        return [i for i in in_review(data, items) if not i.duplicate and i.name not in self.review["later"]]

    def _move_to(self, item, status):
        self.command(["move", item.name, status])
        now = B.load(self.board).items.get(item.name)
        return now if now and now.status == status else None

    def _count(self, kind):
        self.review[kind] += 1
        self.moves[-1]["count"] = kind

    def command(self, args):
        """Does a command, and remembers what it moved, to undo it."""
        if args[0] != "move":
            self.run(args)
            return
        before = B.load(self.board).items
        self.run(args)
        now = B.load(self.board).items
        moved = [{"name": n, "rel": i.rel, "text": i.text, "to": now[n].rel, "written": now[n].text}
                 for n, i in before.items() if n in now and now[n].rel != i.rel]
        if moved:
            self.moves.append({"moved": moved})

    def undo(self):
        """ "undo": the last move typed here, or made by an answer."""
        if not self.moves:
            self.log("Nothing to undo: only the moves typed here can be")
            return
        last = self.moves.pop()
        items = B.load(self.board).items
        for move in last["moved"]:
            item, target = items.get(move["name"]), join(self.board, move["rel"])
            if not item or item.rel != move["to"] or exists(target):
                self.log(f"{move['name']}: changed since, left where it is")
                continue
            os.makedirs(os.path.dirname(target), exist_ok=True)
            os.replace(join(self.board, item.path), target)
            # with its dates, and without the remark, unless something else was written since
            if item.text == move["written"]:
                write(target, move["text"])
            place = B.locate(move["rel"])
            self.log(f"{move['name']}: back in {B.place(place['status'], place['sprint'])}")
        if self.review and last.get("count"):
            self.review[last["count"]] -= 1
        self.asked = ""

    def ask(self, kind, name):
        """The next line typed is a text to write somewhere. Returns what to say."""
        self.prompt = {"kind": kind, "name": name}
        return {"back": "What is missing? Type it in one line, or press Enter alone to go back",
                "Review": f"Review of {name}, in one line (Enter alone: not now):",
                "Goal": f"Goal of {name}, in one line: what will be different at the end? (Enter alone: not now)"}[kind]

    def start_review(self):
        self.review = {"accepted": 0, "back": 0, "later": []}
        self.asked = ""

    def stop(self):
        if self.review:
            data, _, items, _ = read_all(self.board)
            self.review["later"] = [i.name for i in in_review(data, items)]
        else:
            self.log("There is no review to stop")

    def look(self):
        """Asks what the board needs now, once."""
        if self.prompt:
            return
        if self.review:
            self._show()
            if self.review:
                return
        found = self._list()
        if any(key == self.asked for key, *_ in found):
            return
        self.asked = found[0][0] if found else ""
        if not found:
            return
        key, text, why, choices = found[0]
        kind = key.split(" ")[0]
        why = "" if kind in self.explained else f"   {why}\n"
        if why:
            self.explained.append(kind)
        numbers = ", ".join(str(i) for i in range(1, len(choices)))
        self.log(f"❓ {text}\n{why}{_numbered(label for label, _ in choices)}"
                 f"  Type {numbers} or {len(choices)}, or just go on working")

    def _show(self):
        """Shows the item to review now, once; ends the review after the last one."""
        accepted, back, later = self.review["accepted"], self.review["back"], len(self.review["later"])
        seen = accepted + back + later
        left = self._queue()
        if not left:
            self.log(f"Review finished: {accepted} accepted, {back} sent back, {later} for later" if seen else "Nothing to review")
            self.review, self.asked = None, ""
            self.answered.append(f"review {_today()}")
            return
        item = left[0]
        if self.asked == f"item {item.name}":
            return
        self.asked = f"item {item.name}"
        data = B.load(self.board)
        result = [line for line in (_section(B.without_header(item.text), "Result") or "(no result written)").split("\n") if trim(line)]
        facts = " · ".join(f for f in (item.name, age(item.since), f"{seen + 1} of {seen + len(left)}") if f)
        self.log(f"\n👀 {facts}\n" + "".join(f"   {trim_end(line)}\n" for line in result[:RESULT_MAX])
                 + ("   …\n" if len(result) > RESULT_MAX else "")
                 + f"   File: {relative_path(join(self.board, item.path), os.getcwd())}\n"
                 + _numbered([f"accept → {B.label(next(iter(data.done), '?'))}",
                              f"send back → {B.label(_started(data))}, with a remark", "later"])
                 + "  Type 1, 2 or 3, or stop")

    def answer(self, text):
        """A number typed by the user."""
        number = int(text)
        if self.review:
            self._judge(number)
            return
        question = next((q for q in self._list() if q[0] == self.asked), None)
        if not question:
            self.log("There is no question to answer")
            return
        key, _, _, choices = question
        if not 1 <= number <= len(choices):
            self.log(f"Type a number from 1 to {len(choices)}")
            return
        said = choices[number - 1][1]()
        if said:
            self.log(said)
        # an item was chosen: the question comes back when there is nothing left again
        if key != "plan" or number == len(choices):
            self.answered.append(key)
        self.asked = ""

    def _judge(self, number):
        item = next((i for i in self._queue() if f"item {i.name}" == self.asked), None)
        if not item:
            self.log("There is no question to answer")
        elif number == 1:
            done = next(iter(B.load(self.board).done), None)
            if not done:
                self.log('ERROR  no status has the type "done"')
            elif self._move_to(item, done):
                self._count("accepted")
        elif number == 2:
            self.log(self.ask("back", item.name))
        elif number == 3:
            self.review["later"].append(item.name)
        else:
            self.log("Type a number from 1 to 3")

    def write(self, text):
        """The text that was asked for."""
        kind, name = self.prompt["kind"], self.prompt["name"]
        self.prompt = None
        if not text:
            if kind == "back":
                self.asked = ""  # the item is shown again
            return
        data, _, _, me = read_all(self.board)
        if kind == "back":
            item = data.items.get(name)
            target = item and self._move_to(item, _started(data))
            if not target:
                return
            self._count("back")
        else:
            target = next((p for p in data.pages if p.kind == B.SPRINTS and p.name == name), None)
        if not target:
            self.log(f"ERROR  {B.SPRINTS}/{name}.md is gone")
            return
        file = join(self.board, target.path)
        after = (_add_to(read(file), "Q&A", f"### {me.name if me else 'Review'}, {_today()}: sent back\n\n{text}", "Result")
                 if kind == "back" else _add_to(read(file), kind, text))
        write(file, after)
        if kind == "back":
            next(i for i in self.moves[-1]["moved"] if i["name"] == name)["written"] = after
        empty = kind == "Goal" and not any(i.sprint == name for i in data.items.values())
        self.log(f"Written in {target.rel}" + (f". Put in the sprint what leads there: move <title> > {name}" if empty else ""))


HELP = """  add An idea                   create an item in the backlog
  move An idea > In Progress    move an item to a status or a sprint
  assign An idea @ME            give an item to someone, or to @nobody
  review                        go through the items that wait for you, one by one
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
        self.asker, self.since = Asker(board, run=run), 0.0
        self.typed: queue.Queue = queue.Queue()
        self.reading = False
        if self._here():
            say("\n  add An idea · move An idea > Done · assign An idea @ME\n  review · undo · next · check · help\n")

    def look(self):
        """To call when the board has changed."""
        if self._here():
            before = self.asker.asked
            self.asker.look()
            if self.asker.asked != before:
                self.since = time.monotonic()

    def wait(self, seconds):
        """Waits for the next look at the board, or less if something is typed. Returns whether something was."""
        if not self._here():
            time.sleep(seconds)
            return False
        text = self._read(seconds)
        if text is None:
            return False
        for line in map(trim, re.sub(r"\n\Z", "", text).split("\n")):
            try:
                self._obey(line)
            except (OSError, Failure, ValueError) as e:
                say(f"ERROR  {e}")
        return True

    def _obey(self, line):
        if self.asker.prompt:
            self.asker.write(line)
        elif not line:
            return
        elif line.lower() == "review":
            self.asker.start_review()
        elif line.lower() == "stop":
            self.asker.stop()
        elif line.lower() == "undo":
            self.asker.undo()
        elif re.fullmatch("[0-9]+", line):
            if time.monotonic() - self.since >= TOO_SOON:
                self.asker.answer(line)
        elif line.lower() in ("help", "?"):
            say(HELP)
        else:
            args = typed(line)
            if args:
                self.asker.command(args)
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
