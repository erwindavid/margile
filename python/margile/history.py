"""What git knows: who created an item, when it moved, and the commits behind it."""
import re
import subprocess

from . import board as B
from . import pages as P
from .files import Failure, Record
from .text import group, js, key, length, nfc, trim


def git(board, *args):
    """The answer of git, or None if it has none."""
    try:
        return subprocess.run(["git", "-C", board, "-c", "core.quotepath=false", *args], stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True).stdout.decode("utf-8", "replace")
    except (OSError, ValueError, subprocess.CalledProcessError):
        return None


def _ask(board, *args):
    return trim(git(board, *args) or "")


def tracked(folder):
    """Whether this folder is in a git repository, even one without a commit."""
    return git(folder, "rev-parse", "--show-toplevel") is not None


_last: dict = {}


def _read(board, data):
    """The commits, read again only after a new one, or when the epics change: the names of the items depend on them."""
    head = git(board, "rev-parse", "HEAD")
    if _last.get("board") != board or _last.get("head") != head or _last.get("epics") != data.epics:
        commits = _read_all(board, data.epics)
        _last.update(board=board, head=head, epics=data.epics, commits=commits,
                     code=_read_code(board, commits[-1].committed) if commits else [])
    return _last["commits"] or []


_FILES = js(r"^diff --git .*\n", "m")
_SIDES = [("-", js(r"^--- a/(.*?)\t?$", "m")), ("+", js(r"^\+\+\+ b/(.*?)\t?$", "m"))]


def _read_all(board, epics):
    """Commits, newest first. Without rename detection: a move is a removal plus an addition, paired by name."""
    raw = git(board, "log", "--no-renames", "--no-ext-diff", "--no-color", "--relative", "-U0", "-p",
              "--date=format-local:%Y-%m-%d %H:%M", "--format=%x01%H%x02%cI%x02%ad%x02%aN%x02%aE%x02%s", "--", ".")
    if raw is None:
        return None
    commits = []
    for block in raw.split("\x01")[1:]:
        head, _, rest = block.partition("\n")
        hash_, committed, date, author, email, message = head.split("\x02")[:6]
        touched: dict = {}
        for chunk in _FILES.split(rest)[1:]:
            header, *body = chunk.split("\n@@")
            lines = "\n".join(body).split("\n")
            for sign, pattern in _SIDES:
                file = nfc(group(pattern.search(header)) or "")
                if not file.endswith(".md") or file.startswith("_") or file in B.VIEWS or file == B.GUIDE:
                    continue
                touched.setdefault(B.parse_name(file, epics)["name"], {})[sign] = {
                    "file": file, "lines": [line[1:] for line in lines if line.startswith(sign)]}
        commits.append(Record(hash=hash_, committed=committed, date=date, author=author, email=email, message=message, touched=touched))
    return commits


def _read_code(board, since):
    """The commits that change something outside the board, newest first, since the board exists."""
    inside = _ask(board, "rev-parse", "--show-prefix")
    if not inside:
        return []  # the board is the whole repository
    # "/" in front: the names start from the repository, whatever the folder
    raw = git(board, "log", "--no-renames", "--no-color", "--name-only", f"--since={since}",
              "--date=format-local:%Y-%m-%d %H:%M", "--format=%x01%H%x02%ad%x02%aN%x02%aE%x02%s%x02%B%x02", "--", ":/")
    commits = []
    for block in (raw or "").split("\x01")[1:]:
        hash_, date, author, email, message, body, files = block.split("\x02")[:7]
        if any(not re.sub(r'\A"', "", f).startswith(inside) for f in files.split("\n") if f):
            commits.append(Record(hash=hash_, date=date, author=author, email=email, message=message, body=body))
    return commits


def cited(message, items):
    """The names of the items a message cites: "Login page" does not count in "Login page design", if both are items."""
    text = nfc(message).lower()
    found = []
    for name, epic in sorted(items, key=lambda i: -length(i[0])):
        # a title of one word is too common: it counts with its epic, as in "AUTH-Login"
        title = (name if js(r"\s").search(name) else f"{epic}-{name}" if epic else "").lower()
        if not title or title not in text:
            continue
        parts = re.split(rf"(?<![^\W_]){re.escape(title)}(?![^\W_])", text)
        if len(parts) > 1:
            found.append(name)
            text = "\n".join(parts)
    return found


IMPORT = 30  # a commit that touches more items is an import, or a change to the whole board


def _not_begun(commits, data):
    """
    The statuses where the work has not begun: the backlog, and the first open one when there are others. Read from
    the commits too: git does not keep an empty folder, so a clone may have no "2 To Do".
    """
    seen = [parts[0] for c in commits for t in c.touched.values()
            for parts in [(t.get("+") or t["-"])["file"].split("/")] if len(parts) > 1]

    def type_of(s):
        return "backlog" if s in data.backlog else "done" if s in data.done else "open" if s in data.statuses else B.guess_type(s)
    every = sorted(dict.fromkeys([*data.statuses, *seen]), key=key)
    opened = [s for s in every if type_of(s) == "open"]
    return {*(s for s in every if type_of(s) == "backlog"), *(opened[:1] if len(opened) > 1 else [])}


def _commits_of(board, data):
    """The commits behind each item: those that change both the item and the code, or that cite it."""
    found: dict = {}
    commits = _read(board, data)
    touching = {c.hash: c.touched for c in commits}
    waiting = _not_begun(commits, data)
    names_ = [(i.name, i.epic) for i in data.items.values()]
    for commit in _last["code"]:
        # an item only written or planned has no code yet
        worked = [name for name, t in touching.get(commit.hash, {}).items()
                  if "+" in t and t["+"]["file"].split("/")[0] not in waiting and events(t, data.epics)]
        for name in dict.fromkeys([*([] if len(worked) > IMPORT else worked), *cited(commit.body, names_)]):
            found.setdefault(name, []).append(commit)
    return found


def commit_url(remote=""):
    """The address of a commit on the web, for a remote such as "git@github.com:me/app.git"; None if it is unknown."""
    remote = trim(remote)
    m = (js(r"^https?://(?:[^@/]*@)?([^/]+)/(.+?)(?:\.git)?/?$").search(remote)
         or js(r"^(?:ssh://)?(?:[^@/]+@)?((?:github|gitlab|bitbucket|codeberg)\.[A-Za-z0-9_]+)(?::\d+/|[:/])/?(.+?)(?:\.git)?/?$").search(remote))
    if not m:
        return None
    host, project = m.groups()
    page = "-/commit" if "gitlab" in host else "commits" if "bitbucket.org" in host else "commit"
    return lambda hash_: f"https://{host}/{project}/{page}/{hash_}"


_NOISE = js(r"^(\*\*Item\*\*|(\S+ )?\[[^\]]*\]\([^)]*_Status/|\[(Boards?|Backlog)\]\(|\*\*(Boards?|Backlog)\*\*|<!-- /?navigation"
            r"|\[//\]: # |Created: |Assignee:.*· Created: |Assignee: (\S+ )?\[|(Epic|Sprint|Status): \[[^\]]*\]\([^)]*_(Epics|Sprints|Status)/)")
_TARGET = js(r"\]\([^)]*\)")
_CREATED = js(r"^(Assignee:.*· )?Created: ")


def _content(lines):
    return sorted(_TARGET.sub("]", line) for line in lines if trim(line) and not _NOISE.search(line))


def events(sides, epics=()):
    """What happened to one item in one commit, without the noise (navigation, repaired links)."""
    def where(file):
        try:
            return {**B.locate(file), "epic": B.parse_name(file, epics)["epic"]}
        except Failure:
            return {}
    before, after = sides.get("-"), sides.get("+")
    if not before:
        status = where(after["file"]).get("status")
        return [f"created ({B.label(status)})" if status else "created"]
    if not after:
        return ["deleted"]
    a, b = where(before["file"]), where(after["file"])
    facts = []
    if a.get("status") != b.get("status"):
        facts.append(f"{B.label(a.get('status') or '?')} → **{B.label(b.get('status') or '?')}**")
    for field in ("sprint", "epic"):
        if a.get(field) != b.get(field):
            facts.append(f"{field}: {a.get(field) or 'none'} → **{b.get(field) or 'none'}**")
    # from the header; earlier versions wrote them in the file name. Unknown if the header did not change,
    # and nobody when its last line, which holds them, names no one before the creation date
    told = all(any(_CREATED.search(line) for line in side["lines"]) for side in (before, after))

    def users(side):
        named = B.read_assignees("\n".join(line for line in side["lines"] if _NOISE.search(line)))
        return ", ".join(B.parse_name(side["file"])["users"] if named is None else named)
    old, new = users(before), users(after)
    if ((old and new) or told) and old != new:
        facts.append(f"assignee: {old or 'nobody'} → **{new or 'nobody'}**")
    if _content(before["lines"]) != _content(after["lines"]):
        facts.append("text edited")
    return facts


def identity(board):
    """The git name and e-mail of whoever runs margile, with .mailmap applied."""
    name, email = _ask(board, "config", "user.name"), _ask(board, "config", "user.email")
    mapped = email and js(r"^(.*?) *<(.*)>").search(git(board, "check-mailmap", f"{name} <{email}>") or "")
    return (mapped[1], mapped[2]) if mapped else (name, email)


def creations(board, data):
    """Who first committed each item, and when."""
    found = {}
    for commit in _read(board, data):  # newest first: the oldest wins
        for name, t in commit.touched.items():
            if "+" in t and "-" not in t:
                found[name] = Record(date=commit.date[:10], by=commit.author, email=commit.email)
    return found


def moves(board, data):
    """When each item last changed status, as "2026-12-27 14:23"; nothing for those that never did."""
    found: dict = {}
    for commit in _read(board, data):  # newest first
        for name, t in commit.touched.items():
            if name not in found and "+" in t and "-" in t:
                old, new = (t[s]["file"].split("/")[0] for s in "-+")
                if old != new:
                    found[name] = Record(date=commit.date, status=new)
    return found


def view(board, data):
    items = data.items

    def by(author, email):
        # the author of a commit leads to their page, found by e-mail or else by name
        user = (next((u for u in data.users if any(e.lower() == email.lower() for e in u.git)), None)
                or next((u for u in data.users if author.lower() in (u.name.lower(), u.title.lower())), None))
        return P.page_link(B.USERS, user.name, "history.md", P.cell(author)) if user else P.cell(author)
    s = P.start("history.md", "History")
    commits = _read(board, data)
    if not commits:
        return s + "*No history yet: this folder is not tracked by git, or has no commit.*\n"
    url = commit_url(git(board, "remote", "get-url", "origin") or "")

    def number(hash_):
        return f"[`{hash_[:7]}`]({url(hash_)})" if url else f"`{hash_[:7]}`"
    s += "By date, then [by item](#by-item), with the commits that changed the code.\n\n"
    pending = _ask(board, "status", "--porcelain", "-uall", "--", ".")
    if pending:
        s += f"*Uncommitted changes: {len(pending.split(chr(10)))}.*\n\n"
    days: dict = {}
    for c in commits:
        commit = f"{number(c.hash)} {P.cell(c.message)}"
        day, time = c.date.split(" ")
        details = [(name, events(t, data.epics)) for name, t in
                   sorted(c.touched.items(), key=lambda entry: B.by_file((entry[1].get("+") or entry[1]["-"])["file"]))]
        details = [d for d in details if d[1]]
        if not details:
            continue
        rows = days.setdefault(day, [])
        if len(details) > 30:  # initial import: one line is enough
            rows.append([time, f"{len(details)} items", "", commit, by(c.author, c.email)])
            continue
        for name, facts in details:
            rows.append([time, P.card(items[name]) if name in items else P.cell(name), P.cell(", ".join(facts)), commit,
                         by(c.author, c.email)])
    for day, rows in days.items():
        s += f"## {day}\n\n" + P.table(["Time", "Item", "Change", "Commit", "By"], rows) + "\n"
    s += "## By item\n\n"
    code = _commits_of(board, data)
    # the last one worked on first; every item that has a "Commits" link is there
    found = sorted((i for i in items.values() if not i.idea or i.name in code), key=lambda i: B.by_file(i.rel))
    found.sort(key=lambda i: key(code[i.name][0].date if i.name in code else ""), reverse=True)
    for item in found:
        s += f"### {item.name}\n\n{P.dot(item)}{B.label(item.status)} · [Open the item]({P.link(item.rel, 'history.md')})\n\n"
        s += "".join(f"- {number(c.hash)} {c.message} · {c.date[:10]} · {by(c.author, c.email)}\n"
                     for c in code.get(item.name, [])) or "*No commit found for this item.*\n"
        s += "\n"
    return s
