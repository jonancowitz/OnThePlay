"""Export one JSON file per tournament plus a compact index.

Each event page needs every player's real 75, standing or record when stored,
and a matchup matrix built only from that event's pairings. List-only events
keep the 75s and say that pairings were not published. Pairings are never invented.

`appearances.json` is a compact index of those same stored results, grouped by
archetype, so a deck page can list every recent finish without downloading
every 75. Missing standings, records, or player counts stay null.
"""

from __future__ import annotations

import sqlite3
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from .analytics import (
    DEFAULT_OUT_DIR,
    ArchetypeInfo,
    MatchRow,
    _archetype_infos,
    compute_preset,
    latest_tournament_date,
)
from .classifier import write_json
from .decks import load_decks
from .names import normalize_name
from .rules import RuleSet

EVENT_WINDOW_DAYS = 60


def _board(cards: dict[str, int], display: dict[str, str]) -> list[dict[str, Any]]:
    rows = [{"name": display.get(k, k), "quantity": q} for k, q in cards.items()]
    return sorted(rows, key=lambda r: (-r["quantity"], r["name"]))


def _record_label(wins, losses, draws) -> str | None:
    if wins is None and losses is None and draws is None:
        return None
    return f"{wins or 0}-{losses or 0}-{draws or 0}"


def _sort_appearances(rows: list[dict[str, Any]]) -> None:
    rows.sort(
        key=lambda row: (
            row["standing"] is None,
            row["standing"] if row["standing"] is not None else 10**9,
            (row["player"] or "").casefold(),
            row["decklist_id"] or 0,
        )
    )
    rows.sort(key=lambda row: (row["date"] or "", row["event_id"] or 0), reverse=True)


def appearance_from_player(event: dict[str, Any], player: dict[str, Any]) -> dict[str, Any] | None:
    """One stored result. Unclassified lists are omitted; missing fields stay null."""
    slug = player.get("archetype_id")
    if not slug:
        return None
    return {
        "decklist_id": player.get("decklist_id"),
        "player": player.get("player"),
        "standing": player.get("standing"),
        "wins": player.get("wins"),
        "losses": player.get("losses"),
        "draws": player.get("draws"),
        "record": player.get("record"),
        "event_id": event.get("id"),
        "event_name": event.get("name"),
        "date": event.get("date"),
        "source": event.get("source"),
        "player_count": event.get("player_count"),
        "has_pairings": bool(event.get("has_pairings")),
        "uri": event.get("uri"),
    }


def build_appearances_index(
    events: list[tuple[dict[str, Any], list[dict[str, Any]]]],
    *,
    format_key: str,
    generated_at: str,
    window: dict[str, Any],
) -> dict[str, Any]:
    by_archetype: dict[str, list[dict[str, Any]]] = defaultdict(list)
    missing_standing = 0
    missing_record = 0
    missing_player_count = 0
    classified = 0
    for event, players in events:
        for player in players:
            row = appearance_from_player(event, player)
            if row is None:
                continue
            classified += 1
            if row["standing"] is None:
                missing_standing += 1
            if row["record"] is None:
                missing_record += 1
            if row["player_count"] is None:
                missing_player_count += 1
            by_archetype[str(player.get("archetype_id"))].append(row)
    for rows in by_archetype.values():
        _sort_appearances(rows)
    return {
        "format": format_key,
        "generated_at": generated_at,
        "window": window,
        "classified_appearances": classified,
        "missing_standing": missing_standing,
        "missing_record": missing_record,
        "missing_player_count": missing_player_count,
        "by_archetype": dict(sorted(by_archetype.items())),
    }


def write_appearances_from_dir(
    out_dir: str | Path,
    *,
    format_key: str | None = None,
    generated_at: str | None = None,
    window: dict[str, Any] | None = None,
) -> Path:
    """Rebuild appearances.json from already-exported event files. Does not invent results."""
    import json

    out = Path(out_dir)
    index = json.loads((out / "events.json").read_text(encoding="utf-8"))
    events: list[tuple[dict[str, Any], list[dict[str, Any]]]] = []
    for meta in index.get("events", []):
        path = out / "events" / f"{meta['id']}.json"
        doc = json.loads(path.read_text(encoding="utf-8"))
        events.append((doc, doc.get("players") or []))
    payload = build_appearances_index(
        events,
        format_key=format_key or index.get("format") or "pauper",
        generated_at=generated_at or index.get("generated_at") or "",
        window=window or index.get("window") or {},
    )
    return write_json(out / "appearances.json", payload, compact=True)


def export_events(
    conn: sqlite3.Connection,
    rules: RuleSet,
    out_dir: str | Path = DEFAULT_OUT_DIR,
    *,
    as_of: date | None = None,
    days: int = EVENT_WINDOW_DAYS,
    generated_at: str | None = None,
) -> list[Path]:
    from datetime import datetime, timezone

    format_key = rules.format
    as_of = as_of or latest_tournament_date(conn, format_key) or date.today()
    generated_at = generated_at or datetime.now(timezone.utc).isoformat(timespec="seconds")
    since = (as_of - timedelta(days=days - 1)).isoformat()
    until = as_of.isoformat()

    row_to_slug, infos = _archetype_infos(conn, rules)
    infos = {
        **infos,
        "unclassified": ArchetypeInfo("unclassified", "Unclassified", ""),
    }
    image_uris = {
        normalize_name(r["name"]): r["image_uri"] or ""
        for r in conn.execute("SELECT name, image_uri FROM cards")
    }
    records = {
        r["id"]: r
        for r in conn.execute(
            "SELECT d.id, d.wins, d.losses, d.draws, d.standing "
            "FROM decklists d JOIN tournaments t ON t.id = d.tournament_id "
            "WHERE t.format = ? AND t.date >= ? AND t.date <= ?",
            (format_key, since, until),
        )
    }

    tournaments = list(
        conn.execute(
            "SELECT id, name, source, date, player_count, has_pairings, external_id "
            "FROM tournaments WHERE format = ? AND date >= ? AND date <= ? "
            "ORDER BY date DESC, id DESC",
            (format_key, since, until),
        )
    )

    events_dir = Path(out_dir) / "events"
    events_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    index_rows = []

    decks_by_event: dict[int, list] = defaultdict(list)
    # load_decks rewrites Omenpaths printed names to oracle names, so event 75s
    # and card_images.json (keyed by oracle name) stay aligned.
    for deck in load_decks(conn, format_key, since=since, until=until):
        decks_by_event[deck.tournament_id].append(deck)

    for t in tournaments:
        decks = decks_by_event.get(t["id"], [])
        deck_arch = {}
        players = []
        for d in decks:
            slug = row_to_slug.get(d.archetype_id) if d.archetype_id else None
            deck_arch[d.id] = slug
            rec = records.get(d.id)
            info = infos.get(slug) if slug else None
            players.append(
                {
                    "decklist_id": d.id,
                    "player": d.player_name,
                    "standing": rec["standing"] if rec else d.standing,
                    "wins": rec["wins"] if rec else None,
                    "losses": rec["losses"] if rec else None,
                    "draws": rec["draws"] if rec else None,
                    "record": _record_label(
                        rec["wins"] if rec else None,
                        rec["losses"] if rec else None,
                        rec["draws"] if rec else None,
                    ),
                    "archetype_id": slug,
                    "archetype": info.name if info else "Unclassified",
                    "mainboard": _board(d.main, d.display),
                    "sideboard": _board(d.side, d.display),
                    "mainboard_count": sum(d.main.values()),
                    "sideboard_count": sum(d.side.values()),
                }
            )
        players.sort(
            key=lambda p: (
                p["standing"] is None,
                p["standing"] if p["standing"] is not None else 10**9,
                p["player"].casefold(),
            )
        )

        matches: list[MatchRow] = []
        pairing_rows: list[dict[str, Any]] = []
        pairing_note = None
        id_to_player = {p["decklist_id"]: p["player"] for p in players}
        if t["has_pairings"]:
            for row in conn.execute(
                "SELECT round_number, player_a_deck_id, player_b_deck_id, winner_deck_id, is_draw "
                "FROM matches WHERE tournament_id = ? ORDER BY id",
                (t["id"],),
            ):
                matches.append(MatchRow(row[1], row[2], row[3], bool(row[4])))
                pairing_rows.append(
                    {
                        "round": row[0],
                        "player_a": id_to_player.get(row[1]),
                        "player_b": id_to_player.get(row[2]),
                        "winner": id_to_player.get(row[3]) if row[3] else None,
                        "is_draw": bool(row[4]),
                    }
                )
        else:
            pairing_note = (
                "This event published decklists without round pairings, "
                "so no matchup matrix is shown."
            )

        matrix_arch = {did: (slug or "unclassified") for did, slug in deck_arch.items()}
        payload = compute_preset(
            preset=f"event-{t['id']}",
            format_key=format_key,
            decks=decks,
            deck_arch=matrix_arch,
            infos=infos,
            matches=matches,
            image_uris=image_uris,
            generated_at=generated_at,
            min_archetype_decks=1,
        )
        event_doc = {
            "id": t["id"],
            "name": t["name"],
            "source": t["source"],
            "date": t["date"],
            "player_count": t["player_count"],
            "has_pairings": bool(t["has_pairings"]),
            "uri": t["external_id"],
            "pairing_note": pairing_note,
            "match_count": len(matches),
            "pairings": pairing_rows,
            "players": players,
            "archetypes": payload["archetypes"] if t["has_pairings"] else [],
        }
        path = write_json(events_dir / f"{t['id']}.json", event_doc, compact=True)
        written.append(path)
        index_rows.append(
            {
                "id": t["id"],
                "name": t["name"],
                "source": t["source"],
                "date": t["date"],
                "player_count": t["player_count"],
                "has_pairings": bool(t["has_pairings"]),
                "deck_count": len(players),
                "uri": t["external_id"],
            }
        )

    index = {
        "format": format_key,
        "generated_at": generated_at,
        "window": {"since": since, "until": until, "days": days},
        "events": index_rows,
    }
    written.append(write_json(Path(out_dir) / "events.json", index, compact=True))
    written.append(
        write_appearances_from_dir(
            out_dir,
            format_key=format_key,
            generated_at=generated_at,
            window=index["window"],
        )
    )

    images = {
        r["name"]: r["image_uri"] or ""
        for r in conn.execute("SELECT name, image_uri FROM cards WHERE image_uri IS NOT NULL")
    }
    written.append(write_json(Path(out_dir) / "card_images.json", images, compact=True))
    from .weekly import write_weekly

    written.append(write_weekly(out_dir))
    return written
