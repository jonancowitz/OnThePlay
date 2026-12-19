import sqlite3
from datetime import date

import pytest

from ontheplay.ingest import ingest_directory, path_date

from conftest import CACHE_FIXTURE


@pytest.fixture
def ingested(seeded, pauper):
    stats = ingest_directory(seeded, CACHE_FIXTURE, pauper)
    return seeded, stats


def one(conn, sql, *args):
    return conn.execute(sql, args).fetchone()[0]


def test_file_accounting(ingested):
    _, stats = ingested
    assert stats.files_seen == 8
    assert stats.files_unparseable == 2  # truncated JSON + missing Decks
    assert stats.files_other_format == 1  # Modern
    assert stats.files_unsupported_source == 0
    assert stats.tournaments_ingested == 5
    assert {p.rsplit("/", 1)[-1] for p, _ in stats.errors} == {
        "truncated-pauper-challenge-2026-11-11.json",
        "no-decks-pauper-2026-11-11.json",
    }


def test_tournaments_loaded_for_each_source(ingested):
    conn, _ = ingested
    rows = conn.execute("SELECT source, format, date FROM tournaments ORDER BY date").fetchall()
    assert [(r["source"], r["date"]) for r in rows] == [
        ("MTGO", "2026-11-10"),
        ("MTGO", "2026-11-12"),
        ("MELEE", "2026-11-14"),
        ("TOPDECK", "2026-11-15"),
        ("CARDSREALM", "2026-11-16"),
    ]
    assert {r["format"] for r in rows} == {"pauper"}


def test_mtgo_league_is_flagged_without_pairings(ingested):
    conn, _ = ingested
    league = conn.execute("SELECT * FROM tournaments WHERE name = 'Pauper League'").fetchone()
    assert league["has_pairings"] == 0
    assert one(conn, "SELECT COUNT(*) FROM matches WHERE tournament_id = ?", league["id"]) == 0
    assert one(conn, "SELECT COUNT(*) FROM decklists WHERE tournament_id = ?", league["id"]) == 3
    wins = conn.execute(
        "SELECT wins, losses FROM decklists WHERE tournament_id = ?", (league["id"],)
    ).fetchall()
    assert {(r["wins"], r["losses"]) for r in wins} == {(5, 0)}


def test_tournaments_with_rounds_have_pairings(ingested):
    conn, _ = ingested
    flags = dict(conn.execute("SELECT name, has_pairings FROM tournaments").fetchall())
    assert flags == {
        "Pauper League": 0,
        "Pauper Challenge 4": 1,
        "Fixture Pauper Open": 1,
        "Fixture Pauper League Night": 1,
        "Fixture Pauper Royale": 0,
    }
    assert one(conn, "SELECT COUNT(*) FROM tournaments WHERE has_pairings = 0") == 2


def test_matches_resolve_decks_and_winners(ingested):
    conn, _ = ingested
    t = one(conn, "SELECT id FROM tournaments WHERE name = 'Pauper Challenge 4'")
    rows = conn.execute(
        """SELECT m.round_number, a.player_name AS a, b.player_name AS b,
                  w.player_name AS winner, m.is_draw
           FROM matches m
           JOIN decklists a ON a.id = m.player_a_deck_id
           JOIN decklists b ON b.id = m.player_b_deck_id
           LEFT JOIN decklists w ON w.id = m.winner_deck_id
           WHERE m.tournament_id = ? ORDER BY m.id""",
        (t,),
    ).fetchall()
    assert [(r["round_number"], r["a"], r["b"], r["winner"], r["is_draw"]) for r in rows] == [
        (1, "Ana", "Cleo", "Ana", 0),
        (1, "Bruno", "Dmitri", "Bruno", 0),
        (2, "Ana", "Bruno", "Ana", 0),
    ]


def test_draws_have_no_winner(ingested):
    conn, _ = ingested
    draws = conn.execute("SELECT winner_deck_id, is_draw FROM matches WHERE is_draw = 1").fetchall()
    assert len(draws) == 2
    assert all(r["winner_deck_id"] is None for r in draws)


def test_byes_and_players_without_decks_are_skipped(ingested):
    conn, stats = ingested
    assert stats.matches_skipped == 2
    t = one(conn, "SELECT id FROM tournaments WHERE name = 'Fixture Pauper Open'")
    assert one(conn, "SELECT COUNT(*) FROM matches WHERE tournament_id = ?", t) == 2


def test_standings_and_records(ingested):
    conn, _ = ingested
    row = conn.execute(
        "SELECT wins, losses, standing FROM decklists WHERE player_name = 'Ana'"
    ).fetchone()
    assert (row["wins"], row["losses"], row["standing"]) == (5, 1, 1)
    gus = conn.execute("SELECT wins, losses, standing FROM decklists WHERE player_name = 'Gus'").fetchone()
    assert (gus["wins"], gus["losses"], gus["standing"]) == (7, 2, None)
    assert one(conn, "SELECT player_count FROM tournaments WHERE name = 'Fixture Pauper Open'") == 3


def test_cards_resolved_including_split_and_aliases(ingested):
    conn, stats = ingested
    assert stats.unresolved_card_names == 1
    assert stats.unresolved_samples == {"Mystery Card Not In Db"}
    ana = one(conn, "SELECT id FROM decklists WHERE player_name = 'Ana'")
    rows = conn.execute(
        """SELECT c.name, dc.quantity, dc.is_sideboard FROM decklist_cards dc
           JOIN cards c USING (oracle_id) WHERE dc.decklist_id = ?""",
        (ana,),
    ).fetchall()
    by_key = {(r["name"], r["is_sideboard"]): r["quantity"] for r in rows}
    assert by_key[("Fire // Ice", 0)] == 1
    assert by_key[("Fire // Ice", 1)] == 1  # "Fire/Ice" sideboard alias
    assert by_key[("Mountain", 0)] == 20
    bruno = one(conn, "SELECT id FROM decklists WHERE player_name = 'Bruno'")
    assert one(conn, "SELECT quantity FROM decklist_cards dc JOIN cards c USING (oracle_id) "
                     "WHERE decklist_id = ? AND c.name LIKE 'Delver%'", bruno) == 4


def test_raw_json_is_preserved_per_deck(ingested):
    import json

    conn, _ = ingested
    raw = json.loads(one(conn, "SELECT raw_json FROM decklists WHERE player_name = 'Eve'"))
    assert "mainboard" in raw  # snake_case source kept as-is
    raw = json.loads(one(conn, "SELECT raw_json FROM decklists WHERE player_name = 'Bruno'"))
    assert any(c["CardName"] == "Mystery Card Not In Db" for c in raw["Mainboard"])


def test_reingest_replaces_rather_than_duplicates(ingested, pauper):
    conn, _ = ingested
    counts = lambda: [one(conn, f"SELECT COUNT(*) FROM {t}") for t in
                      ("tournaments", "decklists", "decklist_cards", "matches")]
    before = counts()
    ingest_directory(conn, CACHE_FIXTURE, pauper)
    assert counts() == before


def test_date_window(seeded, pauper):
    stats = ingest_directory(
        seeded, CACHE_FIXTURE, pauper, since=date(2026, 11, 14), until=date(2026, 11, 15)
    )
    assert stats.tournaments_ingested == 2
    assert stats.files_outside_window >= 4


def test_path_date():
    from pathlib import Path

    assert path_date(Path("Tournaments/MTGO/2026/11/10/x.json")) == date(2026, 11, 10)
    assert path_date(Path("x.json")) is None


def test_other_formats_stay_out(seeded, pauper):
    ingest_directory(seeded, CACHE_FIXTURE, pauper)
    assert one(seeded, "SELECT COUNT(*) FROM tournaments WHERE name LIKE 'Modern%'") == 0


def test_decklist_cards_fk_blocks_unknown_cards(seeded):
    with pytest.raises(sqlite3.IntegrityError):
        seeded.execute(
            "INSERT INTO decklist_cards (decklist_id, oracle_id, quantity) VALUES (1, 'nope', 1)"
        )
