from datetime import date

from ontheplay import cli, db
from ontheplay.fetch import select_candidate_paths, window_bounds
from ontheplay.formats import get_format

from conftest import CACHE_FIXTURE, SCRYFALL_FIXTURE

TREE = [
    "LICENSE",
    "Tournaments/MTGO/2026/11/10/pauper-league-2026-11-1011153.json",
    "Tournaments/MTGO/2026/11/10/modern-league-2026-11-1011154.json",
    "Tournaments/MTGO/2026/01/10/pauper-league-2026-01-1011153.json",
    "Tournaments/MTGmelee/2026/11/12/some-pauper-open-123-2026-11-12.json",
    "Tournaments/Topdeck/2026/11/13/pauper-night-abc-2026-11-13.json",
    "Tournaments/CardsRealm/2026/11/13/pauper-royale-1-2026-11-13.json",
    "Tournaments/CardsRealm/2026/11/24/ritual-de-ter-a-meeple-s-club-025-2026-11-24.json",
    "Tournaments/Manatrader/2026/11/13/pauper-x.json",
]


def test_select_candidates_filters_format_source_and_window():
    fmt = get_format("pauper")
    got = select_candidate_paths(TREE, fmt, date(2026, 11, 1), date(2026, 11, 30))
    assert got == [
        "Tournaments/CardsRealm/2026/11/13/pauper-royale-1-2026-11-13.json",
        "Tournaments/CardsRealm/2026/11/24/ritual-de-ter-a-meeple-s-club-025-2026-11-24.json",
        "Tournaments/MTGO/2026/11/10/pauper-league-2026-11-1011153.json",
        "Tournaments/MTGmelee/2026/11/12/some-pauper-open-123-2026-11-12.json",
        "Tournaments/Topdeck/2026/11/13/pauper-night-abc-2026-11-13.json",
    ]


def test_full_history_has_no_date_bounds():
    fmt = get_format("pauper")
    assert len(select_candidate_paths(TREE, fmt, None, None)) == 6
    assert window_bounds(None) == (None, None)
    assert window_bounds(30, today=date(2026, 12, 18)) == (date(2026, 11, 18), date(2026, 12, 18))


def test_unknown_format_rejected():
    import pytest

    with pytest.raises(ValueError):
        get_format("modern")


def test_cli_seed_and_ingest_fixture(tmp_path, capsys):
    db_path = tmp_path / "otp.sqlite"
    assert cli.main(["--db", str(db_path), "seed-cards", "--bulk-file", str(SCRYFALL_FIXTURE)]) == 0
    assert cli.main(["--db", str(db_path), "ingest-fixture", str(CACHE_FIXTURE)]) == 0
    out = capsys.readouterr().out
    assert "tournaments ingested:       5" in out
    assert "unparseable (skipped):    2" in out
    conn = db.connect(db_path)
    assert db.table_counts(conn)["tournaments"] == 5
    assert cli.main(["--db", str(db_path), "stats"]) == 0
