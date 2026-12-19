import json
from pathlib import Path

import pytest

from ontheplay.classifier import (
    build_centroids,
    build_unclassified_report,
    classify_database,
    classify_decks,
    nearest_centroid,
)
from ontheplay.decks import Deck, load_decks
from ontheplay.ingest import ingest_directory
from ontheplay.names import normalize_name
from ontheplay.rules import load_rules, parse_rules

from conftest import CACHE_FIXTURE, FIXTURES

RULES_PATH = FIXTURES / "rules_test.yaml"


def mk(deck_id, main, side=None):
    return Deck(
        id=deck_id, tournament_id=1, player_name=f"p{deck_id}",
        main={normalize_name(k): v for k, v in main.items()},
        side={normalize_name(k): v for k, v in (side or {}).items()},
        display={normalize_name(k): k for k in {**main, **(side or {})}},
    )


RULES = parse_rules({"archetypes": [{"name": "Burn", "required_cards": [{"card": "Lightning Bolt", "min": 4}]}]})
BURN = {"Lightning Bolt": 4, "Fireblast": 4, "Lava Dart": 3, "Mountain": 20}


def test_rules_take_priority_over_similarity():
    decks = [mk(i, BURN) for i in range(3)] + [mk(9, {"Lightning Bolt": 4, "Island": 20})]
    result = classify_decks(decks, RULES)
    last = result.assignments[-1]
    assert (last.archetype, last.method) == ("burn", "rule")


def test_similarity_fallback_at_threshold():
    near = {"Lightning Bolt": 3, "Fireblast": 4, "Lava Dart": 3, "Skred": 1}
    decks = [mk(i, BURN) for i in range(3)] + [mk(10, near)]
    a = classify_decks(decks, RULES).assignments[-1]
    assert a.method == "similarity" and a.archetype == "burn" and a.similarity >= 0.75


def test_below_threshold_is_unclassified():
    far = {"Counterspell": 4, "Preordain": 4, "Fireblast": 1}
    decks = [mk(i, BURN) for i in range(3)] + [mk(10, far)]
    a = classify_decks(decks, RULES).assignments[-1]
    assert a.archetype is None and a.method is None and a.similarity < 0.75
    assert classify_decks(decks, RULES, threshold=0.0).assignments[-1].archetype == "burn"


def test_basic_lands_do_not_drive_similarity():
    only_lands = mk(10, {"Mountain": 24, "Island": 12})
    assert only_lands.vector() == {}
    decks = [mk(i, BURN) for i in range(3)] + [only_lands]
    assert classify_decks(decks, RULES).assignments[-1].archetype is None


def test_centroids_need_minimum_members():
    members = {"a": [{"x": 1.0}, {"x": 1.0, "y": 1.0}], "b": [{"y": 1.0}] * 3}
    assert set(build_centroids(members, min_decks=3)) == {"b"}
    assert nearest_centroid({"y": 2.0}, build_centroids(members, 1))[0] == "b"


def test_sideboard_counts_in_vector():
    deck = mk(1, {"Lightning Bolt": 4}, {"Pyroblast": 2})
    assert deck.vector() == {"lightning bolt": 4.0, "pyroblast": 2.0}


@pytest.fixture
def classified(seeded, pauper):
    ingest_directory(seeded, CACHE_FIXTURE, pauper)
    rules = load_rules(RULES_PATH)
    result = classify_database(seeded, rules)
    return seeded, rules, result


def test_database_classification_writes_archetype_ids(classified):
    conn, _, result = classified
    rows = conn.execute(
        """SELECT d.player_name, a.name FROM decklists d
           LEFT JOIN archetypes a ON a.id = d.archetype_id ORDER BY d.id"""
    ).fetchall()
    by_player = {r["player_name"]: r["name"] for r in rows}
    assert by_player["Ana"] == by_player["LeagueAlpha"] == "Mono-Red Burn"
    assert by_player["Bruno"] == by_player["Eve"] == "Mono-Blue Tempo"
    assert by_player["Cleo"] == by_player["Farid"] == "Black-Green Rock"
    assert result.counts()["rule"] == 13
    names = {r["name"]: r["is_active"] for r in conn.execute("SELECT name, is_active FROM archetypes")}
    assert set(names) == {"Mono-Red Burn", "Mono-Blue Tempo", "Black-Green Rock"}


def test_reclassifying_is_idempotent(classified):
    conn, rules, _ = classified
    before = conn.execute("SELECT id, archetype_id FROM decklists ORDER BY id").fetchall()
    classify_database(conn, rules)
    assert conn.execute("SELECT id, archetype_id FROM decklists ORDER BY id").fetchall() == before
    assert conn.execute("SELECT COUNT(*) FROM archetypes").fetchone()[0] == 3


def test_cards_missing_from_cards_table_still_drive_rules(seeded, pauper):
    ingest_directory(seeded, CACHE_FIXTURE, pauper)
    deck = next(d for d in load_decks(seeded, "pauper") if d.player_name == "Bruno")
    assert deck.main["mystery card not in db"] == 1  # unresolved, kept from raw_json
    assert deck.main["delver of secrets // insectile aberration"] == 4  # face alias resolved


def test_unclassified_report(seeded, pauper, tmp_path):
    ingest_directory(seeded, CACHE_FIXTURE, pauper)
    partial = parse_rules({"archetypes": [
        {"name": "Burn", "required_cards": [{"card": "Lightning Bolt", "min": 4}]}]})
    result = classify_database(seeded, partial)
    report = build_unclassified_report(seeded, result, partial, generated_at="2026-01-01T00:00:00+00:00")
    assert report["total_decks"] == 13
    assert report["classified_by_rule"] + report["classified_by_similarity"] + report["unclassified"] == 13
    assert report["unclassified"] > 0
    assert {"top_cards", "samples", "unclassified_share", "similarity_threshold"} <= set(report)
    assert report["top_cards"][0]["decks"] >= report["top_cards"][-1]["decks"]
    json.dumps(report)
