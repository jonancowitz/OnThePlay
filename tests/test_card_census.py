from datetime import date

from ontheplay.analytics import Preset, build_preset
from ontheplay.card_census import card_census
from ontheplay.classifier import classify_database
from ontheplay.decks import Deck
from ontheplay.ingest import ingest_directory
from ontheplay.rules import load_rules

from conftest import CACHE_FIXTURE, FIXTURES

AS_OF = date(2026, 11, 15)


def _deck(i, main, side=None, display=None):
    names = display or {k: k.title() for k in list(main) + list(side or {})}
    return Deck(i, 1, f"p{i}", main, side or {}, names)


def test_card_census_counts_play_rate_and_prior_window():
    decks = [
        _deck(1, {"lightning bolt": 4, "mountain": 20}, {"pyroblast": 2}),
        _deck(2, {"lightning bolt": 4, "mountain": 18}, {"red elemental blast": 3}),
        _deck(3, {"counterspell": 4, "island": 20}, {}),
        _deck(4, {"lightning bolt": 3, "mountain": 20}, {}),
    ]
    prior = [
        _deck(10, {"lightning bolt": 4, "mountain": 20}, {}),
        _deck(11, {"counterspell": 4, "island": 20}, {}),
    ]
    census = card_census(decks, {1: "burn", 2: "burn", 3: "blue", 4: "burn"}, prior, {10: "burn", 11: "blue"})
    by_card = {row["card"]: row for row in census["cards"]}
    assert census["lists"] == 4 and census["prior_lists"] == 2
    bolt = by_card["Lightning Bolt"]
    assert bolt["decks"] == 3 and bolt["play_rate"] == 0.75
    assert bolt["prior_play_rate"] == 0.5
    assert bolt["avg_copies"] == 3.67
    blast = by_card["Pyroblast / Red Elemental Blast"]
    assert blast["decks"] == 2 and blast["side_decks"] == 2
    assert "Mountain" not in by_card
    burn = next(a for a in bolt["archetypes"] if a["id"] == "burn")
    assert burn["decks"] == 3 and burn["play_rate"] == 1.0


def test_build_preset_includes_card_census(seeded, pauper):
    ingest_directory(seeded, CACHE_FIXTURE, pauper)
    rules = load_rules(FIXTURES / "rules_test.yaml")
    classify_database(seeded, rules)
    payload = build_preset(seeded, rules, Preset("last_30d", days=30), as_of=AS_OF, generated_at="t")
    census = payload["card_census"]
    assert census["lists"] == payload["total_decks"]
    assert census["cards"]
    assert {"card", "decks", "play_rate", "prior_play_rate", "avg_copies", "archetypes"} <= set(census["cards"][0])
    sliced = build_preset(
        seeded, rules, Preset("last_30d", days=30, min_players_thresholds=(16,)), as_of=AS_OF, generated_at="t"
    )
    assert sliced["min_players_blocks"]["16"]["card_census"]["lists"] >= 0
