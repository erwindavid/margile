"""One "margile watch" per board. The one that runs keeps a file alive in the temporary folder, never in the project."""
import os
import tempfile
import time
from hashlib import sha1

from .files import exists, read, write

STALE = 5


def _alive(pid):
    if os.name == "nt":
        # os.kill would send Ctrl+C there
        import ctypes
        kernel = ctypes.WinDLL("kernel32")
        kernel.OpenProcess.restype = ctypes.c_void_p
        process = kernel.OpenProcess(0x1000, False, pid)  # only to ask about it
        if not process:
            return False
        code = ctypes.c_ulong()
        kernel.GetExitCodeProcess(ctypes.c_void_p(process), ctypes.byref(code))
        kernel.CloseHandle(ctypes.c_void_p(process))
        return code.value == 259  # still active
    try:
        os.kill(pid, 0)
        return True
    except PermissionError:
        return True  # it runs, for someone else
    except (OSError, OverflowError):
        return False


def _lock_of(board):
    # the same file as the JavaScript version and the VS Code extension: they see each other
    name = sha1(os.path.realpath(board).encode("utf-8", "surrogateescape"), usedforsecurity=False).hexdigest()[:16]
    return os.path.join(tempfile.gettempdir(), f"margile-{name}.lock")


def _age(file):
    return time.time() - os.stat(file).st_mtime


def _holder(file):
    """The process that updates this board, if any."""
    if not exists(file):
        return None
    text = read(file).strip()
    pid = int(text) if text.isdecimal() else 0
    # after a crash or a restart, its number may belong to another program: the date tells
    return pid if pid and _age(file) < STALE and _alive(pid) else None


def hold(board):
    """Holds the board for this process, to be called again every few seconds. Returns the process that already holds it, if any."""
    try:
        file = _lock_of(board)
        pid = _holder(file)
        if pid and pid != os.getpid():
            return pid
        if pid and _age(file) < STALE / 2:
            return None
        write(file, str(os.getpid()))
    except OSError:
        pass  # no temporary folder to write in: two may run, as before
    return None
