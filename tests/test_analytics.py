import json
from datetime import date

import pytest

from ontheplay.analytics import (
    ArchetypeInfo,
    MatchRow,
    Preset,
    Record,
    bad_matchups,
    build_preset,
    compute_preset,
    deck_records,
    export_presets,
    field_weighted_ev,
    flex_slots,
    load_presets,
)
from ontheplay.classifier import classify_database
from ontheplay.decks import Deck
from ontheplay.ingest import ingest_directory
from ontheplay.names import normalize_name
from ontheplay.rules import load_rules
from ontheplay.stats import wilson_interval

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


def test_field_weighted_ev_weights_renormalize_over_top_set():
    cells = {
        ("a", "b"): Record(wins=6, losses=4),   # 0.6
        ("a", "c"): Record(wins=2, losses=8),   # 0.2
        ("a", "d"): Record(wins=9, losses=1),   # outside the top set below
    }
    shares = {"a": 0.4, "b": 0.3, "c": 0.1, "d": 0.2}
    ev = field_weighted_ev("a", shares, ["a", "b", "c"], cells)
    assert ev == pytest.approx((0.3 * 0.6 + 0.1 * 0.2) / (0.3 + 0.1))  # a itself and d are ignored
    assert ev == pytest.approx(0.5)


def test_ev_drops_opponents_without_decided_games():
    cells = {("a", "b"): Record(wins=1, losses=1), ("a", "c"): Record(draws=3)}
    shares = {"b": 0.2, "c": 0.8}
    assert field_weighted_ev("a", shares, ["a", "b", "c"], cells) == pytest.approx(0.5)
    assert field_weighted_ev("a", shares, ["a"], cells) is None


def test_bad_matchup_counts_and_stdev():
    cells = {
        ("a", "b"): Record(wins=4, losses=6),    # 0.40 -> < 45 only
        ("a", "c"): Record(wins=3, losses=7),    # 0.30 -> < 45 and < 40
        ("a", "d"): Record(wins=7, losses=3),    # 0.70
        ("a", "e"): Record(wins=0, losses=5),    # too few games, ignored
    }
    lt45, lt40, stdev = bad_matchups("a", ["a", "b", "c", "d", "e"], cells, min_n=10)
    assert (lt45, lt40) == (2, 1)
    rates = [0.4, 0.3, 0.7]
    mean = sum(rates) / 3
    assert stdev == pytest.approx((sum((r - mean) ** 2 for r in rates) / 3) ** 0.5)


def test_draws_are_reported_but_not_in_win_rate_denominator():
    matches = [MatchRow(1, 2, 1, False), MatchRow(1, 2, None, True), MatchRow(2, 1, 2, False)]
    per_deck, cells, _ = deck_records(matches, {1: "x", 2: "y"})
    rec = cells[("x", "y")]
    assert (rec.wins, rec.losses, rec.draws, rec.n) == (1, 1, 1, 3)
    assert rec.win_rate == 0.5
    ci = wilson_interval(rec.wins, rec.decided)
    assert ci.point == 0.5 and ci.low < 0.5 < ci.high


def test_mirrors_are_excluded_and_counted():
    per_deck, cells, mirrors = deck_records([MatchRow(1, 2, 1, False)], {1: "x", 2: "x"})
    assert not cells and not per_deck and mirrors["x"] == 1


def test_unclassified_opponents_count_for_overall_not_matrix():
    per_deck, cells, _ = deck_records([MatchRow(1, 2, 1, False)], {1: "x", 2: None})
    assert per_deck[1].wins == 1 and not cells


def test_league_events_are_excluded_from_win_rates_but_count_for_meta_share(ready):
    conn, rules = ready
    league = conn.execute("SELECT id, has_pairings FROM tournaments WHERE name = 'Pauper League'").fetchone()
    assert league["has_pairings"] == 0
    decks = [r[0] for r in conn.execute("SELECT id FROM decklists WHERE tournament_id = ?", (league["id"],))]
    # Defensive: even matches wrongly stored for a list-only event must not leak in.
    conn.execute(
        "INSERT INTO matches (tournament_id, round_number, player_a_deck_id, player_b_deck_id, "
        "winner_deck_id, is_draw) VALUES (?, 1, ?, ?, ?, 0)",
        (league["id"], decks[0], decks[1], decks[0]),
    )
    payload = build_preset(conn, rules, Preset("all", days=30), as_of=AS_OF, generated_at="t")
    burn, blue = arch(payload, "mono-red-burn"), arch(payload, "mono-blue-tempo")
    assert (burn["wins"], burn["losses"], burn["draws"], burn["n"]) == (2, 1, 2, 5)
    assert (blue["wins"], blue["losses"], blue["draws"]) == (2, 1, 1)
    assert arch(payload, "black-green-rock")["wins"] == 0
    # league decks still count toward meta share and deck counts
    assert burn["deck_count"] == 5 and burn["meta_share"] == pytest.approx(5 / 12, abs=1e-4)
    assert payload["tournaments"] == 4 and payload["tournaments_with_pairings"] == 3
    assert payload["tournaments_list_only"] == 1


def test_payload_matches_contract(ready):
    conn, rules = ready
    payload = build_preset(conn, rules, Preset("last_30d", days=30), as_of=AS_OF,
                           generated_at="2026-11-15T00:00:00+00:00")
    assert payload["format"] == "pauper" and payload["preset"] == "last_30d"
    assert payload["generated_at"] == "2026-11-15T00:00:00+00:00"
    required = {"id", "name", "color_identity", "meta_share", "wins", "losses", "draws", "n",
                "win_rate", "ci_low", "ci_high", "ev", "bad_matchups_45", "bad_matchups_40",
                "matchup_stdev", "matchups", "flex_slots", "representative_list"}
    for a in payload["archetypes"]:
        assert required <= set(a)
        assert set(a["representative_list"]) == {"mainboard", "sideboard"}
        for cell in a["matchups"].values():
            assert {"wins", "losses", "draws", "n", "win_rate", "ci_low", "ci_high"} <= set(cell)
    burn = arch(payload, "mono-red-burn")
    assert burn["color_identity"] == "R"
    assert burn["win_rate"] == pytest.approx(2 / 3, abs=1e-4)
    ci = wilson_interval(2, 3)
    assert (burn["ci_low"], burn["ci_high"]) == pytest.approx((ci.low, ci.high), abs=1e-4)
    cell = burn["matchups"]["black-green-rock"]
    assert (cell["wins"], cell["losses"], cell["draws"]) == (1, 0, 1)
    assert "mono-red-burn" not in burn["matchups"]  # no mirror cell
    bolt = next(c for c in burn["representative_list"]["mainboard"] if c["name"] == "Lightning Bolt")
    assert bolt["quantity"] == 4 and bolt["image_uri"].endswith("Lightning_Bolt.jpg")
    json.dumps(payload)


def test_ev_in_payload_uses_meta_share_weights(ready):
    conn, rules = ready
    payload = build_preset(conn, rules, Preset("p", days=30), as_of=AS_OF, generated_at="t")
    burn = arch(payload, "mono-red-burn")
    # burn vs blue: 1W 1L 1D -> 0.5; burn vs rock: 1W 0L 1D -> 1.0
    # deck counts: blue 3, rock 4 -> weights renormalized over {blue, rock}
    assert burn["matchups"]["mono-blue-tempo"]["win_rate"] == 0.5
    assert burn["matchups"]["black-green-rock"]["win_rate"] == 1.0
    assert burn["ev"] == pytest.approx((3 * 0.5 + 4 * 1.0) / 7, abs=1e-4)


def test_date_window_and_min_players(ready):
    conn, rules = ready
    narrow = build_preset(conn, rules, Preset("n", days=2), as_of=AS_OF, generated_at="t")
    assert narrow["window"] == {"since": "2026-11-14", "until": "2026-11-15", "min_players": None}
    assert narrow["tournaments"] == 2 and narrow["total_decks"] == 5
    big = build_preset(conn, rules, Preset("b", days=30, min_players=64), as_of=AS_OF, generated_at="t")
    assert big["total_decks"] == 0 and big["archetypes"] == []
    assert "large_events" not in big  # an explicit size filter is not sliced again
    since = build_preset(conn, rules, Preset("s", since="2026-11-12"), as_of=AS_OF, generated_at="t")
    assert since["tournaments"] == 3


def test_flex_slots_bucket_copies_with_wilson_ci():
    def d(i, bolts):
        return Deck(i, 1, f"p{i}", {"lightning bolt": bolts, "mountain": 20} if bolts else {"mountain": 20},
                    {}, {"lightning bolt": "Lightning Bolt", "mountain": "Mountain"})

    decks = [d(1, 4), d(2, 4), d(3, 4), d(4, 0), d(5, 0)]
    records = {1: Record(3, 1), 2: Record(1, 1), 3: Record(0, 2), 4: Record(1, 3), 5: Record(0, 0)}
    slots = flex_slots(decks, records)
    assert [s["card"] for s in slots] == ["Lightning Bolt"]  # Mountain is a basic land
    copies = slots[0]["copies"]
    assert set(copies) == {"0", "4"}
    four = copies["4"]
    assert four["n"] == 8 and four["decks"] == 3
    ci = wilson_interval(4, 8)
    assert four["win_rate"] == 0.5
    assert (four["ci_low"], four["ci_high"]) == pytest.approx((ci.low, ci.high), abs=1e-4)
    assert copies["0"]["n"] == 4 and copies["0"]["win_rate"] == 0.25


def test_core_cards_are_not_flex_slots():
    decks = [Deck(i, 1, "p", {"lightning bolt": 4}, {}, {"lightning bolt": "Lightning Bolt"}) for i in range(10)]
    assert flex_slots(decks, {}) == []


def test_export_writes_one_file_per_preset(ready, tmp_path):
    conn, rules = ready
    presets = load_presets(ROOT / "analytics" / "presets.yaml")
    assert set(presets) == {"last_7d", "last_14d", "last_30d", "last_60d"}
    assert all(p.days and p.min_players is None and p.large_event_min_players == 64
               and p.min_players_thresholds == (16, 32, 64, 128, 256)
               for p in presets.values())
    assert sorted(p.days for p in presets.values()) == [7, 14, 30, 60]
    paths = export_presets(conn, rules, presets, tmp_path, generated_at="2026-11-15T00:00:00+00:00")
    assert sorted(p.name for p in paths) == [
        "last_14d.json", "last_30d.json", "last_60d.json", "last_7d.json"]
    assert not (tmp_path / "post_ban.json").exists()
    data = json.loads((tmp_path / "last_14d.json").read_text())
    assert data["preset"] == "last_14d" and data["window"]["until"] == "2026-11-15"  # as_of = newest event
    assert data["archetypes"]
    assert list(data["min_players_blocks"]) == ["16", "32", "64", "128", "256"]
    assert data["large_events"] == data["min_players_blocks"]["64"]


def test_large_events_slice_lives_in_each_window_file(ready, tmp_path):
    conn, rules = ready
    # fixture events have <= 4 players, so a 4-player threshold selects the one full bracket
    preset = Preset("last_30d", days=30, large_event_min_players=4)
    payload = build_preset(conn, rules, preset, as_of=AS_OF, generated_at="t", min_archetype_decks=1)
    big = payload["large_events"]
    assert set(big) >= {"window", "tournaments", "total_decks", "unclassified_share", "archetypes"}
    assert not {"format", "preset", "generated_at"} & set(big)
    assert big["window"]["min_players"] == 4 and payload["window"]["min_players"] is None
    assert payload["tournaments"] == 4 and big["tournaments"] == 1  # Pauper Challenge 4
    assert big["total_decks"] == 4 < payload["total_decks"]
    ana = arch(big, "mono-red-burn")
    assert (ana["wins"], ana["losses"], ana["draws"]) == (2, 1, 0)  # only that event's matches
    assert arch(payload, "mono-red-burn")["draws"] == 2  # all-events block is unaffected


def test_default_presets_have_no_ban_preset():
    presets = load_presets(ROOT / "analytics" / "presets.yaml")
    assert not any("ban" in name for name in presets)


BLOCK_FIELDS = {"window", "tournaments", "total_decks", "unclassified_share", "archetypes"}


def test_min_players_blocks_filter_by_event_size(ready):
    conn, rules = ready
    # fixture events have 3, 4, 3 and 2 players
    preset = Preset("last_30d", days=30, large_event_min_players=4, min_players_thresholds=(2, 3, 4, 5))
    payload = build_preset(conn, rules, preset, as_of=AS_OF, generated_at="t", min_archetype_decks=1)
    blocks = payload["min_players_blocks"]
    assert list(blocks) == ["2", "3", "4", "5"]
    for key, block in blocks.items():
        assert set(block) >= BLOCK_FIELDS
        assert not {"format", "preset", "generated_at"} & set(block)
        assert block["window"]["min_players"] == int(key)
        assert block["window"]["since"] == payload["window"]["since"]
    assert [blocks[k]["tournaments"] for k in blocks] == [4, 3, 1, 0]
    assert [blocks[k]["total_decks"] for k in blocks] == [12, 10, 4, 0]
    assert blocks["5"]["archetypes"] == [] and blocks["5"]["unclassified_share"] == 0.0
    # a block with every event matches the all-events top level
    assert blocks["2"]["archetypes"] == payload["archetypes"]
    assert blocks["2"]["total_decks"] == payload["total_decks"]
    # large_events is the alias of the configured threshold's block
    assert payload["large_events"] == blocks["4"]
    ana = arch(blocks["4"], "mono-red-burn")
    assert (ana["wins"], ana["losses"], ana["draws"]) == (2, 1, 0)


def test_blocks_absent_without_thresholds_and_alias_still_works(ready):
    conn, rules = ready
    payload = build_preset(conn, rules, Preset("p", days=30, large_event_min_players=4),
                           as_of=AS_OF, generated_at="t")
    assert "min_players_blocks" not in payload and "large_events" in payload
