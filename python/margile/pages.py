"""The text of every page."""
import posixpath
import unicodedata

from . import board as B
from .files import exists, join, relative, relative_path
from .text import decode, encode, group, js, key, length, nfc, start as cut, trim, trim_end


def _encode_path(path):
    return "/".join(encode(s).replace("(", "%28").replace(")", "%29").replace("'", "%27") for s in path.split("/"))


def link(target, page):
    return _encode_path(relative(target, page))


def cell(text):
    return js(r"(?<!\\)\|").sub(lambda m: "\\|", text.replace("\n", " "))


def table(head, rows):
    return "\n".join(f"| {' | '.join(str(c) for c in row)} |" for row in [head, ["---"] * len(head), *rows]) + "\n"


def page_path(folder, name):
    return f"{folder}/{name}.md"


def page_link(folder, name, page, text=None):
    return f"[{cell(name if text is None else text)}]({link(page_path(folder, name), page)})"


_TITLE = js(r"^# (.+?)[ \t]*$", "m")


def heading(text):
    return group(_TITLE.search(B.own(text)))


def title_of(data, folder, name):
    """The "#" title of a page, for the summary tables; its name if it has none."""
    page = next((p for p in data.pages if p.kind == folder and p.name == name), None)
    return (page and heading(page.text)) or name


def emoji_of(page):
    """The emoji a person chose, in the settings of their page."""
    return js(r"\s+").split(B.read_setting(page.text, "Emoji") or "")[0]


def _face(user):
    return f"{user.emoji} " if user and user.emoji else ""


def anchor(title):
    """The anchor of a heading, as GitHub and VS Code make it."""
    return "".join(c for c in trim(title).lower() if c in " -" or unicodedata.category(c)[0] in "LMN"
                   or unicodedata.category(c) == "Pc").replace(" ", "-")


_FAMILIES = {B.EPICS: "epics.md", B.SPRINTS: "sprints.md", B.STATUS: "status.md", B.USERS: "users.md"}


def navigation(rel, item=None, summary=None):
    """The menu, then for a detail page: where its file is, and what is known about it."""
    # on a detail page, the entry of its family stays bold, and still leads to the summary
    family = _FAMILIES.get(posixpath.dirname(rel))
    menu = []
    for name, page in B.MENU:
        entry = name if page == rel else f"[{name}]({link(page, rel)})"
        menu.append(f"**{entry}**" if page in (rel, family) else entry)
    block = " | ".join(menu)
    if item:
        # where the file is, each part leading to its page, then what its place does not say
        file = posixpath.basename(rel)
        place = [f"[{cell(item.status)}]({link(page_path(B.STATUS, item.status), rel)})",
                 item.sprint and page_link(B.SPRINTS, item.sprint, rel),
                 page_link(B.EPICS, item.epic, rel) + cell(file[len(item.epic):]) if item.epic else cell(file)]
        details = [
            # the label stays without a name: this is where one is typed
            item.assignees is not None and trim(
                f"Assignee: {', '.join(_face(u) + page_link(B.USERS, u.name, rel) for u in item.assignees)}"),
            item.creator and f"Created: {item.created.date} by "
            + page_link(B.USERS, item.creator.name, rel, _face(item.creator) + item.creator.name),
            item.moved and f"Status changed: {item.moved}",
            # always the same link: the commits themselves would change the file after each commit
            not item.idea and f"[Commits]({link('history.md', rel)}#{encode(anchor(item.name))})"]
        block += f"\n\n{dot(item)}{' / '.join(p for p in place if p)}"
        if any(details):
            block += f"\n\n{' · '.join(d for d in details if d)}"
        block += f"\n\n# {item.name}"
    elif summary:
        # no link here: the menu already leads to the summary of the family
        mark = f"{summary['mark']} " if summary.get("mark") else ""
        block += f"\n\n{mark}{cell(rel).replace('/', ' / ')}\n\n{' · '.join(summary['facts']) or 'No item'}"
    return f"{B.NAV_START}\n\n{block}\n\n{B.NAV_END}\n\n"


# blocks and spans of code, whose links are only examples
CODE = js(r"(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)")
# "](target)" or "](target "title")"; a target may hold a pair of parentheses
LINK = js(r"""\]\((<[^>\n]+>|(?:[^()\s]|\([^()\s]*\))+)(\s+(?:"[^"\n]*"|'[^'\n]*'))?\)""")
_ELSEWHERE = js(r"^(?:[a-z][a-z0-9+.-]*:|/)|\\", "i")


def _repair_links(board, text, rel, data, former=None):
    """
    A broken link that worked from "former", the folder the file was in before it moved, is written again from
    where it is now. Any other broken link to an item finds it again by name, wherever it was moved.
    """
    here = join(board, posixpath.dirname(rel))

    def fix(match):
        whole, target, title = match[0], match[1], match[2] or ""
        parts = js(r"^([^?#]*)(.*)$").search(js(r"^<|>$").sub("", target))
        if not parts or not parts[1] or _ELSEWHERE.search(parts[1]):
            return whole
        rest = parts[2]
        try:
            decoded = nfc(decode(parts[1]))
        except ValueError:
            return whole
        if exists(join(here, decoded)):
            return whole
        before = former and join(board, former, decoded)
        if before and exists(before):
            path = _encode_path("/".join(relative_path(before, here).split("\\" if "\\" in before else "/")))
            return f"]({path}{rest}{title})"
        item = B.MD.search(decoded) and data.items.get(B.parse_name(decoded, data.epics)["name"])
        return f"]({link(item.rel, rel)}{rest}{title})" if item else whole

    return "".join(part if i % 2 else LINK.sub(fix, part) for i, part in enumerate(CODE.split(text)))


def follow_names(text, rel, names):
    """A text whose links follow the items that get another name: "names" has their files, before -> after."""
    def fix(match):
        parts = js(r"^([^?#]*)(.*)$").search(js(r"^<|>$").sub("", match[1]))
        try:
            to = parts and names.get(posixpath.normpath(posixpath.join(posixpath.dirname(rel), nfc(decode(parts[1])))))
        except ValueError:
            to = None
        return f"]({link(to, rel)}{parts[2]}{match[2] or ''})" if to else match[0]

    return "".join(part if i % 2 else LINK.sub(fix, part) for i, part in enumerate(CODE.split(text)))


_FIRST_LINES = js(r"^\n+")


def _split(text):
    """The front matter, then the user's text without its header."""
    front = group(B.FRONT.search(text), 0) or ""
    return front and front + "\n", B.without_header(text[len(front):])


def expected(board, file, data):
    """The user's text, with an up to date navigation block (after front matter, if there is one)."""
    front, body = _split(file.text)
    body = _FIRST_LINES.sub("", body)
    # the same title written by the user would show twice
    first, line_end, others = body.partition("\n")
    if trim(first) == f"# {file.name}":
        body = _FIRST_LINES.sub("", others)
    former = "/".join(p for p in (B.last_status(file.text), B.last_sprint(file.text)) if p) or "."
    return front + navigation(file.rel, file) + _repair_links(board, body, file.rel, data, former)


# --- Views -------------------------------------------------------------------

def start(page, title):
    return B.GENERATED + navigation(page) + f"# {title}\n\n"


def _short(text):
    return text if length(text) <= 45 else trim_end(cut(text, 44)) + "…"


def dot(item):
    return f"{item.color} " if item.color else ""


def card(item, page="boards.md"):
    return f"{dot(item)}[{cell(_short(item.name))}]({link(item.rel, page)})"


def _in_status(items, status, data):
    """The items of a status, by file name, so by epic, then by title: once the work has started, the last one to arrive comes first."""
    here = sorted((i for i in items if i.status == status), key=lambda i: B.by_file(i.rel))
    if status not in data.backlog and status != B.planning(data):
        here.sort(key=lambda i: key(i.moved or (i.created and i.created.date) or ""), reverse=True)
    return here


def _kanban(items, columns, data, page, most=None, sprint=""):
    """
    One column per status. "page" is the page the table is written in; "most" hides the cards beyond it,
    behind a link to the page of the sprint, or of the status without a sprint. The sprint is not
    repeated on the cards of its own table.
    """
    cols = []
    for status in columns:
        here = _in_status(items, status, data)
        cards = []
        for i in here[:most]:
            where = " · ".join(w for w in (
                i.epic and page_link(B.EPICS, i.epic, page),
                " ".join(_face(u) + page_link(B.USERS, u.name, page, "@" + u.name) for u in i.assignees)) if w)
            cards.append(card(i, page) + (f" • {where}" if where else ""))
        if len(here) > len(cards):
            full = page_path(B.SPRINTS, sprint) if sprint else page_path(B.STATUS, status)
            cards.append(f"[+ {len(here) - len(cards)} more]({link(full, page)})")
        cols.append((f"[{cell(B.label(status))}]({link(page_path(B.STATUS, status), page)}) ({len(here)})", cards))
    if not cols:
        return ""
    height = max(len(cards) for _, cards in cols)
    return table([title for title, _ in cols],
                 [[cards[n] if n < len(cards) else "" for _, cards in cols] for n in range(height)])


CARDS_MAX = 10
NAMES_MAX = 8


def board(items, sprints, data, show_closed, advice):
    """
    The sprints in progress (an item neither in the backlog nor closed), then the finished ones, both latest
    first: as tables, or as a line of links when "show_closed" is off.
    """
    problems = [*data.errors, *data.warnings]
    s = start("boards.md", "Boards")
    if problems:
        s += "## ⚠️ To fix\n\n" + "".join(f"- {e}\n" for e in problems) + "\n"

    def size(n):
        return f"{n} item{'s' if n > 1 else ''}"
    # a heading per backlog, like the sprints below it
    s += "\n".join(f"## {page_link(B.STATUS, st, 'boards.md', title_of(data, B.STATUS, st))} · "
                   f"{size(sum(i.status == st for i in items))}\n" for st in data.backlog)

    columns = [st for st in data.statuses if st not in data.backlog]
    # "" gathers the items outside the backlog that have no sprint, so that none gets lost
    groups_ = [(name, [i for i in items if i.sprint == name]) for name in [*reversed(sprints), ""]]
    current = [g for g in groups_ if any(i.status not in data.backlog and i.status not in data.done for i in g[1])]
    closed = [g for g in groups_ if g[0] and g not in current and any(i.status in data.done for i in g[1])]

    def section(name, here, note=""):
        return (f"\n## {_titled(data, B.SPRINTS, name, 'boards.md') if name else 'No sprint'} · {size(len(here))}"
                + (f" · {_tally(here, data)[1]}" if data.done and here else "") + f"{note}\n\n"
                + _kanban(here, columns, data, "boards.md", CARDS_MAX, name))
    for group_ in current:
        s += section(*group_)
    if not current:
        s += "\n*No sprint in progress.*\n"
    if show_closed:
        for group_ in closed:
            s += section(*group_, " · closed")
    elif closed:
        s += "\nClosed sprints: " + " · ".join(
            f"{page_link(B.SPRINTS, name, 'boards.md', title_of(data, B.SPRINTS, name))} "
            f"({sum(i.status in data.done for i in here)} done)" for name, here in closed) + "\n"
    if advice:
        s += "\n## 💡 Recommendations\n\n"
        for text, folder, names in advice:
            more = len(names) - NAMES_MAX
            s += (f"- {text}: {', '.join(page_link(folder, n, 'boards.md') if folder else n for n in names[:NAMES_MAX])}"
                  f"{f' and {more} more' if more > 0 else ''}\n")
    return s


def _blocks(size, done, review, total):
    """ "███▒▒░░░░░": what is done, what waits for a review, what is left."""
    full = size * done // total
    return ("█" * full + "▒" * (size * (done + review) // total - full)).ljust(size, "░")


def _tally(here, data):
    """The number of items per status, then the progress as text, and as a bar if there is something to measure."""
    counts = [sum(i.status == s for i in here) for s in data.statuses]
    # without a "done" status there is nothing to measure
    if not data.done or not here:
        return counts, "—", ""
    done = sum(i.status in data.done for i in here)
    # finished, but not accepted yet: it is not done, and it is not nothing
    review = sum(i.status == B.reviewing(data) for i in here)
    waiting = f" · {100 * review // len(here)} % to review" if review else ""
    return counts, f"{100 * done // len(here)} %{waiting}", f"{_blocks(10, done, review, len(here))} "


def _by_status(data):
    return lambda i: (data.statuses.index(i.status), B.by_file(i.rel))


def _status_link(status, page):
    """The label of a status, leading to the items in it."""
    return page_link(B.STATUS, status, page, B.label(status))


def _titled(data, folder, name, page):
    """An epic or a sprint in a table, under its title; cards keep the code."""
    return page_link(folder, name, page, title_of(data, folder, name)) if name else ""


def status_page(board_, file, data):
    """A status page: its number of items in the navigation, its items below the type and the notes."""
    here = _in_status(data.items.values(), file.name, data)
    found = table(["Item", "Epic", "Sprint"], [[card(i, file.rel), _titled(data, B.EPICS, i.epic, file.rel),
                                                _titled(data, B.SPRINTS, i.sprint, file.rel)] for i in here]) if here else "*No item.*\n"
    epics = len({i.epic for i in here if i.epic})
    return _with_list(board_, file, data, {"facts": [f"Items: {len(here)}", f"Epics: {epics}"] if here else []},
                      found, B.label(file.name))


def _with_list(board_, file, data, summary, found, title):
    """The user's text between an up to date navigation and list of items."""
    front, body = _split(file.text)
    body = trim_end(_FIRST_LINES.sub("", B.without_list(body)))
    if not js(r"^# \S", "m").search(body):
        body = f"# {title}" + (f"\n\n{body}" if body else "")
    return (front + navigation(file.rel, None, summary) + _repair_links(board_, body, file.rel, data)
            + f"\n\n{B.LIST_START}\n\n## Items\n\n{found}\n{B.LIST_END}\n")


def _belongs(field, name):
    if field == "user":
        return lambda i: any(u.name == name for u in i.assignees)
    return lambda i: getattr(i, field) == name


_GROUPS = {B.EPICS: ("epic", "sprint", B.SPRINTS), B.SPRINTS: ("sprint", "epic", B.EPICS), B.USERS: ("user", "sprint", B.SPRINTS)}


def group_page(board_, file, data):
    """One epic, sprint or user page: its figures in the navigation, its items below the user's text."""
    field, other, folder = _GROUPS[file.kind]
    here = sorted(filter(_belongs(field, file.name), data.items.values()), key=_by_status(data))
    counts, percent, _ = _tally(here, data)
    mark = data.colors.get(file.name) if file.kind == B.EPICS else emoji_of(file) if file.kind == B.USERS else ""
    used = [f"{B.label(s)}: {n}" for s, n in zip(data.statuses, counts) if n]
    summary = {"mark": mark, "facts": [f"Progress: {percent}", *used] if here else []}
    if file.kind == B.SPRINTS:
        # the board of the sprint, with all its items
        columns = [st for st in data.statuses if st not in data.backlog or any(i.status == st for i in here)]
        found = _kanban(here, columns, data, file.rel)
    elif here:
        found = table(["Status", "Item", "Sprint" if other == "sprint" else "Epic"],
                      [[_status_link(i.status, file.rel), card(i, file.rel),
                        _titled(data, folder, getattr(i, other), file.rel)] for i in here])
    else:
        found = "*No item.*\n"
    return _with_list(board_, file, data, summary, found, file.name)


def groups(page, title, folder, field, other, names, items, data, extra=""):
    """
    Epics, Sprints or Users page: a summary table, each name leading to its own page. Only the items
    of no group are listed here, as they have no page.
    """
    def mark(name):
        if field == "user":
            return _face(next((u for u in data.users if u.name == name), None))
        return f"{data.colors[name]} " if field == "epic" and data.colors.get(name) else ""
    found = [(mark(name) + page_link(folder, name, page, title_of(data, folder, name)),
              list(filter(_belongs(field, name), items))) for name in names]
    rest = [i for i in items if not (i.assignees if field == "user" else getattr(i, field))]
    none = {"epic": "No epic", "sprint": "No sprint", "user": "Unassigned"}[field]
    if rest:
        found.append((none, rest))
    # a total is only worth showing when there are at least two figures to add up
    total = len(data.statuses) > 1

    def row(label, here):
        counts, percent, bar = _tally(here, data)
        return [label, *counts, *([len(here)] if total else []), bar + percent]
    rows = [row(*g) for g in found]
    # each item counts once, even when its several assignees show it in several rows
    if len(found) > 1:
        rows.append(row("**Total**", items))
    s = (start(page, title) + table([title[:-1], *(_status_link(st, page) for st in data.statuses),
                                     *(["Total"] if total else []), "Progress"], rows) + extra)
    if rest:
        other_folder = B.EPICS if other == "epic" else B.SPRINTS
        s += f"\n## {none}\n\n" + table(["Status", "Item", "Epic" if other == "epic" else "Sprint"],
                                        [[_status_link(i.status, page), card(i), _titled(data, other_folder, getattr(i, other), page)]
                                         for i in sorted(rest, key=_by_status(data))])
    return s


def roadmap(epics, sprints, items, data):
    """
    Epics against sprints, a Gantt without dates: each cell shows the done items of an epic in a sprint,
    one block per item (ten at most).
    """
    if not sprints or not epics:
        return ""
    columns = [*sprints, ""] if any(not i.sprint for i in items) else sprints

    def progress(here):
        if not here:
            return ""
        if not data.done:
            return str(len(here))
        done = sum(i.status in data.done for i in here)
        review = sum(i.status == B.reviewing(data) for i in here)
        return f"{_blocks(min(10, len(here)), done, review, len(here))} {done}/{len(here)}"
    rows = []
    for epic in [*epics, ""]:
        here = [i for i in items if i.epic == epic]
        if not epic and not here:
            continue
        color = f"{data.colors[epic]} " if data.colors.get(epic) else ""
        rows.append([color + _titled(data, B.EPICS, epic, "epics.md") if epic else "No epic",
                     *(progress([i for i in here if i.sprint == s]) for s in columns)])
    return "\n## Roadmap\n\n" + table(["Epic", *(_titled(data, B.SPRINTS, s, "epics.md") or "No sprint" for s in columns)], rows)


def status_view(items, data):
    """Statuses page: a summary table, each name leading to its own page."""
    rows = [[page_link(B.STATUS, name, "status.md", title_of(data, B.STATUS, name)),
             "backlog" if name in data.backlog else "done" if name in data.done else "open",
             sum(i.status == name for i in items)] for name in data.statuses]
    if len(rows) > 1:
        rows.append(["**Total**", "", len(items)])
    return start("status.md", "Status") + table(["Status", "Type", "Items"], rows)
