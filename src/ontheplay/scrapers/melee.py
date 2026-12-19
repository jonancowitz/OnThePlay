"""Melee.gg: recent Pauper events with full decklists and round pairings.

Uses the same public JSON endpoints the site's own pages call (tournament search,
round matches, round standings) plus the decklist page's plain-text deck. A browser
User-Agent is required; a plain client gets 403.
"""

from __future__ import annotations

import html as htmllib
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from typing import Any

import requests

from .common import (
    EventStats,
    SourceBlocked,
    get,
    in_window,
    new_session,
    ordinal_place,
    parse_card_lines,
)

BASE = "https://melee.gg"
AJAX = {"X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"}
PAGE = 500
STANDINGS_COLUMNS = (
    "columns[0][data]=Rank&columns[0][name]=Rank&columns[0][searchable]=true"
    "&columns[0][orderable]=true&order[0][column]=0&order[0][dir]=asc"
)
_ROUND = re.compile(r'data-id="(\d+)" data-name="([^"]*)" data-is-completed="True"')
_DECK_TEXT = re.compile(r'<pre class="d-none" id="decklist-text">(.*?)</pre>', re.S)
_RECORD = re.compile(r"^(\d+)-(\d+)(?:-(\d+))?$")


def post(session: requests.Session, url: str, body: str) -> dict[str, Any] | list:
    for attempt in range(3):
        resp = session.post(url, data=body, headers=AJAX, timeout=30)
        if resp.status_code in (403, 429):
            raise SourceBlocked(f"{resp.status_code} from {url}")
        if resp.status_code == 200:
            return resp.json()
    resp.raise_for_status()
    return {}


def search_events(session: requests.Session, window: str = "LastMonth") -> list[dict[str, Any]]:
    url = f"{BASE}/Tournament/SearchResults?timeZoneId=UTC&formats=Pauper&date={window}"
    return post(session, url, "draw=1&start=0&length=1000")  # type: ignore[return-value]


def parse_rounds(view_html: str) -> list[tuple[str, str]]:
    """Completed (round id, name) pairs in page order, de-duplicated."""
    return list(dict.fromkeys(_ROUND.findall(view_html)))


def decklists_enabled(view_html: str) -> bool:
    m = re.search(r'name="DecklistEnabled"[^>]*value="(\w+)"', view_html)
    return bool(m and m.group(1).lower() == "true")


def _paged(session: requests.Session, url: str, extra: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    start = 0
    while True:
        page = post(session, url, f"draw=1&start={start}&length={PAGE}{extra}")
        data = page.get("data") or []
        rows += data
        start += PAGE
        if start >= int(page.get("recordsTotal") or 0) or not data:
            return rows


def round_matches(session: requests.Session, round_id: str) -> list[dict[str, Any]]:
    return _paged(session, f"{BASE}/Match/GetRoundMatches/{round_id}", "")


def round_standings(session: requests.Session, round_id: str) -> list[dict[str, Any]]:
    return _paged(session, f"{BASE}/Standing/GetRoundStandings",
                  f"&{STANDINGS_COLUMNS}&roundId={round_id}")


def parse_deck_text(text: str) -> tuple[list[dict], list[dict]]:
    """Main/side card lists from a Melee `decklist-text` block."""
    main: list[str] = []
    side: list[str] = []
    target = main
    for line in htmllib.unescape(text).splitlines():
        label = line.strip().lower()
        if label in ("maindeck", "mainboard", "main deck", "deck"):
            target = main
        elif label in ("sideboard", "side"):
            target = side
        elif label in ("commander", "companion"):
            target = main
        else:
            target.append(line)
    return parse_card_lines(main), parse_card_lines(side)


def fetch_deck(session: requests.Session, guid: str) -> tuple[list[dict], list[dict]] | None:
    resp = get(session, f"{BASE}/Decklist/View/{guid}")
    m = _DECK_TEXT.search(resp.text)
    if not m:
        return None
    main, side = parse_deck_text(m.group(1))
    return (main, side) if main else None


def _player_name(team: dict[str, Any]) -> str | None:
    players = (team or {}).get("Players") or []
    return players[0].get("DisplayName") if players else None


def _pauper_decklist(entries: list[dict[str, Any]]) -> dict[str, Any] | None:
    for e in entries or []:
        if (e.get("Format") or "").lower() == "pauper":
            return e
    return (entries or [None])[0]


def matches_to_rounds(
    rounds: list[tuple[str, str]], matches_by_round: dict[str, list[dict[str, Any]]]
) -> list[dict[str, Any]]:
    out = []
    for round_id, name in rounds:
        matches = []
        for m in matches_by_round.get(round_id, []):
            comps = m.get("Competitors") or []
            if len(comps) != 2 or not m.get("HasResult"):
                continue
            a, b = comps
            pa, pb = _player_name(a.get("Team")), _player_name(b.get("Team"))
            if not pa or not pb:
                continue
            draws = int(m.get("GameDraws") or 0)
            matches.append({"Player1": pa, "Player2": pb,
                            "Result": f"{int(a.get('GameWins') or 0)}-{int(b.get('GameWins') or 0)}-{draws}"})
        out.append({"RoundName": name, "Matches": matches})
    return [r for r in out if r["Matches"]]


def build_doc(
    event: dict[str, Any],
    standings: list[dict[str, Any]],
    decks: dict[str, tuple[list[dict], list[dict]]],
    rounds: list[dict[str, Any]],
) -> dict[str, Any]:
    day = event["startDate"][:10]
    uri = f"{BASE}/Tournament/View/{event['id']}"
    deck_rows, standing_rows = [], []
    for row in standings:
        player = _player_name(row.get("Team"))
        if not player:
            continue
        rec = _RECORD.match(row.get("MatchRecord") or "")
        rank = int(row["Rank"]) if row.get("Rank") else None
        standing_rows.append({
            "Rank": rank, "Player": player, "Points": row.get("Points"),
            "Wins": int(rec.group(1)) if rec else None,
            "Losses": int(rec.group(2)) if rec else None,
            "Draws": int(rec.group(3) or 0) if rec else None,
        })
        entry = _pauper_decklist(row.get("Decklists"))
        if not entry or entry["DecklistId"] not in decks:
            continue
        main, side = decks[entry["DecklistId"]]
        deck_rows.append({
            "Date": event["startDate"], "Player": player,
            "Result": ordinal_place(rank) if rank else None,
            "AnchorUri": f"{BASE}/Decklist/View/{entry['DecklistId']}",
            "Mainboard": main, "Sideboard": side,
        })
    return {
        "Tournament": {"Date": event["startDate"], "Name": event["name"].strip(), "Uri": uri,
                       "Formats": "Pauper"},
        "Decks": deck_rows, "Rounds": rounds, "Standings": standing_rows,
    }


def scrape(
    session: requests.Session | None,
    *,
    since: date | None,
    known,
    emit,
    stats: EventStats,
    workers: int = 4,
) -> None:
    http = session or new_session()
    events = search_events(http)
    for event in sorted(events, key=lambda e: e["startDate"]):
        day = event["startDate"][:10]
        if event.get("status") != "Ended" or not in_window(day, since):
            continue
        stats.events_seen += 1
        uri = f"{BASE}/Tournament/View/{event['id']}"
        if known.has("MELEE", uri, day, event["name"]):
            stats.events_skipped_known += 1
            continue
        try:
            doc = _scrape_event(http, event, workers)
        except SourceBlocked:
            raise
        except (requests.RequestException, ValueError, KeyError) as exc:
            stats.errors.append(f"melee {event['id']}: {exc}")
            continue
        if not doc or not doc["Decks"]:
            stats.events_skipped_no_lists += 1
            continue
        emit("MELEE", doc, f"{event['id']}-{day}")


def _scrape_event(http: requests.Session, event: dict[str, Any], workers: int) -> dict[str, Any] | None:
    view = get(http, f"{BASE}/Tournament/View/{event['id']}").text
    if not decklists_enabled(view):
        return None
    rounds = parse_rounds(view)
    if not rounds:
        return None

    standings: list[dict[str, Any]] = []
    for round_id, _ in reversed(rounds):
        standings = round_standings(http, round_id)
        if standings:
            break
    guids = []
    for row in standings:
        entry = _pauper_decklist(row.get("Decklists"))
        if entry:
            guids.append(entry["DecklistId"])
    if not guids:
        return None

    def load(guid: str):
        deck = fetch_deck(http, guid)
        return guid, deck

    decks = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for guid, deck in pool.map(load, guids):
            if deck:
                decks[guid] = deck
    matches = {rid: round_matches(http, rid) for rid, _ in rounds}
    return build_doc(event, standings, decks, matches_to_rounds(rounds, matches))
