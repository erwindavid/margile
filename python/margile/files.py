"""Files, read and written as JavaScript does: the ends of lines are left as they are."""
import os
import posixpath
from pathlib import Path


class Failure(Exception):
    """A problem told to the user in one line."""


class Record:
    """An item or a page: what is not known about it is None. Two records are never the same one."""

    def __init__(self, **fields):
        self.__dict__.update(fields)

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return None


def say(text: str = "") -> None:
    print(text, flush=True)


def join(*parts: str) -> str:
    """Joins and resolves "..", even through a folder that does not exist."""
    path = os.path.normpath(os.sep.join(p for p in parts if p))
    return path + os.sep if parts[-1].endswith("/") and not path.endswith(os.sep) else path


def exists(path: str) -> bool:
    try:
        return os.path.exists(path)
    except ValueError:
        return False


def read(path: str) -> str:
    with open(path, "rb") as file:
        return file.read().decode("utf-8", "replace")


def write(path: str, text: str) -> None:
    with open(path, "wb") as file:
        file.write(text.encode("utf-8", "surrogateescape"))


def write_if_changed(path: str, text: str) -> bool:
    if exists(path) and read(path) == text:
        return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    write(path, text)
    return True


def relative(target: str, page: str) -> str:
    """The path from a page of the board to another."""
    here = [p for p in posixpath.dirname(page).split("/") if p]
    there = target.split("/")
    common = 0
    while common < min(len(here), len(there)) and here[common] == there[common]:
        common += 1
    return "/".join([".."] * (len(here) - common) + there[common:])


def relative_path(target: str, folder: str) -> str:
    try:
        return os.path.relpath(target, folder)
    except ValueError:  # on another drive
        return target


def shipped(name: str) -> str:
    """The example and the templates: in the package, or in the repository of margile."""
    here = Path(__file__).resolve().parent
    return str(next((f for f in (here / name, here.parent.parent / name) if f.exists()), here / name))
