"""Card-name normalization shared by the Scryfall seeder and the ingester."""

from __future__ import annotations

import re
import unicodedata

_FACE_SEPARATOR = re.compile(r"\s*/{1,2}\s*")
_WHITESPACE = re.compile(r"\s+")
_APOSTROPHES = str.maketrans({"\u2019": "'", "\u2018": "'", "\u02bc": "'", "`": "'"})


def normalize_name(name: str) -> str:
    """Canonical lookup key for a card name.

    Strips diacritics, folds case, unifies apostrophes and whitespace, and
    renders multi-face separators ("Fire/Ice", "Fire // Ice") as " // ".
    """
    text = unicodedata.normalize("NFKD", name)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.translate(_APOSTROPHES).casefold()
    text = _WHITESPACE.sub(" ", text).strip()
    return _FACE_SEPARATOR.sub(" // ", text)


def name_keys(name: str) -> list[str]:
    """Lookup keys for a card: the full normalized name, then each face."""
    full = normalize_name(name)
    keys = [full]
    if " // " in full:
        keys.extend(face for face in full.split(" // ") if face)
    return keys


class CardIndex:
    """Maps normalized card names (full name or any face) to oracle ids."""

    def __init__(self) -> None:
        self._full: dict[str, str] = {}
        self._faces: dict[str, str] = {}

    def add(self, name: str, oracle_id: str) -> None:
        keys = name_keys(name)
        self._full.setdefault(keys[0], oracle_id)
        for face in keys[1:]:
            self._faces.setdefault(face, oracle_id)

    def lookup(self, name: str) -> str | None:
        for key in name_keys(name):
            if key in self._full:
                return self._full[key]
        for key in name_keys(name):
            if key in self._faces:
                return self._faces[key]
        return None

    def known_keys(self) -> set[str]:
        """Every normalized full name and face name in the index."""
        return set(self._full) | set(self._faces)

    def __len__(self) -> int:
        return len(self._full)

    @classmethod
    def from_connection(cls, conn) -> "CardIndex":
        index = cls()
        for row in conn.execute("SELECT oracle_id, name FROM cards"):
            index.add(row[1], row[0])
        return index
