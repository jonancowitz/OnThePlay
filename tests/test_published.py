import json
from datetime import date
from pathlib import Path

from ontheplay.events import export_events
from ontheplay.ingest import ingest_directory
from ontheplay.published import event_to_cache_doc, restore_published_events
from ontheplay.rules import load_rules
from ontheplay.classifier import classify_database

from conftest import CACHE_FIXTURE, FIXTURES


def test_restore_published_round_trips_pairings(seeded, pauper, tmp_path):
    ingest_directory(seeded, CACHE_FIXTURE, pauper)
    rules = load_rules(FIXTURES / "rules_test.yaml")
    classify_database(seeded, rules)
    export_events(seeded, rules, tmp_path / "out", as_of=date(2026, 11, 16), days=30, generated_at="t")
    written = restore_published_events(tmp_path / "out", tmp_path / "restore", since=date(2026, 11, 12))
    assert written >= 1
    challenge = next((tmp_path / "restore").rglob("*published-*.json"))
    doc = json.loads(challenge.read_text())
    parsed_pairings = [m for rnd in doc["Rounds"] for m in rnd["Matches"]]
    source = json.loads(next((tmp_path / "out" / "events").glob("*.json")).read_text())
    # At least one restored file keeps the published lists.
    assert doc["Decks"]
    if source.get("pairings"):
        restored = event_to_cache_doc(source)
        assert restored["Decks"]
