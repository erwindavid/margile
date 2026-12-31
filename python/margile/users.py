"""One page per person, _Users/<code>.md: the code is what headers and "margile assign" name, the "#" title is their name."""
import os
import re

from . import board as B
from . import history
from . import pages as P
from .files import Failure, Record, exists, join, write
from .text import group, js, key, nfc, trim, trim_end


def _field(text, name):
    return B.read_setting(text, name) or ""


def _same(a, b):
    return a.lower() == b.lower()


def account():
    """The name of the session on this computer."""
    try:
        if os.name == "nt":
            return os.getlogin()
        import pwd
        return pwd.getpwuid(os.getuid()).pw_name
    except (ImportError, KeyError, OSError):
        import getpass
        return getpass.getuser()


def deduce(name):
    """ "Jane van Doe" -> "JVD"; a single word is its own code, made of letters, digits, "_", "." and "-"."""
    if re.search(r"\A[\w.-]*\w\Z", name):
        return name
    return "".join(w[0] for w in re.split(r"[\W_]+", name) if w).upper() or "USER"


def _template(code, title, email=""):
    return f"# {title}\n\n## Settings\n\n- Initials := {code}\n- Git :={f' {email}' if email else ''}\n- Emoji :=\n"


def read_user(page):
    return Record(name=page.name, title=P.heading(page.text) or page.name, page=page, emoji=P.emoji_of(page),
                  git=[e for e in js(r"[,;\s]+").split(_field(page.text, "Git")) if e])


def users_of(data):
    return [read_user(p) for p in data.pages if p.kind == B.USERS]


def lookup(users, ref):
    """A person by code, else by full name, else by first name."""
    def only(test):
        found = [u for u in users if test(u)]
        return found[0] if len(found) == 1 else None
    return (next((u for u in users if _same(u.name, ref)), None) or only(lambda u: _same(u.title, ref))
            or only(lambda u: _same(u.title.split(" ")[0], ref)))


def known(users, ref):
    """Same, for a person named in a command: raises when there is no such page."""
    user = lookup(users, ref)
    if user:
        return user
    names = ", ".join(f"{u.name} ({u.title})" for u in users) or "none yet"
    raise Failure(f'unknown user "{ref}". Known: {names}. To add one, create {B.USERS}/<name>.md')


def _line(name):
    return js(rf"^(?:[-*+][ \t]+)?{name}[ \t]*:=.*$", "mi")


def _after(pattern, text, added):
    return pattern.sub(lambda m: f"{m[0]}{added}", text, count=1)


_SETTINGS = js(r"^## Settings[ \t]*$", "m")
_HEADING = js(r"^# .*$", "m")


def _fill_settings(text, code):
    """Writes the initials, and the settings that are missing, so that all of them can be seen."""
    first = f"- Initials := {code}"
    if B.read_setting(text, "Initials") is not None:
        text = _line("Initials").sub(lambda m: first, text, count=1)
    if B.read_setting(text, "Initials") is None:
        next_ = next((p for p in (_line("Git"), _line("Emoji")) if p.search(text)), None)
        if next_:
            text = next_.sub(lambda m: f"{first}\n{m[0]}", text, count=1)
        elif _SETTINGS.search(text):
            text = _after(_SETTINGS, text, f"\n\n{first}")
        elif _HEADING.search(text):
            text = _after(_HEADING, text, f"\n\n## Settings\n\n{first}")
        else:
            text = f"{trim_end(text)}\n\n## Settings\n\n{first}\n"
    for name, before in (("Git", "Initials"), ("Emoji", "Git")):
        if B.read_setting(text, name) is None:
            text = _after(_line(before), text, f"\n- {name} :=")
    return text


def _former_code(text):
    """The code of a page at the previous run, from the path in its header."""
    header = B.header_of(text)
    return nfc(group(js(r"^(?:\S+ )?_Users ?/ ?(.+)\.md$", "m").search(header)
                     or js(r" · File: (.+?)\.md(?= · |$)", "m").search(header)) or "")


def _claim(board, page):
    """The code a page asks for, from its "Initials" if they were changed, else from its name; "taken" if another page has it."""
    initials = _field(page.text, "Initials")
    former = _former_code(page.text)
    code = deduce(initials if initials and initials != (former or page.name) else page.name)
    rel = P.page_path(B.USERS, code)
    taken = (f'{page.rel}: its code "{code}" is already taken by {rel}: rename one of the two'
             if not _same(code, page.name) and exists(join(board, rel)) else None)
    return former, code, rel, taken


def taken_codes(board, data):
    return [t for t in (_claim(board, p)[3] for p in data.pages if p.kind == B.USERS) if t]


def _settle(board, data):
    """
    The name of a page and its "Initials" are the same code: whichever was changed, the other follows.
    Returns the codes that changed, by their former one, for the items to follow too.
    """
    renamed = {}
    pages = [p for p in data.pages if p.kind == B.USERS]
    names = {p.name.lower() for p in pages}
    for page in pages:
        # an empty page, created by hand: "Jane Doe.md" gives both the name and the initials
        empty = not trim(page.text)
        if empty:
            page.text = f"{P.navigation(page.rel)}{_template(deduce(page.name), page.name)}\n{B.KEPT}\n"
        former, code, rel, taken = _claim(board, page)
        # a page copied to add someone still holds the code of the first one, whose page is there
        was = former if former and (_same(former, page.name) or former.lower() not in names) else page.name
        if taken:
            data.errors.append(taken)
            continue
        if was != code:
            renamed[was.lower()] = code
        text = _fill_settings(page.text, code)
        if not empty and code == page.name and text == page.text:
            continue
        if code != page.name:
            os.replace(join(board, page.path), join(board, rel))
        write(join(board, rel), text)
        page.name, page.rel, page.path, page.text = code, rel, rel, text
    return renamed


def _fill_git(board, user, email):
    """Writes an e-mail on the "Git" line of a page that has none; "Session" lines are obsolete."""
    if not email or user.git:
        return
    text = js(r"^(?:- )?Session[ \t]*:=.*\n", "m").sub("", user.page.text, count=1)
    filled = f"- Git := {email}"
    git = js(r"^(?:- )?Git[ \t]*:=.*$", "m")
    text = git.sub(lambda m: filled, text, count=1) if git.search(text) else _after(_HEADING, text, f"\n\n## Settings\n\n{filled}")
    if text == user.page.text:
        return
    user.page.text = text
    user.git = [email]
    write(join(board, user.page.path), text)


def assign(board, data):
    """Replaces the codes written in "Assignee:" and "Created: by" by their user page."""
    renamed = _settle(board, data)
    users = users_of(data)

    def find(ref):
        return lookup(users, renamed.get(ref.lower()) or ref)

    def create(title, email=""):
        """A new person, under a code nobody has yet."""
        code = deduce(title)
        n = 2
        while any(_same(u.name, code) for u in users):
            code = f"{deduce(title)}{n}"
            n += 1
        rel = P.page_path(B.USERS, code)
        text = P.navigation(rel) + _template(code, title, email)
        os.makedirs(join(board, B.USERS), exist_ok=True)
        write(join(board, rel), text)
        page = Record(kind=B.USERS, name=code, rel=rel, path=rel, text=text)
        data.pages.append(page)
        users.append(Record(name=code, title=title, page=page, emoji="", git=[email] if email else []))
        return users[-1]

    def by_email(email):
        return next((u for u in users if any(_same(e, email) for e in u.git)), None) if email else None

    def author(name, email):
        """The page of a commit author: by e-mail, else by name."""
        user = by_email(email) or find(name)
        if not user:
            return create(name, email)
        _fill_git(board, user, email)
        return user

    session = account()
    git_name, email = history.identity(board)
    my_name = git_name or session
    # my page, if there is one: it gets my e-mail, so that my commits find it
    me = (by_email(email) or next((u for u in users if _same(_field(u.page.text, "Session"), session)), None) or find(my_name))
    if me:
        _fill_git(board, me, email)

    used = set()

    def use(user):
        used.add(user.page)
        return user
    for item in data.items.values():
        item.assignees = list(dict.fromkeys(use(find(ref) or create(ref)) for ref in item.users))
        if not trim(item.text):
            continue
        # a link names the page; if that page was renamed, the text of the link still finds the person
        made = item.created
        if made.link:
            item.creator = use(find(made.link) or find(made.by) or create(made.by))
        elif made.by:
            item.creator = use(author(made.by, made.email or ""))
        else:
            me = me or create(my_name, email)
            item.creator = use(me)

    def plain(text):
        return trim(js(r"^- ", "m").sub("", B.without_list(B.without_header(text), "")))
    kept = []
    for p in data.pages:
        # nothing uses it and nothing was written in it: a former assignee, or my page after my only item was deleted
        made = [_template(p.name, p.name), _template(p.name, p.name, email), _template(p.name, my_name, email)]
        if p.kind == B.USERS and p not in used and plain(p.text) in map(plain, made):
            os.remove(join(board, p.path))
        else:
            kept.append(p)
    data.pages = kept
    data.users = sorted((u for u in users if u.page in kept), key=lambda u: key(u.name))
