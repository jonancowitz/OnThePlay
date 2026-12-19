"""TopDeck.gg Pauper events.

TopDeck's event, bracket and deck pages sit behind a Cloudflare challenge, so a plain
HTTP client gets 403 "Just a moment..." and there is no public page to read. The free
documented API (https://topdeck.gg/docs/tournaments-v2, key from its developer portal)
returns standings, decklists and pairings in one call. This adapter uses it when
`TOPDECK_API_KEY` is set and is skipped otherwise, so it can be run locally with a
free key. Data from TopDeck must be credited: "Data provided by TopDeck.gg".
"""

from __future__ import annotations

import os
import re
import time
from datetime import date, datetime, timezone
from typing import Any

import requests

from .common import EventStats, SourceBlocked, new_session, ordinal_place, parse_card_lines

API_URL = "https://topdeck.gg/api/v2/tournaments"
API_KEY_ENV = "TOPDECK_API_KEY"


class NotConfigured(Exception):
    """TOPDECK_API_KEY is not set."""


def parse_decklist_text(text: str | None) -> tuple[list[dict], list[dict]]:
    """Split a TopDeck decklist export into (mainboard, sideboard).

    Sections are marked with `~~Mainboard~~` / `~~Sideboard~~` (other markers such as
    Commanders count as mainboard). A bare list with no markers is all mainboard, and
    a URL or empty value yields nothing.
    """
    if not text or text.strip().lower().startswith(("http://", "https://")):
        return [], []
    main: list[str] = []
    side: list[str] = []
    target = main
    for line in text.splitlines():
        marker = re.match(r"^\s*~~\s*(.+?)\s*~~\s*$", line)
        if marker:
            target = side if "side" in marker.group(1).lower() else main
        elif re.match(r"^\s*sideboard\s*:?\s*$", line, re.I):
            target = side
        else:
            target.append(line)
    return parse_card_lines(main), parse_card_lines(side)


def event_to_doc(event: dict[str, Any]) -> dict[str, Any] | None:
    start = datetime.fromtimestamp(int(event["startDate"]), tz=timezone.utc)
    uri = f"https://topdeck.gg/event/{event['TID']}"
    decks, standings = [], []
    for idx, row in enumerate(event.get("standings") or [], start=1):
        name = row.get("name")
        if not name:
            continue
        rank = int(row.get("standing") or idx)
        standings.append({"Rank": rank, "Player": name, "Wins": row.get("wins"),
                          "Losses": row.get("losses"), "Draws": row.get("draws")})
        main, side = parse_decklist_text(row.get("decklist"))
        if main:
            decks.append({"Date": start.isoformat(), "Player": name, "Result": ordinal_place(rank),
                          "AnchorUri": uri, "Mainboard": main, "Sideboard": side})
    rounds = []
    for rnd in event.get("rounds") or []:
        matches = []
        for table in rnd.get("tables") or []:
            players = table.get("players") or []
            if len(players) != 2 or table.get("status") not in (None, "Completed"):
                continue
            p1, p2 = players[0]["name"], players[1]["name"]
            winner = table.get("winner")
            wg, lg = table.get("winner_games"), table.get("loser_games")
            if winner == "Draw":
                score = f"{lg or 0}-{lg or 0}-{table.get('draw_games') or 1}"
            elif winner in (p1, p2) and wg is not None and lg is not None:
                score = f"{wg}-{lg}-0" if winner == p1 else f"{lg}-{wg}-0"
            elif winner in (p1, p2):
                score = "1-0-0" if winner == p1 else "0-1-0"
            else:
                continue
            matches.append({"Player1": p1, "Player2": p2, "Result": score})
        if matches:
            rounds.append({"RoundName": str(rnd.get("round")), "Matches": matches})
    if not decks:
        return None
    return {
        "Tournament": {"Date": start.isoformat(), "Name": event.get("tournamentName") or event["TID"],
                       "Uri": uri, "Formats": "Pauper"},
        "Decks": decks, "Rounds": rounds, "Standings": standings,
    }


def fetch_events(session: requests.Session, api_key: str, since: date) -> list[dict[str, Any]]:
    start = int(datetime(since.year, since.month, since.day, tzinfo=timezone.utc).timestamp())
    body = {
        "game": "Magic: The Gathering", "format": "Pauper", "start": start,
        "columns": ["name", "id", "decklist", "wins", "draws", "losses"], "rounds": True,
    }
    for attempt in range(3):
        resp = session.post(API_URL, json=body, headers={"Authorization": api_key}, timeout=120)
        if resp.status_code in (401, 403):
            raise SourceBlocked(f"{resp.status_code} from TopDeck API (check {API_KEY_ENV})")
        if resp.status_code == 429:
            time.sleep(15 * (attempt + 1))
            continue
        resp.raise_for_status()
        return resp.json()
    raise SourceBlocked("429 from TopDeck API")


def scrape(session, *, since: date | None, known, emit, stats: EventStats) -> None:
    api_key = os.environ.get(API_KEY_ENV)
    if not api_key:
        raise NotConfigured(
            f"set {API_KEY_ENV} (free key from the TopDeck.gg developer portal); event pages are "
            "behind a Cloudflare challenge and cannot be read without one"
        )
    http = session or new_session()
    for event in fetch_events(http, api_key, since or date.today()):
        stats.events_seen += 1
        day = datetime.fromtimestamp(int(event["startDate"]), tz=timezone.utc).date().isoformat()
        uri = f"https://topdeck.gg/event/{event['TID']}"
        if known.has("TOPDECK", uri, day, event.get("tournamentName") or ""):
            stats.events_skipped_known += 1
            continue
        doc = event_to_doc(event)
        if not doc:
            stats.events_skipped_no_lists += 1
            continue
        emit("TOPDECK", doc, event["TID"])
