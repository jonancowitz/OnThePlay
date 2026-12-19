"""Parse decklist-cache JSON (either key casing) into `ParsedTournament`.

fbettega/MTG_decklistcache files use PascalCase keys (`Tournament`, `Decks`,
`Mainboard`, `CardName`); the successor tooling and older dumps use snake_case
(`tournament`, `decks`, `mainboard`, `card_name`). Keys are folded to snake_case
before reading so both shapes produce the same typed result.
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .models import (
    CardEntry,
    ParsedDeck,
    ParsedMatch,
    ParsedRound,
    ParsedStanding,
    ParsedTournament,
)

_CAMEL_BOUNDARY = re.compile(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")
_ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})")
_WL_RESULT = re.compile(r"^\s*(\d+)\s*-\s*(\d+)(?:\s*-\s*(\d+))?\s*$")
_ORDINAL_RESULT = re.compile(r"^\s*(\d+)(?:st|nd|rd|th)\b", re.IGNORECASE)
_BYE_NAMES = {"", "-", "bye"}

_SOURCE_BY_HOST = (
    ("mtgo.com", "MTGO"),
    ("melee.gg", "MELEE"),
    ("topdeck.gg", "TOPDECK"),
    ("cardsrealm.com", "CARDSREALM"),
)
_SOURCE_BY_DIR = {
    "mtgo": "MTGO",
    "mtgmelee": "MELEE",
    "melee": "MELEE",
    "topdeck": "TOPDECK",
    "cardsrealm": "CARDSREALM",
}


class UnparseableFile(Exception):
    """The file is not a usable decklist-cache item."""


class UnsupportedSource(Exception):
    """A valid cache item from a source outside MTGO/Melee/TopDeck/CardsRealm."""


def to_snake(key: str) -> str:
    return _CAMEL_BOUNDARY.sub("_", key).lower()


def normalize_keys(value: Any) -> Any:
    if isinstance(value, dict):
        return {to_snake(str(k)): normalize_keys(v) for k, v in value.items()}
    if isinstance(value, list):
        return [normalize_keys(v) for v in value]
    return value


def _as_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().lstrip("-").isdigit():
        return int(value.strip())
    return None


def _as_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def parse_date(value: Any) -> str | None:
    """Return an ISO `YYYY-MM-DD` date from the many timestamp shapes in the cache."""
    text = _as_text(value)
    if not text:
        return None
    if _ISO_DATE.match(text):
        try:
            y, m, d = (int(g) for g in _ISO_DATE.match(text).groups())
            return date(y, m, d).isoformat()
        except ValueError:
            return None
    try:
        return datetime.fromisoformat(text).date().isoformat()
    except ValueError:
        return None


def detect_source(uri: str | None, path: Path | None = None) -> str | None:
    if uri:
        host = (urlparse(uri).hostname or "").lower()
        for suffix, source in _SOURCE_BY_HOST:
            if host == suffix or host.endswith("." + suffix):
                return source
    if path is not None:
        for part in path.parts:
            if part.lower() in _SOURCE_BY_DIR:
                return _SOURCE_BY_DIR[part.lower()]
    return None


_GLUED_COUNT = re.compile(r"^\s*(\d+)\s*x?\s+(\S.*)$", re.IGNORECASE)


def strip_glued_count(name: str, quantity: int) -> str:
    """Drop a copy count some Melee rows leave in front of the card name.

    Rows like {"Count": 4, "CardName": "4 Lembas"} repeat the count inside the
    name. The prefix is removed only when it equals `Count`, so a genuine name
    that starts with a number is never touched.
    """
    match = _GLUED_COUNT.match(name)
    if match and int(match.group(1)) == quantity:
        return match.group(2).strip()
    return name


def _parse_cards(items: Any) -> list[CardEntry]:
    cards: list[CardEntry] = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        name = _as_text(item.get("card_name") or item.get("name"))
        qty = _as_int(item.get("count", item.get("quantity")))
        if name and qty and qty > 0:
            cards.append(CardEntry(name=strip_glued_count(name, qty), quantity=qty))
    return cards


def _parse_deck(norm: dict, raw: dict) -> ParsedDeck | None:
    player = _as_text(norm.get("player"))
    mainboard = _parse_cards(norm.get("mainboard"))
    if not player or not mainboard:
        return None
    return ParsedDeck(
        player=player,
        mainboard=mainboard,
        sideboard=_parse_cards(norm.get("sideboard")),
        result=_as_text(norm.get("result")),
        anchor_uri=_as_text(norm.get("anchor_uri")),
        raw=raw,
    )


def _parse_standings(items: Any) -> list[ParsedStanding]:
    out = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        player = _as_text(item.get("player"))
        if not player:
            continue
        out.append(
            ParsedStanding(
                player=player,
                rank=_as_int(item.get("rank")),
                points=_as_int(item.get("points")),
                wins=_as_int(item.get("wins")),
                losses=_as_int(item.get("losses")),
                draws=_as_int(item.get("draws")),
            )
        )
    return out


def _parse_rounds(items: Any) -> list[ParsedRound]:
    rounds = []
    for idx, item in enumerate(items or [], start=1):
        if not isinstance(item, dict):
            continue
        matches = []
        for m in item.get("matches") or []:
            if not isinstance(m, dict):
                continue
            p1, p2 = _as_text(m.get("player1")), _as_text(m.get("player2"))
            if p1 is None or p2 is None:
                continue
            matches.append(ParsedMatch(player1=p1, player2=p2, result=_as_text(m.get("result"))))
        rounds.append(ParsedRound(name=_as_text(item.get("round_name")) or str(idx), matches=matches))
    return rounds


def parse_tournament_data(data: Any, path: Path | None = None) -> ParsedTournament:
    """Parse an already-decoded cache item; raises UnparseableFile/UnsupportedSource."""
    if not isinstance(data, dict):
        raise UnparseableFile("top-level JSON is not an object")
    norm = normalize_keys(data)

    tour = norm.get("tournament")
    if not isinstance(tour, dict):
        raise UnparseableFile("missing Tournament object")
    raw_decks = next((v for k, v in data.items() if to_snake(str(k)) == "decks"), None)
    norm_decks = norm.get("decks")
    if not isinstance(norm_decks, list) or not isinstance(raw_decks, list):
        raise UnparseableFile("missing Decks array")

    name = _as_text(tour.get("name"))
    if not name:
        raise UnparseableFile("tournament has no name")
    iso_date = parse_date(tour.get("date"))
    if not iso_date:
        raise UnparseableFile("tournament has no valid date")

    formats_raw = tour.get("formats", tour.get("format"))
    if isinstance(formats_raw, str):
        formats = [formats_raw]
    elif isinstance(formats_raw, list):
        formats = [str(f) for f in formats_raw if f]
    else:
        formats = []
    if not formats:
        raise UnparseableFile("tournament has no format")

    uri = _as_text(tour.get("uri"))
    source = detect_source(uri, path)
    if source is None:
        raise UnsupportedSource(uri or (str(path) if path else "unknown"))

    decks: list[ParsedDeck] = []
    dropped = 0
    for n, r in zip(norm_decks, raw_decks):
        deck = _parse_deck(n, r) if isinstance(n, dict) and isinstance(r, dict) else None
        if deck is None:
            dropped += 1
        else:
            decks.append(deck)

    external_id = uri or (path.name if path else f"{source}:{name}:{iso_date}")
    return ParsedTournament(
        external_id=external_id,
        name=name,
        date=iso_date,
        source=source,
        formats=formats,
        uri=uri,
        decks=decks,
        standings=_parse_standings(norm.get("standings")),
        rounds=_parse_rounds(norm.get("rounds")),
        decks_dropped=dropped,
    )


def parse_tournament_file(path: str | Path) -> ParsedTournament:
    path = Path(path)
    try:
        with open(path, encoding="utf-8-sig") as fh:
            data = json.load(fh)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise UnparseableFile(f"{type(exc).__name__}: {exc}") from exc
    return parse_tournament_data(data, path)


def parse_match_result(result: str | None) -> tuple[int, int, int] | None:
    """Parse `P1wins-P2wins[-draws]` into a tuple, or None when not a score."""
    if not result:
        return None
    m = _WL_RESULT.match(result)
    if not m:
        return None
    return int(m.group(1)), int(m.group(2)), int(m.group(3) or 0)


def parse_record(result: str | None) -> tuple[int, int, int] | None:
    """Parse a deck result like `5-0` or `3-2-1` into wins/losses/draws."""
    return parse_match_result(result)


def parse_placement(result: str | None) -> int | None:
    """Parse `1st Place` / `12th` style results into a standing."""
    if not result:
        return None
    m = _ORDINAL_RESULT.match(result)
    return int(m.group(1)) if m else None


def is_bye(player: str) -> bool:
    return player.strip().casefold() in _BYE_NAMES
