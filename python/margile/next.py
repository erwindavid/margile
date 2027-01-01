""" "margile next": what waits for someone. It only reads the board, and never plans an item of the backlog by itself."""
import os
from datetime import date

from . import board as B
from . import history
from . import pages as P
from .files import Failure, join, relative_path, say
from .text import decode, group, js, key, nfc, trim
from .users import account, known, lookup, users_of

LINES_MAX = 10


def read_all(board):
    """The items with the codes of their users, and the user who runs margile, if they have a page."""
    data = B.load(board)
    users = users_of(data)
    items = list(data.items.values())
    for item in items:
        item.codes = [getattr(lookup(users, name), "name", name) for name in item.users]
        item.since = B.status_changed(item.text) if B.last_status(item.text) == item.status else None
    name, email = history.identity(board)
    me = (next((u for u in users if email and any(e.lower() == email.lower() for e in u.git)), None)
          or lookup(users, name or account()))
    return data, users, items, me


def _people(item):
    return " ".join(f"@{c}" for c in item.codes) or "nobody"


def age(since):
    """ "2026-12-24 10:00" -> "for 3 days" """
    if not since:
        return ""
    try:
        days = (date.today() - date.fromisoformat(since[:10])).days
    except ValueError:
        return "for NaN days"  # as in JavaScript, for a date that does not exist
    return "since today" if days < 1 else "since yesterday" if days == 1 else f"for {days} days"


def in_review(data, items):
    """The items in review, the oldest first. Some give them to who reviews, others leave them to who did the work: all count."""
    status = B.reviewing(data)
    return sorted((i for i in items if i.status == status), key=lambda i: (not i.since, key(i.since or ""), B.by_file(i.rel)))


def _to_start(data, items, user):
    """The items to start, in order: the oldest sprint first, to finish it before the next one; then what is already theirs."""
    def mine(i):
        return not user or user.name in i.codes
    return sorted((i for i in items if i.status == B.planning(data) and (mine(i) or not i.codes)),
                  key=lambda i: (not i.sprint, key(i.sprint), not mine(i), B.by_file(i.rel)))


def _goals(item, data):
    """What the user wrote under "## Goal" in the page of the sprint and of the epic of an item, on one line each."""
    found = []
    for kind, folder, name in (("sprint", B.SPRINTS, item.sprint), ("epic", B.EPICS, item.epic)):
        page = next((p for p in data.pages if name and p.kind == folder and p.name == name), None)
        text = page and js(r"\s+").sub(" ", trim(group(
            js(r"^## Goal[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))", "m").search(B.own(page.text))) or ""))
        if text:
            found.append(f"Goal of {P.title_of(data, folder, name)} ({kind}): {text}")
    return found


def _cited(item, items, epics):
    """The other items an item links to, with their status."""
    names = set()
    for m in P.LINK.finditer(B.without_header(item.text)):
        file = js(r"[?#]").split(js(r"^<|>$").sub("", m[1]))[0]
        try:
            if B.MD.search(file):
                names.add(B.parse_name(nfc(decode(file)), epics)["name"])
        except ValueError:
            pass
    return [i for i in items if i.name != item.name and i.name in names]


def show_next(board, ref=None, log=say):
    """
    Prints what waits: the items to review, those in progress and the next one to start. A user named, as in
    "margile next @AI", only sees their own, and also gets the text of the item to work on now, and what to do with it.
    """
    data, users, items, me = read_all(board)
    user = known(users, ref) if ref else me
    planned = B.planning(data)
    if not planned:
        raise Failure('no status has the type "open": there is nowhere to take an item from')
    review = B.reviewing(data)

    def file(item):
        return relative_path(join(board, item.path), os.getcwd())

    def section(title, found, facts):
        # an empty part is shown too: nothing was forgotten
        log(f"{title}: {len(found) or 'none'}")
        for i in found[:LINES_MAX]:
            log(f"  {' · '.join(f for f in (i.name, *facts(i), age(i.since)) if f)}")
        if len(found) > LINES_MAX:
            log(f"  + {len(found) - LINES_MAX} more")
        log("")

    # whoever runs the command follows the work of all; a user named by an assistant only sees where theirs is
    def shown(i):
        return not ref or user.name in i.codes

    def who(i):
        return "" if ref else _people(i)
    started = sorted((i for i in items if i.status in data.open and i.status not in (planned, review) and shown(i)),
                     key=lambda i: (data.statuses.index(i.status), B.by_file(i.rel)))
    if review:
        section(B.label(review) if ref else "To review", [i for i in in_review(data, items) if shown(i)], lambda i: [who(i)])
    section("In progress", started, lambda i: [B.label(i.status), who(i)])

    waiting = _to_start(data, items, user)
    others = [i for i in items if i.status == planned and i not in waiting]
    item = waiting[0] if waiting else None
    after = next((s for s in data.statuses if s in data.open and s != planned), None)
    log(f"{B.label(planned)}: {len(waiting) or 'none'}{f' for @{user.name}' if user and not item else ''}")
    if item:
        log(f"  Next: {' · '.join(f for f in (item.name, item.sprint, _people(item)) if f)}")
        log(f"  File: {file(item)}")
        if after:
            log(f'  To start it: margile move "{item.name}" "{B.label(after)}"')
        if ref and not item.codes:
            log(f'  It belongs to nobody: margile assign "{item.name}" @{user.name}')
    if others:
        codes = sorted(dict.fromkeys(c for i in others for c in i.codes), key=key)
        log(f"  {len(others)} for others: {' '.join(f'@{c}' for c in codes)}")
    ideas = sum(i.status in data.backlog for i in items)
    if not item and ideas:
        log(f"  {ideas} in the backlog: plan one in a sprint first")

    # what is started is finished first
    now = ref and (started[0] if started else item)
    if now:
        end = review or next(iter(data.done), None)
        log(f"\n--- {now.name} · {B.label(now.status)} · {file(now)}\n")
        aims = _goals(now, data)
        if aims:
            log("\n".join(aims) + "\n")
        log(trim(B.without_header(now.text)) or "(no text yet)")
        log("\n---")
        links = _cited(now, items, data.epics)
        if links:
            log(f"Items it links to: {', '.join(f'{i.name} ({B.label(i.status)})' for i in links)}")
        if end:
            log(f'When it is finished: write its result in the file, then margile move "{now.name}" "{B.label(end)}"')
    # an item with one of these problems may be missing here
    for error in data.errors:
        log(f"ERROR  {error}")
    return 1 if data.errors else 0


class Reminder:
    """For "margile watch": says which items have come to be reviewed since the last call."""

    def __init__(self, board, log=say):
        self.board, self.log, self.told = board, log, set()

    def __call__(self):
        data, _, items, _ = read_all(self.board)
        found = in_review(data, items)
        added = [i for i in found if i.name not in self.told]
        self.told = {i.name for i in found}
        for i in added[:LINES_MAX]:
            self.log(f"👀 To review: {' · '.join(f for f in (i.name, _people(i), age(i.since)) if f)}")
        if len(added) > LINES_MAX:
            self.log(f"   + {len(added) - LINES_MAX} more: margile next")
