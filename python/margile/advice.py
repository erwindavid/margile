"""What is left to fill in to get the most out of Margile. Unlike "To fix", nothing here is wrong."""
from . import board as B
from .pages import heading
from .text import js, key


def _old_setting(page, name):
    """A "Color:" or "Type:" line, when the page has no "Color :=" or "Type :=" to be read."""
    return js(rf"^(?:[-*+][ \t]+)?{name}:(?!=)", "mi").search(B.own(page.text)) and B.read_setting(page.text, name) is None


def _no_goal(page):
    """A sprint page whose "Goal" section holds nothing."""
    return js(r"^## Goal[ \t]*\n\s*(?=^## |(?![\s\S]))", "m").search(B.own(page.text))


def advise(data):
    """[(text, folder, names)]: one line per kind of advice, with the pages it is about, or without folder, what to write."""
    running = {i.sprint for i in data.items.values() if i.status not in data.backlog and i.status not in data.done}

    def rule(text, folder, test):
        return text, folder, sorted((p.name for p in data.pages if p.kind == folder and test(p)), key=key)
    expected = {B.EPICS: ["Color"], B.STATUS: ["Type"], B.USERS: ["Initials", "Git", "Emoji"]}
    rules = [
        *(rule('Settings are written with ":=", not ":"', folder, lambda p, names=names: any(_old_setting(p, n) for n in names))
          for folder, names in expected.items()),
        rule('Users without a name, replace the code in the "#" title', B.USERS, lambda p: heading(p.text) == p.name),
        rule('Users without a git e-mail, add "Git :="', B.USERS, lambda p: not B.read_setting(p.text, "Git")),
        rule('Epics without a label, replace the code in the "#" title', B.EPICS,
             lambda p: heading(p.text) == p.name and B.is_code(p.name)),
        ("Names that could start with an epic, create its empty page to group them", None,
         [f"`{B.EPICS}/{epic}.md`" for epic, _ in B.possible_epics(data)]),
        rule("Sprints in progress without a goal", B.SPRINTS, lambda p: p.name in running and _no_goal(p)),
    ]
    return [r for r in rules if r[2]]
