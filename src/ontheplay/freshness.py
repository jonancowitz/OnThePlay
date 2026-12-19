"""Refuse a rebuilt analytics export whose newest event is older than the committed one.

The daily and TopDeck jobs rebuild `analytics/out/` from the decklist cache plus
whatever scraped JSON is on the runner. If the Actions scrape cache is missing,
that rebuild can end at the cache's last day and drop later events that were
already published. Publishing is allowed only when the rebuilt newest event date
is the same as, or newer than, the committed analytics.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

DEFAULT_OUT_DIR = Path("analytics/out")
COMMITTED_CANDIDATES = ("events.json", "last_30d.json", "last_60d.json", "last_7d.json")


def newest_event_date(doc: dict[str, Any]) -> str | None:
    """Newest event date recorded in one analytics JSON document."""
    window = doc.get("window") or {}
    until = window.get("until")
    if isinstance(until, str) and until:
        return until
    events = doc.get("events")
    if isinstance(events, list):
        dates = [e.get("date") for e in events if isinstance(e, dict) and e.get("date")]
        if dates:
            return max(dates)
    return None


def newest_event_date_in_dir(out_dir: str | Path) -> str | None:
    """Newest event date in an analytics output directory, or None if none is readable."""
    root = Path(out_dir)
    for name in COMMITTED_CANDIDATES:
        path = root / name
        if not path.is_file():
            continue
        try:
            doc = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        found = newest_event_date(doc)
        if found:
            return found
    return None


def newest_committed_event_date(
    *,
    git_ref: str = "HEAD",
    out_dir: str | Path = DEFAULT_OUT_DIR,
) -> str | None:
    """Newest event date in the committed analytics at `git_ref`, if those files exist."""
    prefix = Path(out_dir).as_posix().rstrip("/")
    for name in COMMITTED_CANDIDATES:
        try:
            raw = subprocess.check_output(
                ["git", "show", f"{git_ref}:{prefix}/{name}"],
                text=True,
                stderr=subprocess.DEVNULL,
            )
        except (subprocess.CalledProcessError, FileNotFoundError):
            continue
        try:
            doc = json.loads(raw)
        except json.JSONDecodeError:
            continue
        found = newest_event_date(doc)
        if found:
            return found
    return None


def rebuild_is_older(committed: str | None, rebuilt: str | None) -> bool:
    """True when publishing `rebuilt` would drop a newer committed event date."""
    if not rebuilt:
        return True
    if not committed:
        return False
    return rebuilt < committed
