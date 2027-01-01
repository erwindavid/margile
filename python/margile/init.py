""" "margile init" and "margile example"."""
import os
import shutil

from . import board as B
from .files import exists, join, read, say, shipped, write
from .guide import POINTER
from .history import tracked
from .text import js
from .update import update


def init(project, log=say):
    """Never overwrites a file."""
    board = join(project, "board")
    if exists(board) and os.listdir(board):
        log(f"ERROR  {board} is not empty: nothing was changed")
        return 1
    for folder in [*B.DEFAULT_STATUSES, B.EPICS, B.USERS]:
        # git ignores empty folders: a placeholder keeps them in a clone
        os.makedirs(join(board, folder), exist_ok=True)
        write(join(board, folder, ".gitkeep"), "")
    write(join(board, ".gitignore"), "# Generated views\n" + "".join(f"/{page}\n" for _, page in B.MENU))
    _editor_settings(project, log)
    _assistant_files(project, log)
    # never created without asking
    if not tracked(project):
        log("TO DO  this project has no git repository, which keeps the history of your code and of the board. To create one: git init")
    return update(board, log)


def example(project, log=say):
    """A copy of the example, always in a folder of its own: its items must not mix with those of a project."""
    if exists(project) and (not os.path.isdir(project) or os.listdir(project)):
        log(f"ERROR  {project} already exists: nothing was changed")
        return 1
    board = join(project, "board")
    source = shipped("example/board")
    for folder, _, files in os.walk(source):
        target = join(board, os.path.relpath(folder, source))
        os.makedirs(target, exist_ok=True)
        for file in files:
            # the history is the one of the folder's own git repository
            if file not in ("history.md", ".DS_Store"):
                shutil.copyfile(join(folder, file), join(target, file))
    _editor_settings(project, log)
    return update(board, log)


def _editor_settings(project, log):
    """The VS Code settings, unless the project has its own."""
    os.makedirs(join(project, ".vscode"), exist_ok=True)
    for name in ("settings.json", "tasks.json"):
        template = shipped(f"templates/{name}")
        target = join(project, ".vscode", name)
        if exists(target):
            log(f"TO DO  {target} already exists: merge {template} into it")
        else:
            shutil.copyfile(template, target)


def _assistant_files(project, log):
    """The line that leads an AI assistant to the rules, unless the project has its own instructions."""
    agents, claude = (join(project, name) for name in ("AGENTS.md", "CLAUDE.md"))
    present = [f for f in (agents, claude) if exists(f)]
    if not present:
        write(agents, f"{POINTER}\n")
        # Claude Code reads CLAUDE.md, where this line includes the other file
        write(claude, "@AGENTS.md\n")
    elif not any(js(r"margile guide|board/guide\.md").search(read(f)) for f in present):
        log(f"TO DO  for your AI assistant, add this line to {present[0]}:\n\n  {POINTER}\n")
