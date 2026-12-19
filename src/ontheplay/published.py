"""Reload already-published tournament pages when the scrape cache is missing.

December MTGO and Melee events live in committed `analytics/out/events/` after
the decklist cache ends. Those pages store lists, standings, and records. Newer
exports also store player-level pairings. A cache-only rebuild can restore the
published lists so check-freshness does not drop later rows. Pairings are
restored only when the published page actually stored them.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

DEFAULT_OUT_DIR = Path("analytics/out")
DEFAULT_RESTORE_DIR = Path("data/published-restore")
SOURCE_DIRS = {
    "MTGO": "MTGO",
    "MELEE": "MTGmelee",
    "TOPDECK": "Topdeck",
    "CARDSREALM": "CardsRealm",
}


def _board(cards: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    rows = []
    for card in cards or []:
        name = card.get("name")
        qty = card.get("quantity")
        if name and qty:
            rows.append({"Count": int(qty), "CardName": name})
    return rows


def _result_from_pairing(pairing: dict[str, Any]) -> str:
    if pairing.get("is_draw"):
        return "1-1-0"
    winner = pairing.get("winner")
    if winner and winner == pairing.get("player_a"):
        return "2-0-0"
    if winner and winner == pairing.get("player_b"):
        return "0-2-0"
    return "0-0-0"


def event_to_cache_doc(doc: dict[str, Any]) -> dict[str, Any]:
    """Turn one published event page into cache-shaped tournament JSON."""
    decks = []
    standings = []
    for player in doc.get("players") or []:
        name = player.get("player")
        if not name:
            continue
        decks.append(
            {
                "Player": name,
                "Result": (
                    f"{player['standing']}th Place" if player.get("standing") is not None else player.get("record")
                ),
                "Mainboard": _board(player.get("mainboard")),
                "Sideboard": _board(player.get("sideboard")),
            }
        )
        standings.append(
            {
                "Rank": player.get("standing"),
                "Player": name,
                "Wins": player.get("wins"),
                "Losses": player.get("losses"),
                "Draws": player.get("draws"),
            }
        )
    pairings = list(doc.get("pairings") or [])
    rounds: dict[int, list[dict[str, Any]]] = {}
    for pairing in pairings:
        rnd = int(pairing.get("round") or 1)
        rounds.setdefault(rnd, []).append(
            {
                "Player1": pairing.get("player_a"),
                "Player2": pairing.get("player_b"),
                "Result": _result_from_pairing(pairing),
            }
        )
    source = doc.get("source") or ""
    return {
        "Tournament": {
            "Date": doc.get("date"),
            "Name": doc.get("name"),
            "Uri": doc.get("uri"),
            "Formats": "Pauper",
            "Source": source,
        },
        "Decks": decks,
        "Standings": standings,
        "Rounds": [
            {"RoundName": f"Round {rnd}", "Matches": matches}
            for rnd, matches in sorted(rounds.items())
        ],
    }


def restore_published_events(
    out_dir: str | Path = DEFAULT_OUT_DIR,
    dest: str | Path = DEFAULT_RESTORE_DIR,
    *,
    since: date | None = None,
    until: date | None = None,
) -> int:
    """Write cache-shaped JSON for published events in the date window. Returns files written."""
    root = Path(out_dir)
    index = json.loads((root / "events.json").read_text(encoding="utf-8"))
    written = 0
    dest_root = Path(dest)
    for meta in index.get("events") or []:
        event_date = meta.get("date")
        if not event_date:
            continue
        day = date.fromisoformat(event_date)
        if (since and day < since) or (until and day > until):
            continue
        path = root / "events" / f"{meta['id']}.json"
        doc = json.loads(path.read_text(encoding="utf-8"))
        source_dir = SOURCE_DIRS.get(doc.get("source") or meta.get("source") or "")
        if not source_dir:
            continue
        cache_doc = event_to_cache_doc(doc)
        y, m, d = event_date.split("-")
        slug = f"published-{meta['id']}-{event_date}.json"
        target = dest_root / "Tournaments" / source_dir / y / m / d / slug
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(cache_doc, ensure_ascii=False), encoding="utf-8")
        written += 1
    return written
