import json
from datetime import date

import pytest

from ontheplay.analytics import (
    SOURCE_FILTERS,
    Preset,
    build_preset,
    estimated_price,
    export_presets,
    load_presets,
    top8_conversion,
)
from ontheplay.classifier import classify_database
from ontheplay.decks import Deck, load_decks
from ontheplay.events import export_events
from ontheplay.ingest import ingest_directory
from ontheplay.rules import load_rules

from conftest import CACHE_FIXTURE, FIXTURES

ROOT = FIXTURES.parents[1]
AS_OF = date(2026, 11, 15)


@pytest.fixture
def ready(seeded, pauper):
    ingest_directory(seeded, CACHE_FIXTURE, pauper)
    rules = load_rules(FIXTURES / "rules_test.yaml")
    classify_database(seeded, rules)
    return seeded, rules


def arch(payload, slug):
    return next(a for a in payload["archetypes"] if a["id"] == slug)


def test_paper_is_melee_plus_topdeck_and_cardsrealm_and_mtgo_is_separate(ready):
    conn, rules = ready
    all_src = build_preset(conn, rules, Preset("p", days=30), as_of=AS_OF, generated_at="t")
    mtgo = build_preset(
        conn, rules, Preset("p", days=30), as_of=AS_OF, generated_at="t",
        sources=SOURCE_FILTERS["mtgo"], source_key="mtgo", min_archetype_decks=1,
    )
    paper = build_preset(
        conn, rules, Preset("p", days=30), as_of=AS_OF, generated_at="t",
        sources=SOURCE_FILTERS["paper"], source_key="paper", min_archetype_decks=1,
    )
    assert all_src["window"]["source"] == "all"
    assert mtgo["window"]["source"] == "mtgo" and paper["window"]["source"] == "paper"
    assert mtgo["tournaments"] + paper["tournaments"] == all_src["tournaments"]
    assert mtgo["total_decks"] + paper["total_decks"] == all_src["total_decks"]
    assert mtgo["total_decks"] != paper["total_decks"]
    # Paper representative lists come from Melee or TopDeck, never MTGO.
    for a in paper["archetypes"]:
        assert a["representative_list"]["event"]["source"] in {"MELEE", "TOPDECK", "CARDSREALM"}
    for a in mtgo["archetypes"]:
        assert a["representative_list"]["event"]["source"] == "MTGO"


def test_mtgo_leagues_stay_out_of_source_win_rates(ready):
    conn, rules = ready
    mtgo = build_preset(
        conn, rules, Preset("p", days=30), as_of=AS_OF, generated_at="t",
        sources=SOURCE_FILTERS["mtgo"], source_key="mtgo", min_archetype_decks=1,
    )
    assert mtgo["tournaments_list_only"] == 1
    league_decks = conn.execute(
        "SELECT COUNT(*) FROM decklists d JOIN tournaments t ON t.id = d.tournament_id "
        "WHERE t.name = 'Pauper League'"
    ).fetchone()[0]
    paired_mtgo_decks = conn.execute(
        "SELECT COUNT(*) FROM decklists d JOIN tournaments t ON t.id = d.tournament_id "
        "WHERE t.source = 'MTGO' AND t.has_pairings = 1"
    ).fetchone()[0]
    assert league_decks > 0
    assert mtgo["total_decks"] == league_decks + paired_mtgo_decks
    # Challenge 4 is the only paired MTGO fixture: 3 decisive games + 0 draws in burn's record there.
    burn = arch(mtgo, "mono-red-burn")
    assert (burn["wins"], burn["losses"], burn["draws"]) == (2, 1, 0)


def test_source_and_player_floor_apply_together(ready):
    conn, rules = ready
    preset = Preset("last_30d", days=30, min_players_thresholds=(3, 4), large_event_min_players=4)
    paper = build_preset(
        conn, rules, preset, as_of=AS_OF, generated_at="t",
        sources=SOURCE_FILTERS["paper"], source_key="paper", min_archetype_decks=1,
    )
    assert paper["window"]["source"] == "paper"
    assert paper["min_players_blocks"]["3"]["window"]["source"] == "paper"
    assert paper["min_players_blocks"]["3"]["window"]["min_players"] == 3
    # Fixture paper events have 3 and 2 players, so 4+ is empty.
    assert paper["min_players_blocks"]["4"]["tournaments"] == 0
    mtgo = build_preset(
        conn, rules, preset, as_of=AS_OF, generated_at="t",
        sources=SOURCE_FILTERS["mtgo"], source_key="mtgo", min_archetype_decks=1,
    )
    assert mtgo["min_players_blocks"]["4"]["tournaments"] == 1  # Pauper Challenge 4


def test_export_writes_source_split_files(ready, tmp_path):
    conn, rules = ready
    presets = load_presets(ROOT / "analytics" / "presets.yaml")
    paths = export_presets(conn, rules, presets, tmp_path, generated_at="t")
    names = {p.name for p in paths}
    assert "last_30d.json" in names and "last_30d_mtgo.json" in names and "last_30d_paper.json" in names
    paper = json.loads((tmp_path / "last_30d_paper.json").read_text())
    assert paper["window"]["source"] == "paper"
    assert paper["total_decks"] < json.loads((tmp_path / "last_30d.json").read_text())["total_decks"]


def test_top8_conversion_ignores_decks_without_standings():
    decks = [
        Deck(1, 1, "a", {}, {}, standing=1),
        Deck(2, 1, "b", {}, {}, standing=8),
        Deck(3, 1, "c", {}, {}, standing=9),
        Deck(4, 2, "d", {}, {}, standing=None),
    ]
    got = top8_conversion(decks)
    assert got == {"conversion_top8": 2, "conversion_n": 3, "conversion_rate": pytest.approx(2 / 3, abs=1e-4)}
    assert top8_conversion([Deck(5, 3, "e", {}, {})])["conversion_rate"] is None


def test_conversion_in_payload_uses_stored_standings(ready):
    conn, rules = ready
    payload = build_preset(conn, rules, Preset("p", days=30), as_of=AS_OF, generated_at="t", min_archetype_decks=1)
    burn = arch(payload, "mono-red-burn")
    # League decks have no standing and must not enter the conversion sample.
    league_decks = conn.execute(
        "SELECT COUNT(*) FROM decklists d JOIN tournaments t ON t.id = d.tournament_id "
        "WHERE t.name = 'Pauper League'"
    ).fetchone()[0]
    assert league_decks > 0
    assert burn["conversion_n"] <= burn["deck_count"] - 1
    assert burn["conversion_n"] == burn["conversion_top8"] or burn["conversion_rate"] is not None


def test_estimated_price_is_blank_when_any_card_has_no_price():
    rep = {
        "mainboard": [{"name": "Lightning Bolt", "quantity": 4}, {"name": "Dandân", "quantity": 2}],
        "sideboard": [],
    }
    assert estimated_price(rep, {"lightning bolt": 0.83}) is None
    priced = {"mainboard": [{"name": "Lightning Bolt", "quantity": 4}], "sideboard": []}
    assert estimated_price(priced, {"lightning bolt": 0.83}) == 3.32


def test_representative_price_uses_seeded_scryfall_prices(ready):
    conn, rules = ready
    payload = build_preset(conn, rules, Preset("p", days=30), as_of=AS_OF, generated_at="t")
    burn = arch(payload, "mono-red-burn")
    # Fixture burn lists play only priced cards, so an estimate is present.
    assert burn["price_usd"] is not None and burn["price_usd"] > 0
    blue = arch(payload, "mono-blue-tempo")
    # Tempo lists can include unpriced Dandân, which blanks the estimate.
    names = {c["name"] for c in blue["representative_list"]["mainboard"]}
    if "Dandân" in names:
        assert blue["price_usd"] is None
    else:
        assert blue["price_usd"] is None or blue["price_usd"] > 0


def test_event_export_keeps_full_75s_and_does_not_invent_pairings(ready, tmp_path):
    conn, rules = ready
    paths = export_events(conn, rules, tmp_path, as_of=AS_OF, days=30, generated_at="t")
    index = json.loads((tmp_path / "events.json").read_text())
    assert len(index["events"]) == 4
    by_name = {e["name"]: e for e in index["events"]}
    paired = json.loads((tmp_path / "events" / f"{by_name['Pauper Challenge 4']['id']}.json").read_text())
    league = json.loads((tmp_path / "events" / f"{by_name['Pauper League']['id']}.json").read_text())

    assert paired["has_pairings"] is True and paired["match_count"] > 0
    assert paired["pairing_note"] is None
    assert paired["pairings"] and paired["pairings"][0]["player_a"]
    assert len(paired["pairings"]) == paired["match_count"]
    assert paired["archetypes"]
    ana = next(p for p in paired["players"] if p["player"] == "Ana")
    assert ana["standing"] == 1
    assert ana["mainboard_count"] >= 30 and ana["sideboard"]
    assert any(c["name"] == "Lightning Bolt" for c in ana["mainboard"])

    assert league["has_pairings"] is False
    assert league["match_count"] == 0
    assert league["archetypes"] == []
    assert "without round pairings" in league["pairing_note"]
    assert league["players"]
    assert all(p["mainboard"] for p in league["players"])
    assert (tmp_path / "card_images.json").exists()
    assert any(p.name == "events.json" for p in paths)
    assert any(p.name == "appearances.json" for p in paths)

    appearances = json.loads((tmp_path / "appearances.json").read_text())
    paired_rows = [
        row
        for rows in appearances["by_archetype"].values()
        for row in rows
        if row["event_id"] == paired["id"]
    ]
    ana_row = next(row for row in paired_rows if row["player"] == "Ana")
    assert ana_row["standing"] == 1
    assert ana_row["record"] == ana["record"]
    assert ana_row["player_count"] == paired["player_count"]

    league_rows = [
        row
        for rows in appearances["by_archetype"].values()
        for row in rows
        if row["event_id"] == league["id"]
    ]
    assert league_rows
    # League dumps store lists without a published standing; the index keeps that gap.
    assert all(row["standing"] is None for row in league_rows)
    unclassified = [
        p for p in paired["players"] + league["players"] if not p.get("archetype_id")
    ]
    indexed_ids = {
        row["decklist_id"]
        for rows in appearances["by_archetype"].values()
        for row in rows
    }
    assert all(p["decklist_id"] not in indexed_ids for p in unclassified)


def test_event_matrix_uses_only_that_event_pairings(ready, tmp_path):
    conn, rules = ready
    export_events(conn, rules, tmp_path, as_of=AS_OF, days=30, generated_at="t")
    index = json.loads((tmp_path / "events.json").read_text())
    challenge = next(e for e in index["events"] if e["name"] == "Pauper Challenge 4")
    doc = json.loads((tmp_path / "events" / f"{challenge['id']}.json").read_text())
    stored = conn.execute(
        "SELECT COUNT(*) FROM matches m JOIN tournaments t ON t.id = m.tournament_id WHERE t.name = ?",
        ("Pauper Challenge 4",),
    ).fetchone()[0]
    assert doc["match_count"] == stored
    # A list-only event never receives matches in the export.
    league = next(e for e in index["events"] if e["name"] == "Pauper League")
    league_doc = json.loads((tmp_path / "events" / f"{league['id']}.json").read_text())
    assert league_doc["match_count"] == 0
    decks = list(load_decks(conn, "pauper", tournament_id=league["id"]))
    assert len(league_doc["players"]) == len(decks)
