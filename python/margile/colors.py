"""A colour per epic, as an emoji: it shows everywhere. Written in the epic page, where it can be changed."""
from . import board as B
from .files import join, write
from .text import js, key, trim_end

PALETTE = ["🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "🟤", "⚫", "🟥", "🟧", "🟨", "🟩", "🟦", "🟪", "🟫", "⬛"]


def paint(board, data):
    """Gives each epic page a "Color :=" line if it has none, then each item the colour of its epic."""
    pages = sorted((p for p in data.pages if p.kind == B.EPICS), key=lambda p: key(p.name))
    used = [c for c in (B.read_setting(p.text, "Color") for p in pages) if c]
    data.colors = {}
    for page in pages:
        color = B.read_setting(page.text, "Color")
        if color is None:  # an empty "Color :=" line means no colour
            color = min(PALETTE, key=used.count)
            used.append(color)
            line = f"- Color := {color}"
            settings, title = js(r"^## Settings[ \t]*$", "m"), js(r"^# .*$", "m")
            if settings.search(page.text):
                text = settings.sub(lambda m: f"{m[0]}\n\n{line}", page.text, count=1)
            elif title.search(page.text):
                text = title.sub(lambda m: f"{m[0]}\n\n## Settings\n\n{line}", page.text, count=1)
            else:
                text = f"{trim_end(page.text)}\n\n## Settings\n\n{line}\n"
            page.text = text
            write(join(board, page.path), text)
        data.colors[page.name] = color
    for item in data.items.values():
        item.color = data.colors.get(item.epic) or ""
