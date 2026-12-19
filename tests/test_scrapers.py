import json
from datetime import date

import pytest

from ontheplay import cli, db
from ontheplay.ingest import ingest_directory
from ontheplay.scrapers import melee, mtgo, topdeck
from ontheplay.scrapers.common import (
    event_path,
    EventStats,
    KnownEvents,
    SourceBlocked,
    get,
    is_challenge,
    ordinal_place,
    parse_card_lines,
    write_event,
)
from ontheplay.scrapers.runner import default_since, ingest_scraped, run_scrapers

import scraper_data as sd


class Resp:
    def __init__(self, status=200, text="", payload=None):
        self.status_code, self.text, self._payload = status, text, payload

    def json(self):
        return self._payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise __import__("requests").HTTPError(str(self.status_code))


class FakeSession:
    """Routes GET/POST URLs to canned responses and records the calls."""

    def __init__(self, gets=None, posts=None):
        self.gets, self.posts, self.calls = gets or {}, posts or {}, []
        self.headers = {}

    def get(self, url, **kw):
        self.calls.append(("GET", url))
        if url in self.gets:
            return self.gets[url]
        return Resp(text="") if "/decklists/" in url else Resp(404)  # days with no events

    def post(self, url, data=None, json=None, headers=None, **kw):
        self.calls.append(("POST", url))
        for key, value in self.posts.items():
            if url.startswith(key) or key in url:
                return value(data) if callable(value) else value
        return Resp(404)


def collect():
    docs = []
    return docs, lambda src, doc, slug: docs.append((src, doc, slug))


# --- common --------------------------------------------------------------------

def test_blocked_responses_raise_source_blocked():
    for resp in (Resp(403, "x"), Resp(429, "x"), Resp(200, "<title>Just a moment...</title>")):
        with pytest.raises(SourceBlocked):
            get(FakeSession(gets={"u": resp}), "u")
    assert is_challenge("<html><title>Just a moment...</title>")


def test_small_helpers():
    assert ordinal_place(1) == "1st Place" and ordinal_place(12) == "12th Place" and ordinal_place(23) == "23rd Place"
    assert parse_card_lines(["4 Lightning Bolt", "", "x", "2x Island"]) == [
        {"Count": 4, "CardName": "Lightning Bolt"}, {"Count": 2, "CardName": "Island"}]


def test_known_events_match_by_id_or_date_and_name():
    known = KnownEvents([("MELEE", "https://melee.gg/Tournament/View/1", "2026-12-10", "Bristol  League")])
    assert known.has("MELEE", "https://melee.gg/Tournament/View/1", "2026-01-01", "other")
    assert known.has("MELEE", "https://other/uri", "2026-12-10", "bristol league")
    assert not known.has("MTGO", "https://melee.gg/Tournament/View/1", "2026-12-10", "Bristol League")
    assert not known.has("MELEE", "https://other/uri", "2026-12-11", "Bristol League")


# --- MTGO ----------------------------------------------------------------------

def test_mtgo_listing_and_embedded_json():
    events = mtgo.list_events(sd.MTGO_LISTING)
    assert [e[0] for e in events] == [
        "pauper-challenge-16-2026-11-0112859000", "pauper-league-2026-12-1711345",
        "pauper-challenge-32-2026-12-1812862637", "pauper-league-2026-12-1911345"]
    data = mtgo.extract_event_json(sd.mtgo_page(sd.mtgo_challenge_data()))
    assert data["event_id"] == "12862637"
    with pytest.raises(ValueError):
        mtgo.extract_event_json("<html></html>")


def test_mtgo_challenge_document():
    doc = mtgo.challenge_to_doc(sd.mtgo_challenge_data())
    assert doc["Tournament"] == {"Date": "2026-12-18", "Name": "Pauper Challenge 32",
                                 "Uri": "https://www.mtgo.com/decklist/pauper-challenge-32-2026-12-1812862637",
                                 "Formats": "Pauper"}
    assert [(r["RoundName"], len(r["Matches"])) for r in doc["Rounds"]] == [("Semifinals", 2), ("Final", 1)]
    assert doc["Rounds"][0]["Matches"][0] == {"Player1": "Ana", "Player2": "Cleo", "Result": "2-0-0"}
    ana = doc["Decks"][0]
    assert (ana["Player"], ana["Result"]) == ("Ana", "1st Place")
    assert ana["Mainboard"] == [{"Count": 4, "CardName": "Lightning Bolt"}, {"Count": 20, "CardName": "Mountain"}]
    assert ana["Sideboard"] == [{"Count": 3, "CardName": "Pyroblast"}]
    assert doc["Standings"][0] == {"Rank": 1, "Player": "Ana", "Wins": 6, "Losses": 1}


def test_mtgo_league_document_has_no_pairings():
    doc = mtgo.league_to_doc(sd.mtgo_league_data())
    assert doc["Rounds"] == [] and doc["Standings"] == []
    assert [d["Result"] for d in doc["Decks"]] == ["5-0", "5-0"]
    assert doc["Tournament"]["Uri"].endswith("pauper-league-2026-12-1711345")


def test_mtgo_throttled_listing_is_reported_as_blocked(monkeypatch):
    monkeypatch.setattr(mtgo, "REQUEST_GAP", 0)
    with pytest.raises(SourceBlocked):
        mtgo.scrape(FakeSession(), since=date(2026, 12, 17), known=KnownEvents(), emit=None,
                    stats=EventStats("MTGO"), today=date(2026, 12, 18))


def test_mtgo_event_fetch_retries_when_the_site_redirects_to_the_index(monkeypatch):
    monkeypatch.setattr(mtgo, "REQUEST_GAP", 0)
    uri = "https://www.mtgo.com/decklist/pauper-league-2026-12-1711345"
    replies = iter([Resp(text="<html>index page</html>"), Resp(text=sd.mtgo_page(sd.mtgo_league_data()))])

    class Flaky(FakeSession):
        def get(self, url, **kw):
            return next(replies)

    data = mtgo.fetch_event_json(Flaky(), uri, pause=0)
    assert data["site_name"] == "pauper-league-2026-12-1711345"
    with pytest.raises(ValueError):
        mtgo.fetch_event_json(FakeSession(gets={uri: Resp(text="<html></html>")}), uri, attempts=2, pause=0)


def test_mtgo_scrape_skips_known_todays_league_and_other_formats(monkeypatch):
    pages = {
        mtgo.LIST_URL.format(year=2026, month=12, day=18): Resp(text=sd.MTGO_LISTING),
        f"{mtgo.BASE}/decklist/pauper-challenge-32-2026-12-1812862637": Resp(text=sd.mtgo_page(sd.mtgo_challenge_data())),
        f"{mtgo.BASE}/decklist/pauper-league-2026-12-1711345": Resp(text=sd.mtgo_page(sd.mtgo_league_data())),
    }
    monkeypatch.setattr(mtgo, "REQUEST_GAP", 0)
    session = FakeSession(gets=pages)
    docs, emit = collect()
    stats = EventStats("MTGO")
    known = KnownEvents([("MTGO", f"{mtgo.BASE}/decklist/pauper-league-2026-12-1711345", "2026-12-17", "x")])
    mtgo.scrape(session, since=date(2026, 12, 1), known=known, emit=emit, stats=stats, today=date(2026, 12, 19))
    assert [d[2] for d in docs] == ["pauper-challenge-32-2026-12-1812862637"]
    assert stats.events_skipped_known == 1
    assert not any("12-1911345" in url for _, url in session.calls)  # today's league never fetched
    assert not any("modern" in url for _, url in session.calls)


# --- Melee ---------------------------------------------------------------------

def test_melee_page_parsing():
    assert melee.parse_rounds(sd.MELEE_VIEW) == [("11", "Round 1"), ("12", "Round 2")]
    assert melee.decklists_enabled(sd.MELEE_VIEW)
    assert not melee.decklists_enabled('<input name="DecklistEnabled" type="hidden" value="false" />')
    main, side = melee.parse_deck_text("MainDeck&#xA;4 Lightning Bolt&#xA;20 Mountain&#xA;&#xA;Sideboard&#xA;3 Pyroblast")
    assert main == [{"Count": 4, "CardName": "Lightning Bolt"}, {"Count": 20, "CardName": "Mountain"}]
    assert side == [{"Count": 3, "CardName": "Pyroblast"}]


def test_melee_rounds_skip_byes_and_unplayed_matches_and_keep_draws():
    rounds = melee.matches_to_rounds(
        [("11", "Round 1"), ("12", "Round 2")], {"11": sd.MELEE_ROUND_1, "12": sd.MELEE_ROUND_2})
    assert rounds == [
        {"RoundName": "Round 1", "Matches": [
            {"Player1": "Ana", "Player2": "Bruno", "Result": "2-1-0"},
            {"Player1": "Cleo", "Player2": "NoDeck", "Result": "1-1-1"}]},
        {"RoundName": "Round 2", "Matches": [{"Player1": "Ana", "Player2": "Cleo", "Result": "2-0-0"}]},
    ]


def melee_routes(enabled=True):
    view = sd.MELEE_VIEW if enabled else sd.MELEE_VIEW.replace('value="true"', 'value="false"')
    gets = {f"{melee.BASE}/Tournament/View/523965": Resp(text=view)}
    for g in (sd.G1, sd.G2, sd.G3):
        gets[f"{melee.BASE}/Decklist/View/{g}"] = Resp(text=sd.DECK_PAGE)
    posts = {
        "/Standing/GetRoundStandings": lambda body: Resp(payload={
            "recordsTotal": 4 if "roundId=12" in body else 0, "data": sd.MELEE_STANDINGS if "roundId=12" in body else []}),
        "/Match/GetRoundMatches/11": Resp(payload={"recordsTotal": 3, "data": sd.MELEE_ROUND_1}),
        "/Match/GetRoundMatches/12": Resp(payload={"recordsTotal": 2, "data": sd.MELEE_ROUND_2}),
        "/Tournament/SearchResults": Resp(payload=[sd.MELEE_EVENT, dict(sd.MELEE_EVENT, id=1, status="In Progress"),
                                                    dict(sd.MELEE_EVENT, id=2, startDate="2026-10-01T10:00:00Z")]),
    }
    return FakeSession(gets=gets, posts=posts)


def test_melee_scrape_builds_decks_pairings_and_standings():
    docs, emit = collect()
    stats = EventStats("MELEE")
    melee.scrape(melee_routes(), since=date(2026, 12, 1), known=KnownEvents(), emit=emit, stats=stats, workers=1)
    assert len(docs) == 1 and stats.events_seen == 1  # in-progress and out-of-window events ignored
    src, doc, slug = docs[0]
    assert src == "MELEE" and slug == "523965-2026-12-10"
    assert doc["Tournament"]["Uri"] == "https://melee.gg/Tournament/View/523965"
    assert [d["Player"] for d in doc["Decks"]] == ["Ana", "Bruno", "Cleo"]  # NoDeck has no list
    assert doc["Decks"][0]["AnchorUri"] == f"https://melee.gg/Decklist/View/{sd.G1}"
    assert doc["Decks"][0]["Result"] == "1st Place" and doc["Decks"][0]["Sideboard"][0]["Count"] == 3
    assert sum(len(r["Matches"]) for r in doc["Rounds"]) == 3
    assert doc["Standings"][1] == {"Rank": 2, "Player": "Bruno", "Points": 6, "Wins": 1, "Losses": 1, "Draws": 0}


def test_melee_event_without_published_lists_is_skipped_and_known_events_are_not_fetched():
    docs, emit = collect()
    stats = EventStats("MELEE")
    melee.scrape(melee_routes(enabled=False), since=None, known=KnownEvents(), emit=emit, stats=stats, workers=1)
    assert not docs and stats.events_skipped_no_lists >= 1
    session = melee_routes()
    stats = EventStats("MELEE")
    known = KnownEvents([("MELEE", "https://melee.gg/Tournament/View/523965", "2026-12-10", "x")])
    melee.scrape(session, since=date(2026, 12, 1), known=known, emit=collect()[1], stats=stats)
    assert stats.events_skipped_known == 1
    assert not any("/Tournament/View/" in url for _, url in session.calls)


def test_melee_block_is_reported_not_raised(tmp_path):
    session = FakeSession(posts={"/Tournament/SearchResults": Resp(403)})
    conn = db.connect(":memory:")
    from ontheplay.formats import get_format
    results = run_scrapers(conn, get_format("pauper"), sources=["melee"], since=date(2026, 12, 1),
                           out_dir=tmp_path, session=session, log=lambda m: None)
    assert results["melee"].blocked and "403" in results["melee"].blocked


# --- TopDeck -------------------------------------------------------------------

def test_topdeck_decklist_text_formats():
    main, side = topdeck.parse_decklist_text("~~Mainboard~~\n4 Lightning Bolt\n~~Sideboard~~\n3 Pyroblast")
    assert main == [{"Count": 4, "CardName": "Lightning Bolt"}] and side == [{"Count": 3, "CardName": "Pyroblast"}]
    assert topdeck.parse_decklist_text("4 Island\n2 Swamp")[0][0]["CardName"] == "Island"
    assert topdeck.parse_decklist_text("https://moxfield.com/decks/x") == ([], [])
    assert topdeck.parse_decklist_text(None) == ([], [])


def test_topdeck_event_document():
    doc = topdeck.event_to_doc(sd.topdeck_event())
    assert [d["Player"] for d in doc["Decks"]] == ["Ana"]  # URL and missing lists are not decks
    assert doc["Tournament"]["Uri"] == "https://topdeck.gg/event/abc123"
    assert doc["Rounds"][0]["Matches"] == [
        {"Player1": "Ana", "Player2": "Bruno", "Result": "2-1-0"},
        {"Player1": "Cleo", "Player2": "Dan", "Result": "0-0-1"}]
    assert topdeck.event_to_doc(dict(sd.topdeck_event(), standings=[])) is None


def test_topdeck_needs_a_key_and_reports_auth_failures(monkeypatch):
    monkeypatch.delenv(topdeck.API_KEY_ENV, raising=False)
    with pytest.raises(topdeck.NotConfigured):
        topdeck.scrape(None, since=None, known=KnownEvents(), emit=None, stats=EventStats("TOPDECK"))
    monkeypatch.setenv(topdeck.API_KEY_ENV, "k")
    with pytest.raises(SourceBlocked):
        topdeck.scrape(FakeSession(posts={"/api/v2/tournaments": Resp(401)}), since=date(2026, 12, 1),
                       known=KnownEvents(), emit=None, stats=EventStats("TOPDECK"))
    docs, emit = collect()
    session = FakeSession(posts={"/api/v2/tournaments": Resp(payload=[sd.topdeck_event()])})
    topdeck.scrape(session, since=date(2026, 12, 1), known=KnownEvents(), emit=emit, stats=EventStats("TOPDECK"))
    assert docs[0][0] == "TOPDECK"


# --- Writing, dedup and ingest -------------------------------------------------

def test_events_are_written_in_cache_layout_and_never_as_html(tmp_path):
    doc = mtgo.challenge_to_doc(sd.mtgo_challenge_data())
    path = write_event(tmp_path, "MTGO", doc, "pauper-challenge-32")
    assert path == event_path(tmp_path, "MTGO", "2026-12-18", "pauper-challenge-32")
    assert "Tournaments/MTGO/2026/12/18/" in path.as_posix()
    assert json.loads(path.read_text())["Tournament"]["Name"] == "Pauper Challenge 32"
    assert {p.suffix for p in tmp_path.rglob("*") if p.is_file()} == {".json"}


@pytest.fixture
def seeded_conn(seeded):
    return seeded


def test_scraped_events_ingest_with_pairings_flags_and_skip_existing(seeded_conn, pauper, tmp_path):
    write_event(tmp_path, "MTGO", mtgo.challenge_to_doc(sd.mtgo_challenge_data()), "challenge")
    write_event(tmp_path, "MTGO", mtgo.league_to_doc(sd.mtgo_league_data()), "league")
    stats = ingest_scraped(seeded_conn, pauper, tmp_path, date(2026, 12, 1))
    assert stats.tournaments_ingested == 2
    flags = dict(seeded_conn.execute("SELECT name, has_pairings FROM tournaments").fetchall())
    assert flags == {"Pauper Challenge 32": 1, "Pauper League": 0}  # league never has pairings
    assert seeded_conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0] == 3
    # a second pass, and a same-name/date event under another URI, are skipped, not replaced
    clone = mtgo.challenge_to_doc(sd.mtgo_challenge_data())
    clone["Tournament"]["Uri"] = "https://www.mtgo.com/decklist/other-slug"
    write_event(tmp_path, "MTGO", clone, "clone")
    again = ingest_scraped(seeded_conn, pauper, tmp_path, date(2026, 12, 1))
    assert again.tournaments_ingested == 0 and again.tournaments_already_present == 3
    assert seeded_conn.execute("SELECT COUNT(*) FROM tournaments").fetchone()[0] == 2


def test_cache_events_are_not_replaced_by_a_scrape(seeded_conn, pauper, tmp_path):
    from conftest import CACHE_FIXTURE

    ingest_directory(seeded_conn, CACHE_FIXTURE, pauper)
    before = seeded_conn.execute("SELECT COUNT(*) FROM decklists").fetchone()[0]
    doc = mtgo.challenge_to_doc(sd.mtgo_challenge_data())
    doc["Tournament"]["Name"], doc["Tournament"]["Date"] = "Pauper Challenge 4", "2026-11-12"
    doc["Tournament"]["Uri"] = "https://www.mtgo.com/decklist/pauper-challenge-4-2026-11-12-scraped"
    write_event(tmp_path, "MTGO", doc, "dupe")
    stats = ingest_scraped(seeded_conn, pauper, tmp_path, date(2026, 11, 1))
    assert stats.tournaments_already_present == 1
    assert seeded_conn.execute("SELECT COUNT(*) FROM decklists").fetchone()[0] == before


def test_run_scrapers_skips_stored_events_before_fetching(seeded_conn, pauper, tmp_path, monkeypatch):
    monkeypatch.setattr(mtgo, "REQUEST_GAP", 0)
    uri = f"{mtgo.BASE}/decklist/pauper-challenge-32-2026-12-1812862637"
    seeded_conn.execute(
        "INSERT INTO tournaments (external_id, name, format, source, date, player_count, has_pairings) "
        "VALUES (?, 'Pauper Challenge 32', 'pauper', 'MTGO', '2026-12-18', 32, 1)", (uri,))
    listing = '<a href="/decklist/pauper-challenge-32-2026-12-1812862637">x</a>'
    day = mtgo.LIST_URL.format(year=2026, month=12, day=18)
    session = FakeSession(gets={day: Resp(text=listing)})
    results = run_scrapers(seeded_conn, pauper, sources=["mtgo"], since=date(2026, 12, 18),
                           out_dir=tmp_path, session=session, log=lambda m: None)
    assert results["mtgo"].events_skipped_known == 1 and results["mtgo"].events_written == 0
    assert not any("/decklist/" in u for _, u in session.calls)  # the stored event is never fetched


def test_default_since_overlaps_the_newest_stored_event(seeded_conn):
    assert default_since(seeded_conn, "pauper", today=date(2026, 12, 19)) == date(2026, 12, 5)
    seeded_conn.execute(
        "INSERT INTO tournaments (external_id, name, format, source, date) VALUES ('u', 'n', 'pauper', 'MTGO', '2026-11-29')")
    assert default_since(seeded_conn, "pauper") == date(2026, 11, 26)


def test_cli_scrape_without_topdeck_key_is_a_skip_not_a_failure(tmp_path, monkeypatch, capsys):
    monkeypatch.delenv(topdeck.API_KEY_ENV, raising=False)
    code = cli.main(["--db", str(tmp_path / "x.sqlite"), "scrape", "--sources", "topdeck",
                     "--since", "2026-12-01", "--out-dir", str(tmp_path / "direct")])
    out = capsys.readouterr().out
    assert code == 0 and "topdeck: skipped" in out and "newest stored event: None" in out
    assert cli.main(["--db", str(tmp_path / "x.sqlite"), "scrape", "--sources", "nope"]) == 2


def test_scraped_files_make_a_rerun_skip_the_fetch_but_still_ingest(seeded_conn, pauper, tmp_path, monkeypatch):
    from ontheplay.scrapers.common import prune_directory

    monkeypatch.setattr(mtgo, "REQUEST_GAP", 0)
    day = mtgo.LIST_URL.format(year=2026, month=12, day=18)
    pages = {day: Resp(text='<a href="/decklist/pauper-challenge-32-2026-12-1812862637">x</a>'),
             f"{mtgo.BASE}/decklist/pauper-challenge-32-2026-12-1812862637": Resp(text=sd.mtgo_page(sd.mtgo_challenge_data()))}
    first = FakeSession(gets=pages)
    run_scrapers(seeded_conn, pauper, sources=["mtgo"], since=date(2026, 12, 18), out_dir=tmp_path,
                 session=first, log=lambda m: None)
    assert any("/decklist/" in u for _, u in first.calls)
    second = FakeSession(gets=pages)
    results = run_scrapers(seeded_conn, pauper, sources=["mtgo"], since=date(2026, 12, 18), out_dir=tmp_path,
                           session=second, log=lambda m: None)
    assert results["mtgo"].events_skipped_known == 1 and not any("/decklist/" in u for _, u in second.calls)
    assert ingest_scraped(seeded_conn, pauper, tmp_path, date(2026, 12, 1)).tournaments_ingested == 1
    assert prune_directory(tmp_path, 30, today=date(2027, 3, 1)) == 1  # folder date 2026-12-18 is stale
    assert not list(tmp_path.rglob("*.json"))
