"""Shared pieces for the direct scrapers."""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import requests

BROWSER_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)
DEFAULT_OUT_DIR = Path("data/direct-cache")
SOURCE_DIRS = {"MTGO": "MTGO", "MELEE": "MTGmelee", "TOPDECK": "Topdeck"}


class SourceBlocked(Exception):
    """The site refused this client (403, Cloudflare challenge, or rate limit)."""


@dataclass
class EventStats:
    source: str
    events_seen: int = 0
    events_skipped_known: int = 0
    events_skipped_no_lists: int = 0
    events_written: int = 0
    decks: int = 0
    matches: int = 0
    newest_date: str | None = None
    blocked: str | None = None
    errors: list[str] = field(default_factory=list)

    def add_written(self, doc: dict[str, Any]) -> None:
        self.events_written += 1
        self.decks += len(doc.get("Decks") or [])
        self.matches += sum(len(r["Matches"]) for r in doc.get("Rounds") or [])
        day = doc["Tournament"]["Date"][:10]
        if self.newest_date is None or day > self.newest_date:
            self.newest_date = day


def new_session() -> requests.Session:
    session = requests.Session()
    session.headers["User-Agent"] = BROWSER_UA
    return session


def get(session: requests.Session, url: str, *, retries: int = 2, **kwargs) -> requests.Response:
    """GET with light retries. 403/429 raise SourceBlocked; other failures raise HTTPError."""
    last: Exception | None = None
    for attempt in range(retries + 1):
        try:
            resp = session.get(url, timeout=kwargs.pop("timeout", 30), **kwargs)
        except requests.RequestException as exc:
            last = exc
            time.sleep(1.5 * (attempt + 1))
            continue
        if resp.status_code in (403, 429) or is_challenge(resp.text[:600]):
            raise SourceBlocked(f"{resp.status_code} from {url}")
        if resp.status_code >= 500:
            last = requests.HTTPError(f"{resp.status_code} from {url}")
            time.sleep(1.5 * (attempt + 1))
            continue
        resp.raise_for_status()
        return resp
    raise last or requests.HTTPError(f"failed: {url}")


def is_challenge(head: str) -> bool:
    return "Just a moment..." in head or "cf-browser-verification" in head


def ordinal_place(rank: int) -> str:
    suffix = "th" if 10 <= rank % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(rank % 10, "th")
    return f"{rank}{suffix} Place"


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:80] or "event"


def parse_card_lines(lines: list[str]) -> list[dict[str, Any]]:
    """['4 Lightning Bolt', ...] -> [{'Count': 4, 'CardName': 'Lightning Bolt'}, ...]"""
    cards = []
    for line in lines:
        match = re.match(r"^\s*(\d+)x?\s+(.+?)\s*$", line)
        if match:
            cards.append({"Count": int(match.group(1)), "CardName": match.group(2)})
    return cards


def event_path(root: Path, source: str, day: str, slug: str) -> Path:
    y, m, d = day[:10].split("-")
    return Path(root) / "Tournaments" / SOURCE_DIRS[source] / y / m / d / f"{slug}.json"


def write_event(root: Path, source: str, doc: dict[str, Any], slug: str) -> Path:
    path = event_path(root, source, doc["Tournament"]["Date"], slug)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return path


def in_window(day: str, since: date | None, until: date | None = None) -> bool:
    d = date.fromisoformat(day[:10])
    return (since is None or d >= since) and (until is None or d <= until)


class KnownEvents:
    """Events already in the database, so a scrape can skip them before fetching.

    An event is known when its (source, external_id) matches, or when the same
    source has an event on the same date with the same name (case/space folded).
    """

    def __init__(self, rows: list[tuple[str, str, str, str]] | None = None) -> None:
        self._ids: set[tuple[str, str]] = set()
        self._names: set[tuple[str, str, str]] = set()
        for source, external_id, day, name in rows or []:
            self._ids.add((source, external_id))
            self._names.add((source, day[:10], _fold(name)))

    @classmethod
    def from_connection(cls, conn, format_key: str) -> "KnownEvents":
        rows = conn.execute(
            "SELECT source, external_id, date, name FROM tournaments WHERE format = ?", (format_key,)
        ).fetchall()
        return cls([tuple(r) for r in rows])

    def has(self, source: str, external_id: str, day: str, name: str) -> bool:
        return (source, external_id) in self._ids or (source, day[:10], _fold(name)) in self._names

    def add_directory(self, root: Path) -> int:
        """Remember events already scraped to `root`, so a rerun does not refetch them."""
        added = 0
        root = Path(root)
        if not root.exists():
            return 0
        reverse = {v: k for k, v in SOURCE_DIRS.items()}
        for path in sorted(root.rglob("*.json")):
            source = next((reverse[p] for p in path.parts if p in reverse), None)
            try:
                tour = json.loads(path.read_text(encoding="utf-8"))["Tournament"]
                self.add(source, tour["Uri"], tour["Date"], tour["Name"])
                added += 1
            except (OSError, ValueError, KeyError, TypeError):
                continue
        return added

    def add(self, source: str, external_id: str, day: str, name: str) -> None:
        self._ids.add((source, external_id))
        self._names.add((source, day[:10], _fold(name)))


def _fold(text: str) -> str:
    return " ".join(text.casefold().split())


def prune_directory(root: Path, keep_days: int, today: date | None = None) -> int:
    """Delete scraped event files whose folder date is older than `keep_days`."""
    cutoff = (today or date.today()) - timedelta(days=keep_days)
    removed = 0
    for path in Path(root).rglob("*.json"):
        parts = path.parts
        for i in range(len(parts) - 3):
            y, m, d = parts[i:i + 3]
            if len(y) == 4 and y.isdigit() and m.isdigit() and d.isdigit():
                if date(int(y), int(m), int(d)) < cutoff:
                    path.unlink()
                    removed += 1
                break
    return removed
