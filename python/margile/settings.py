"""Margile's options live in the VS Code settings of the project, as "margile.<name>"."""
import os

from .files import exists, join, read
from .text import js


def files(board):
    """The settings files that may apply to a board: its own, then the one of the folder holding it."""
    return [join(d, ".vscode", "settings.json") for d in (board, os.path.dirname(board))]


def option(board, name, by_default):
    """A true/false option. Read with a pattern, since VS Code allows comments and trailing commas."""
    for file in files(board):
        found = exists(file) and js(rf'^[^/\n]*"margile\.{name}"\s*:\s*(true|false)', "m").search(read(file))
        if found:
            return found[1] == "true"
    return by_default
