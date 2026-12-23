"""Weekly meta share and match win rate from already-exported event files."""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

from .analytics import SOURCE_FILTERS
from .classifier import write_json

SIZE_FLOORS = (16, 32, 64, 128, 256)


def week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _source_key(source: str) -> str | None:
    for key, names in SOURCE_FILTERS.items():
        if key == "all":
            continue
        if source in names:
            return key
    return None


def _size_keys(player_count: int) -> list[str]:
    keys = ["all"]
    for floor in SIZE_FLOORS:
        if player_count >= floor:
            keys.append(f"{floor}plus")
    return keys


def _slice_keys(source: str, player_count: int) -> list[str]:
    source_keys = ["all"]
    grouped = _source_key(source)
    if grouped:
        source_keys.append(grouped)
    return [f"{src}|{size}" for src in source_keys for size in _size_keys(player_count)]


def _add_event(bucket: dict, event: dict) -> None:
    players = event.get("players") or []
    by_player = {}
    slice_keys = _slice_keys(event.get("source") or "", int(event.get("player_count") or 0))
    for key in slice_keys:
        slot = bucket["slices"].setdefault(key, {"decks": 0, "decks_by_archetype": {}, "matches": {}})
        slot["decks"] += len(players)
        for player in players:
            aid = player.get("archetype_id") or "unclassified"
            slot["decks_by_archetype"][aid] = slot["decks_by_archetype"].get(aid, 0) + 1
            if player.get("player"):
                by_player[player["player"]] = aid
    for match in event.get("pairings") or []:
        if match.get("is_draw") or not match.get("winner"):
            continue
        a = by_player.get(match.get("player_a"))
        b = by_player.get(match.get("player_b"))
        if not a or not b or a == b:
            continue
        winner = match.get("winner")
        for aid, name in ((a, match.get("player_a")), (b, match.get("player_b"))):
            if aid == "unclassified":
                continue
            for key in slice_keys:
                rec = bucket["slices"][key]["matches"].setdefault(aid, {"wins": 0, "losses": 0})
                if winner == name:
                    rec["wins"] += 1
                else:
                    rec["losses"] += 1


def build_weekly(out_dir: str | Path) -> dict:
    root = Path(out_dir)
    index = json.loads((root / "events.json").read_text(encoding="utf-8"))
    weeks: dict[str, dict] = {}
    days: dict[str, dict] = {}

    for row in index.get("events") or []:
        path = root / "events" / f"{row['id']}.json"
        if not path.exists():
            continue
        event = json.loads(path.read_text(encoding="utf-8"))
        day = date.fromisoformat(event["date"])
        start = week_start(day)
        week = weeks.setdefault(
            start.isoformat(),
            {
                "start": start.isoformat(),
                "end": (start + timedelta(days=6)).isoformat(),
                "slices": {},
            },
        )
        day_bucket = days.setdefault(day.isoformat(), {"date": day.isoformat(), "slices": {}})
        _add_event(week, event)
        _add_event(day_bucket, event)

    window = index.get("window") or {}
    since = window.get("since")
    until = window.get("until")
    ordered = []
    for start in sorted(weeks):
        item = weeks[start]
        partial = False
        if since and item["start"] < since:
            partial = True
        if until and item["end"] > until:
            partial = True
        item["partial"] = partial
        ordered.append(item)

    return {
        "format": index.get("format") or "pauper",
        "generated_at": index.get("generated_at") or "",
        "window": window,
        "weeks": ordered,
        "days": [days[key] for key in sorted(days)],
    }


def write_weekly(out_dir: str | Path) -> Path:
    payload = build_weekly(out_dir)
    return write_json(Path(out_dir) / "weekly.json", payload, compact=True)
