"""MTGO decklist pages (public). Challenges have lists plus top-cut pairings; leagues
have 5-0 lists only and never pairings."""

from __future__ import annotations

import json
import re
import time
from datetime import date, timedelta
from typing import Any

import requests

from .common import (
    EventStats,
    ordinal_place,
    in_window,
    get,
    new_session,
    SourceBlocked,
)

BASE = "https://www.mtgo.com"
LIST_URL = f"{BASE}/decklists/{{year}}/{{month:02d}}/{{day:02d}}"  # one page per day
REQUEST_GAP = 1.0
ROUND_NAMES = ["Final", "Semifinals", "Quarterfinals", "Eighth-finals", "16th-finals",
               "32nd-finals", "64th-finals"]
_SLUG = re.compile(r'href="/decklist/(pauper[a-z0-9-]*-(\d{4})-(\d{2})-(\d{2})\d*)"')


def list_events(html: str) -> list[tuple[str, str]]:
    """(site_name, YYYY-MM-DD) for every Pauper event linked from a day's decklists page."""
    seen: dict[str, str] = {}
    for m in _SLUG.finditer(html):
        seen.setdefault(m.group(1), f"{m.group(2)}-{m.group(3)}-{m.group(4)}")
    return sorted(seen.items(), key=lambda kv: kv[1])


def extract_event_json(html: str) -> dict[str, Any]:
    marker = "window.MTGO.decklists.data = "
    i = html.find(marker)
    if i < 0:
        raise ValueError("no embedded decklist data")
    data, _ = json.JSONDecoder().raw_decode(html[i + len(marker):])
    return data


def fetch_event_json(session: requests.Session, uri: str, *, attempts: int = 4, pause: float = 4.0):
    """Fetch an event page and return its embedded data.

    Under load MTGO answers an event URL with a redirect to the decklists index (no
    data); pausing and retrying gets the real page. Requests are also spaced out.
    """
    last: Exception | None = None
    for attempt in range(attempts):
        time.sleep(pause * attempt + REQUEST_GAP)
        try:
            return extract_event_json(get(session, uri).text)
        except ValueError as exc:
            last = exc
    raise last or ValueError("no embedded decklist data")


def _cards(entries: list[dict]) -> list[dict[str, Any]]:
    totals: dict[str, int] = {}
    for e in entries or []:
        name = (e.get("card_attributes") or {}).get("card_name")
        if name:
            totals[name] = totals.get(name, 0) + int(e.get("qty") or 0)
    return [{"Count": q, "CardName": n} for n, q in totals.items() if q > 0]


def league_to_doc(data: dict[str, Any]) -> dict[str, Any]:
    site = data["site_name"]
    uri = f"{BASE}/decklist/{site}"
    day = data["publish_date"][:10]
    decks = []
    for d in data.get("decklists") or []:
        wins = d.get("wins") or {}
        record = f"{wins.get('wins', 5)}-{wins.get('losses', 0)}"
        decks.append(
            {
                "Date": f"{day}T00:00:00+00:00",
                "Player": d["player"],
                "Result": record,
                "AnchorUri": f"{uri}#deck_{d['player']}",
                "Mainboard": _cards(d.get("main_deck")),
                "Sideboard": _cards(d.get("sideboard_deck")),
            }
        )
    return {
        "Tournament": {"Date": day, "Name": data.get("name") or "Pauper League", "Uri": uri,
                       "Formats": "Pauper"},
        "Decks": decks, "Rounds": [], "Standings": [],
    }


def challenge_to_doc(data: dict[str, Any]) -> dict[str, Any]:
    site = data["site_name"]
    uri = f"{BASE}/decklist/{site}"
    day = data["starttime"][:10]
    names = {str(s["loginid"]): s["login_name"] for s in data.get("standings") or []}
    rank = {str(s["loginid"]): int(s["rank"]) for s in data.get("standings") or []}
    record = {str(w["loginid"]): (int(w["wins"]), int(w["losses"])) for w in data.get("winloss") or []}

    decks, standings = [], []
    for d in data.get("decklists") or []:
        lid = str(d["loginid"])
        place = rank.get(lid)
        decks.append(
            {
                "Date": f"{data['starttime'][:10]}T{data['starttime'][11:19]}+00:00",
                "Player": d["player"],
                "Result": ordinal_place(place) if place else None,
                "AnchorUri": f"{uri}#deck_{d['player']}",
                "Mainboard": _cards(d.get("main_deck")),
                "Sideboard": _cards(d.get("sideboard_deck")),
            }
        )
    for lid, place in sorted(rank.items(), key=lambda kv: kv[1]):
        wins, losses = record.get(lid, (None, None))
        standings.append({"Rank": place, "Player": names[lid], "Wins": wins, "Losses": losses})

    rounds = []
    brackets = sorted(data.get("brackets") or [], key=lambda b: -int(b["index"]))
    for b in brackets:
        idx = int(b["index"])
        matches = []
        for m in b.get("matches") or []:
            players = m.get("players") or []
            if len(players) != 2:
                continue
            p1, p2 = players
            matches.append({"Player1": p1["player"], "Player2": p2["player"],
                            "Result": f"{int(p1['wins'])}-{int(p2['wins'])}-0"})
        rounds.append({"RoundName": ROUND_NAMES[idx] if idx < len(ROUND_NAMES) else f"Round {idx}",
                       "Matches": matches})
    return {
        "Tournament": {"Date": day, "Name": data.get("description") or site, "Uri": uri,
                       "Formats": "Pauper"},
        "Decks": decks, "Rounds": rounds, "Standings": standings,
    }


def scrape(
    session: requests.Session | None,
    *,
    since: date | None,
    known: "KnownEvents",
    emit,
    stats: EventStats,
    today: date | None = None,
) -> None:
    """Fetch every new Pauper challenge/league page and pass its document to `emit`."""
    http = session or new_session()
    today = today or date.today()
    first = since or today - timedelta(days=14)
    found: dict[str, str] = {}
    any_links = False
    for offset in range((today - first).days + 1):
        d = first + timedelta(days=offset)
        time.sleep(REQUEST_GAP)
        page = get(http, LIST_URL.format(year=d.year, month=d.month, day=d.day)).text
        any_links = any_links or "/decklist/" in page
        found.update(list_events(page))
    if not any_links:
        # A day page with no events at all for any format means MTGO is throttling this client.
        raise SourceBlocked("MTGO returned empty decklist indexes for every day (throttled)")
    for site, day in sorted(found.items(), key=lambda kv: kv[1]):
        if not in_window(day, since):
            continue
        stats.events_seen += 1
        uri = f"{BASE}/decklist/{site}"
        is_league = "league" in site
        if is_league and date.fromisoformat(day) >= today:
            continue  # today's league page is still filling up
        name = "Pauper League" if is_league else site
        if known.has("MTGO", uri, day, name):
            stats.events_skipped_known += 1
            continue
        try:
            data = fetch_event_json(http, uri)
        except SourceBlocked:
            raise
        except (requests.RequestException, ValueError) as exc:
            stats.errors.append(f"{site}: {exc}")
            continue
        doc = league_to_doc(data) if is_league else challenge_to_doc(data)
        if known.has("MTGO", uri, doc["Tournament"]["Date"], doc["Tournament"]["Name"]):
            stats.events_skipped_known += 1
            continue
        if not doc["Decks"]:
            stats.events_skipped_no_lists += 1
            continue
        emit("MTGO", doc, site)
