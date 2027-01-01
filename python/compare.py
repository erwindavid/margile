"""Runs one function of the Python version for compare.js: a call in JSON on the input, its result and what it printed on the output."""
import builtins
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
sys.dont_write_bytecode = True
from margile import board, cli, history, next, terminal, update  # noqa: E402

lines: list = []


def call(name, args):
    if name == "main":
        return cli.main(*args)
    if name == "update":
        return update.update(args[0])
    if name == "renameStatus":
        return update.rename_status(*args)
    if name == "events":
        return history.events(*args)
    if name == "cited":
        return history.cited(args[0], [(i["name"], i["epic"]) for i in args[1]])
    if name == "commitUrl":
        url = history.commit_url(args[0])
        return url and url(args[1])
    if name == "parseName":
        return board.parse_name(*args)
    if name == "session":
        root, state, method, *rest = args
        session = terminal.Session(root, lambda line: cli.main(line, root))
        vars(session).update(state)
        getattr(session, method)(*rest)
        return {name: getattr(session, name) for name in state}
    if name == "typed":
        return terminal.typed(args[0])
    if name == "remind":
        reminder = next.Reminder(args[0])
        reminder.told = set(args[1])
        reminder()
        return sorted(reminder.told)
    raise ValueError(name)


name_, args_ = json.loads(sys.stdin.buffer.read())
real, builtins.print = builtins.print, lambda text, **_: lines.append(text)
result = call(name_, args_)
builtins.print = real
sys.stdout.buffer.write(json.dumps([result, lines]).encode())
