"""
"margile guide": the rules for an AI assistant. They come with the installed version, so that a project only
holds the line that leads here. A board made by the VS Code extension has them in board/guide.md, kept up to date:
they only use files, since the command may not be installed.
"""
import os

from . import board as B
from .files import say
from .history import tracked
from .users import users_of

POINTER = "Work is tracked in board/. Before working on it, run `margile guide` and follow it."


def _rules(board, data, commands):
    """The rules, with the names of the folders and users of this board."""
    folder = os.path.basename(board)
    ideas = next(iter(data.backlog), None)
    planned = B.planning(data)
    started = next((s for s in data.statuses if s in data.open and s != planned), None)
    review = B.reviewing(data)
    end = review or next(iter(data.done), None)

    def name(status):
        return f'"{B.label(status)}"'

    def by(command, hand):
        """With the command, or by hand."""
        return command if commands else hand
    users = ", ".join(f"{u.name} ({u.title})" for u in users_of(data)) or "none yet"
    create = by(", then run `margile update`", ": Margile fills it in")
    no_git = "" if tracked(board) else """This project has no git repository: before you change any file, offer the user to create one, with a .gitignore
and a first commit. The user decides.

"""
    place = f"{folder}/{planned}/" if planned else "the board"
    choose = by("- Run `margile next @AI`, with your user: it shows what you have started, the next item to take, and its text.",
                f"- Take an item from {place}, the oldest sprint first: one with your user after `Assignee:`, or else one that belongs to nobody.")
    never = f"Never take one from {name(ideas)}: the user plans." if ideas else ""
    leave = (f"- The items in {name(review)} wait for the user. When the user says in the chat that one is good, move it to "
             f"{name(next(iter(data.done), ''))}\n  yourself; to change it, write their words in it and move it back to {name(started)}. "
             "Leave the others.\n") if review else ""
    pile = (f"- Items pile up in {name(review)}: show them in one line each, how to try them, and go through them with the user.\n"
            if review else "")
    same = "in the folder of the same sprint if it has one"
    begin = (by(f'Before you start, run `margile move "<item>" {name(started)}`',
                f"Before you start, move the file to {folder}/{started}/, {same}")
             if started else "Before you start, tell the user which item you take")
    take = by('run `margile assign "<item>" @AI`', "write your user after `Assignee:`")
    create_item = by('run `margile add "Epic - Title"`', f"add {folder}/{ideas or planned or '<status>'}/Epic - Title.md: Margile adds the header")
    decides = " The user reviews it, and decides that it is done." if review else ""
    hand_over = by(f'run `margile move "<item>" {name(end)}`', f"move the file to {folder}/{end}/, {same}") if end else ""
    finish = f"Then {hand_over}.{decides}" if end else "Then tell the user."
    verify = by("- Run `margile check`, and fix the errors it shows.\n", "")
    return f"""# Working with the board

Each item is a Markdown file in {folder}/. Its folder is its status, its file name is its title.
Statuses: {', '.join(map(B.label, data.statuses))}.
Users: {users}. Find yours; if you have none, create an empty {folder}/{B.USERS}/AI.md{create}.

{no_git}Keep it simple: the user chooses how much to write and to plan. When you see that something is missing, offer it once, with
the reason, and let the user decide.

## Choose

{choose}
- Finish what you have started before taking another item. {never}
{leave}- If the sprint or the epic of an item has a goal, in `## Goal` on its page, let it guide what you choose, do and advise.

## Work

- {begin}. If the item belongs to nobody, {take}.
- The item is the memory: write in it each decision made in the chat, with its reason, before you act on it.
- To create an item, {create_item}. Titles are unique. The epic is
  optional: it is the name of a page in {folder}/{B.EPICS}/. For a new epic, create an empty page there.
- Never edit the header at the top of an item, except the names after `Assignee:`, nor the pages at the root of {folder}/.

## Write

An item starts with its goal, in one sentence: what will be different once it is done. The context comes after. For a small
item, this line is enough, and the user's own way of writing comes first. Add a section only when you have something to put
in it, in this order:

- `## Q&A`: your questions to the user and their answers, such as `### AI, 2026-12-30: Keep it?`. Two or three lines each,
  added at the end, with the user's own words.
- `## Result`: written when you hand the item over, or drop it. What changed, in one plain sentence, then five points at
  most, with a line for each attempt that failed, and why. Replace it at each attempt.

An item is not a log: git has the history. Delete your working notes when you hand it over.

## Offer, when you see the need

- The goal of an item changed on the way: a new item, linked to this one.
- Items pile up and the user does not know what comes first: an order, or a sprint with a goal that can be checked.
{pile}- Several items are about the same thing: an epic.
- A sprint is over: a few lines in its `## Review`, reached, missed, to take up again.
- The user corrects the same thing twice: a rule in the instructions of the project.

## Finish

- Write what changed in the item, before you move it.
- {finish}
{verify}- In the chat, say in a few lines what changed, where the goal stands if there is one, and what the user has to decide, so
  that they need not open the item.

The instructions of the project come first when they say otherwise."""


def guide(board, log=say):
    """ "margile guide" """
    log(_rules(board, B.load(board), True))
    return 0


def guide_file(board):
    """The text of board/guide.md."""
    return f"{B.GENERATED}{_rules(board, B.load(board), False)}\n"
