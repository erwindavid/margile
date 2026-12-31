"""What JavaScript does in its own way with text. Margile exists in both languages, and both must write the same bytes."""
import re
import unicodedata
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, unquote_to_bytes

SPACES = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_ANY_BUT_LINE_END = "[^\n\r\u2028\u2029]"
_LINE_END = "[\n\r\u2028\u2029]"


def js(pattern: str, flags: str = "") -> re.Pattern:
    """
    A pattern that means what it means in JavaScript, where ".", "^", "$", "\\s" and "\\d" are not those of Python.
    "\\w" is a letter or a digit of any language, or "_". Flags: "m" and "i".
    """
    many = "m" in flags
    out = []
    inside = False  # of [...]
    i = 0
    while i < len(pattern):
        c = pattern[i]
        if pattern.startswith(r"[\s\S]", i):
            out.append("(?s:.)")
            i += 6
            continue
        if c == "\\":
            c = pattern[i:i + 2]
            i += 2
            if c == r"\s":
                c = SPACES if inside else f"[{SPACES}]"
            elif c == r"\S":
                c = f"[^{SPACES}]"
            elif c == r"\d":
                c = "0-9" if inside else "[0-9]"
            out.append(c)
            continue
        i += 1
        if inside:
            inside = c != "]"
            out.append(r"\[" if c == "[" else c)
        elif c == "[":
            inside = True
            out.append(c)
        elif c == ".":
            out.append(_ANY_BUT_LINE_END)
        elif c == "^":
            out.append(f"(?:^|(?<={_LINE_END}))" if many else r"\A")
        elif c == "$":
            out.append(f"(?={_LINE_END}|\\Z)" if many else r"\Z")
        else:
            out.append(c)
    return re.compile("".join(out), re.IGNORECASE if "i" in flags else 0)


def trim(text: str) -> str:
    return text.strip(SPACES)


def trim_end(text: str) -> str:
    return text.rstrip(SPACES)


def group(match, n: int = 1):
    """A group of a match, or None without a match."""
    return match.group(n) if match else None


def length(text: str) -> int:
    """JavaScript counts most emoji as two."""
    return len(text) + sum(c > "\uffff" for c in text)


def start(text: str, size: int) -> str:
    return text.encode("utf-16-le")[:size * 2].decode("utf-16-le", "replace")


def encode(text: str) -> str:
    """encodeURIComponent"""
    return quote(text, safe="!*'()")


def decode(text: str) -> str:
    """decodeURIComponent: raises ValueError on a lone "%"."""
    if re.search(r"%(?![0-9A-Fa-f]{2})", text):
        raise ValueError(f"URI malformed: {text}")
    return unquote_to_bytes(text).decode("utf-8")


def nfc(text: str) -> str:
    """macOS may return decomposed accents: always compare the composed form."""
    return unicodedata.normalize("NFC", text)


# --- Order -------------------------------------------------------------------
# Names are sorted as in the explorer: numbers read as such, then accents, then capitals. Python has no such order:
# order.txt holds the one of Node.js.

_ranks: dict = {}  # character -> (rank of its letter, variant of this letter)
_accents: dict = {}
_same: dict = {}
_joined: set = set()
_ignored: set = set()
_NUMBER = -1  # filled in by _read
_AFTER = 1 << 20


def _read() -> None:
    global _NUMBER
    rank = 0
    for line in (Path(__file__).parent / "order.txt").read_text("ascii").splitlines():
        kind, *codes = line.split(" ")
        points = [int(c, 16) for c in codes]
        chars = [chr(p) for p in points]
        if kind == "R":
            for point in range(points[0], points[1] + 1):
                _ranks[chr(point)] = (rank, 0)
                rank += 1
        elif kind == "S":
            for char in chars:
                _ranks[char] = (rank, 0)
                rank += 1
        elif kind == "G":
            for variant, char in enumerate(chars):
                _ranks[char] = (rank, variant)
            rank += 1
        elif kind == "M":
            for char in chars:
                _accents[char] = len(_accents) + 1
        elif kind == "I":
            _ignored.update(chars)
        else:
            _same[chars[0]] = "".join(chars[1:])
            if kind == "J":
                _joined.add(chars[0])
    _NUMBER = _ranks["0"][0]


@lru_cache(maxsize=65536)
def key(text: str) -> tuple:
    """Sorts as localeCompare(…, 'en', { numeric: true })."""
    if not _ranks:
        _read()
    letters: list = []
    accents: list = []
    variants: list = []

    def add(rank, variant=0):
        letters.append(rank)
        accents.append(0)
        variants.append(variant)

    def read(part, expand=True):
        for char in part:
            if char in _ranks:
                add((_ranks[char][0], 0), _ranks[char][1])
            elif char in _accents:
                accents.append(_accents[char])
            elif char in _ignored:
                continue
            elif char in _same:
                read(_same[char][0])
                if char in _joined:
                    accents.append(_AFTER)
                read(_same[char][1:])
                if variants:
                    variants[-1] += 1  # after the letters it stands for
            else:
                parts = unicodedata.normalize("NFD", char)
                if parts != char and expand:
                    read(parts, False)
                else:
                    # Chinese characters, then what Unicode added since
                    point = ord(char)
                    add((_AFTER * (1 if 0x4E00 <= point <= 0x9FFF else 2 if unicodedata.category(char) == "Lo" else 3) + point, 0))

    at = 0
    text = nfc(text)
    while at < len(text):
        end = at
        while end < len(text) and text[end].isdecimal():
            end += 1
        if end > at:
            digits = text[at:end].lstrip("0")
            # by size first: the same order, without the limit Python has on long numbers
            value = "".join(str(unicodedata.decimal(d)) for d in digits).lstrip("0")
            add((_NUMBER, len(value), value))
            at = end
        else:
            read(text[at])
            at += 1
    return tuple(letters), tuple(accents), tuple(variants)


def compare(a: str, b: str) -> int:
    return (key(a) > key(b)) - (key(a) < key(b))

