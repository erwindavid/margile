"""
Builds the Python package in python/dist, with what it shares with the npm package: the example and the templates.
  pip install build && python python/build.py
"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parent


def git(*args):
    return subprocess.run(["git", "-C", str(root), "-c", "core.quotepath=false", *args], check=True, stdout=subprocess.PIPE).stdout.decode()


# the example is taken as it is on the disk, where a demo may have left items
changed = [line for line in git("status", "--porcelain", "-uall", "--", "example/board").splitlines()
           if not line.endswith("example/board/history.md")]
if changed:
    sys.exit("ERROR  the example is not as committed:\n" + "\n".join(changed))

files = {f: f"margile/{f}" for f in git("ls-files", "-z", "--", "example/board", "templates").split("\0")
         if f and f != "example/board/history.md"}
files.update({f"python/margile/{f.name}": f"margile/{f.name}" for f in (here / "margile").iterdir()
              if f.suffix in (".py", ".txt") and not f.name.startswith(".")})
files.update({"python/pyproject.toml": "pyproject.toml", "python/README.md": "README.md", "LICENSE": "LICENSE"})

shutil.rmtree(here / "dist", ignore_errors=True)
with tempfile.TemporaryDirectory() as folder:
    for source, target in files.items():
        path = Path(folder, target)
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / source, path)
    subprocess.run([sys.executable, "-m", "build", "--outdir", str(here / "dist"), folder], check=True)
