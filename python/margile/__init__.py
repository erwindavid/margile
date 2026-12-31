"""Runs the margile command, written in JavaScript, with the Node.js that pip installed next to it."""
import os
import subprocess
import sys
from pathlib import Path


def _node() -> str:
    import nodejs_wheel

    root = Path(nodejs_wheel.__file__).parent
    return str(root / "node.exe" if os.name == "nt" else root / "bin" / "node")


def main() -> int:
    command = [_node(), str(Path(__file__).parent / "node" / "bin" / "margile.js"), *sys.argv[1:]]
    if os.name != "nt":
        # node takes the place of Python: Ctrl+C and the signals of an editor reach "margile watch" directly
        os.execv(command[0], command)
    process = subprocess.Popen(command)
    while True:
        try:
            return process.wait()
        except KeyboardInterrupt:
            pass  # the console sends it to node too, which stops by itself
