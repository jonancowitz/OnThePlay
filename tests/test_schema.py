import sqlite3

import pytest

from ontheplay import db

EXPECTED_COLUMNS = {
    "cards": {"oracle_id", "name", "mana_cost", "cmc", "type_line", "colors", "image_uri",
              "scryfall_uri", "pauper_legal"},
    "tournaments": {"id", "external_id", "name", "format", "source", "date", "player_count",
                    "has_pairings"},
    "archetypes": {"id", "format", "name", "color_identity", "is_active"},
    "decklists": {"id", "tournament_id", "player_name", "archetype_id", "wins", "losses",
                  "draws", "standing", "raw_json"},
    "decklist_cards": {"decklist_id", "oracle_id", "quantity", "is_sideboard"},
    "matches": {"id", "tournament_id", "round_number", "player_a_deck_id", "player_b_deck_id",
                "winner_deck_id", "is_draw"},
}


def columns(conn, table):
    return {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}


def test_all_tables_exist(conn):
    names = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert set(db.TABLES) <= names


@pytest.mark.parametrize("table", sorted(EXPECTED_COLUMNS))
def test_required_columns_present(conn, table):
    assert EXPECTED_COLUMNS[table] <= columns(conn, table)


def test_primary_keys(conn):
    pk = lambda t: [r["name"] for r in conn.execute(f"PRAGMA table_info({t})") if r["pk"]]
    assert pk("cards") == ["oracle_id"]
    assert pk("tournaments") == ["id"]
    assert pk("archetypes") == ["id"]
    assert pk("decklists") == ["id"]
    assert pk("matches") == ["id"]


def test_foreign_keys(conn):
    fks = lambda t: {(r["from"], r["table"]) for r in conn.execute(f"PRAGMA foreign_key_list({t})")}
    assert fks("decklists") == {("tournament_id", "tournaments"), ("archetype_id", "archetypes")}
    assert fks("decklist_cards") == {("decklist_id", "decklists"), ("oracle_id", "cards")}
    assert fks("matches") == {
        ("tournament_id", "tournaments"),
        ("player_a_deck_id", "decklists"),
        ("player_b_deck_id", "decklists"),
        ("winner_deck_id", "decklists"),
    }


def test_archetype_and_winner_are_nullable(conn):
    info = lambda t, c: next(r for r in conn.execute(f"PRAGMA table_info({t})") if r["name"] == c)
    assert info("decklists", "archetype_id")["notnull"] == 0
    assert info("matches", "winner_deck_id")["notnull"] == 0


def test_foreign_keys_are_enforced(conn):
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO decklists (tournament_id, player_name, raw_json) VALUES (999, 'x', '{}')"
        )


def test_source_check_constraint(conn):
    conn.execute(
        "INSERT INTO tournaments (external_id, name, format, source, date) "
        "VALUES ('1', 'n', 'pauper', 'CARDSREALM', '2026-01-01')"
    )
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO tournaments (external_id, name, format, source, date) "
            "VALUES ('2', 'n', 'pauper', 'MANATRADERS', '2026-01-01')"
        )


def test_schema_is_idempotent(tmp_path):
    path = tmp_path / "x.sqlite"
    db.connect(path).close()
    conn = db.connect(path)
    assert db.table_counts(conn)["cards"] == 0
