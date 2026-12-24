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
from ontheplay.decks import Deck, load_decks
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
    league_share = payload["league_share"]
    assert league_share["five_oh_lists"] >= 1
    assert all(row["five_oh"] + row["challenge"] > 0 for row in league_share["rows"])
    # Five-oh lists stay out of the win-rate sample.
    assert (burn["wins"], burn["losses"], burn["draws"], burn["n"]) == (2, 1, 2, 5)


def test_league_share_uses_mtgo_lists_and_keeps_leagues_under_a_player_floor(ready):
    conn, rules = ready
    all_src = build_preset(conn, rules, Preset("all", days=30), as_of=AS_OF, generated_at="t")
    paper = build_preset(
        conn, rules, Preset("all", days=30), as_of=AS_OF, generated_at="t",
        sources=("MELEE", "TOPDECK", "CARDSREALM"), source_key="paper",
    )
    sized = build_preset(
        conn, rules, Preset("all", days=30, min_players=32), as_of=AS_OF, generated_at="t",
    )
    assert paper["league_share"] is None
    assert all_src["league_share"]["five_oh_lists"] == sized["league_share"]["five_oh_lists"]
    assert sized["league_share"]["challenge_lists"] <= all_src["league_share"]["challenge_lists"]
    league_ids = {
        r[0]
        for r in conn.execute(
            "SELECT d.id FROM decklists d JOIN tournaments t ON t.id = d.tournament_id "
            "WHERE t.name = 'Pauper League'"
        )
    }
    assert league_ids
    five_oh = all_src["league_share"]["five_oh_lists"] + all_src["league_share"]["unclassified_five_oh"]
    assert five_oh == len(league_ids)


def test_payload_matches_contract(ready):
    conn, rules = ready
    payload = build_preset(conn, rules, Preset("last_30d", days=30), as_of=AS_OF,
                           generated_at="2026-11-15T00:00:00+00:00")
    assert payload["format"] == "pauper" and payload["preset"] == "last_30d"
    assert payload["generated_at"] == "2026-11-15T00:00:00+00:00"
    required = {"id", "name", "color_identity", "meta_share", "wins", "losses", "draws", "n",
                "win_rate", "ci_low", "ci_high", "ev", "bad_matchups_45", "bad_matchups_40",
                "matchup_stdev", "matchups", "flex_slots", "sideboard_against",
                "representative_list"}
    for a in payload["archetypes"]:
        assert required <= set(a)
        assert {"mainboard", "sideboard", "player", "event", "decklist_id"} <= set(a["representative_list"])
        assert isinstance(a["representative_lists"], list)
        assert len(a["representative_lists"]) <= 3
        standings = [row["standing"] for row in a["representative_lists"]]
        assert standings == sorted(standings)
        for row in a["representative_lists"]:
            assert {"mainboard", "sideboard", "player", "event", "decklist_id", "standing", "published"} <= set(row)
            assert row["standing"] is not None
        for cell in a["matchups"].values():
            assert {"wins", "losses", "draws", "n", "win_rate", "ci_low", "ci_high"} <= set(cell)
        assert isinstance(a["sideboard_against"], list)
        assert isinstance(a["sideboard_against_hidden"], int)
        assert all(row["n"] >= 15 and row["without_n"] >= 15 for row in a["sideboard_against"])
        for row in a["sideboard_against"]:
            assert {"card", "colors", "color_group", "n", "win_rate", "without_n", "without_win_rate", "lift"} <= set(row)
    assert payload["card_census"]["lists"] == payload["total_decks"]
    assert isinstance(payload["card_census"]["cards"], list)
    assert isinstance(payload["high_impact"], list)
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
    assert narrow["window"] == {"since": "2026-11-14", "until": "2026-11-15", "min_players": None, "source": "all"}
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


def _blast_deck(i, *, hydro=0, beb=0, pyro=0, reb=0, board="side"):
    main = {"island": 20} if board == "side" else {}
    side = {}
    display = {
        "island": "Island",
        "hydroblast": "Hydroblast",
        "blue elemental blast": "Blue Elemental Blast",
        "pyroblast": "Pyroblast",
        "red elemental blast": "Red Elemental Blast",
    }
    target = side if board == "side" else main
    if hydro:
        target["hydroblast"] = hydro
    if beb:
        target["blue elemental blast"] = beb
    if pyro:
        target["pyroblast"] = pyro
    if reb:
        target["red elemental blast"] = reb
    if board == "main" and not target:
        main = {"island": 20}
    elif board == "main":
        main = {**target, "island": 20}
        side = {}
    return Deck(i, 1, f"p{i}", main, side, display)


def test_flex_slots_count_blast_reprints_together():
    # 3 Hydroblast + 2 Blue Elemental Blast is the same 5-copy total as 1 + 4.
    decks = [
        _blast_deck(1, hydro=3, beb=2),
        _blast_deck(2, hydro=1, beb=4),
        _blast_deck(3, hydro=2),
        _blast_deck(4),
        _blast_deck(5, pyro=2, reb=1),
    ]
    records = {1: Record(3, 1), 2: Record(1, 1), 3: Record(2, 2), 4: Record(0, 4), 5: Record(4, 0)}
    slots = flex_slots(decks, records)
    names = {(s["card"], s["board"]) for s in slots}
    assert ("Hydroblast", "side") not in names
    assert ("Blue Elemental Blast", "side") not in names
    assert ("Pyroblast", "side") not in names
    assert ("Red Elemental Blast", "side") not in names
    hydro = next(s for s in slots if s["card"] == "Hydroblast / Blue Elemental Blast")
    pyro = next(s for s in slots if s["card"] == "Pyroblast / Red Elemental Blast")
    assert hydro["board"] == "side" and pyro["board"] == "side"
    # Combined blast pairs keep distinct buckets through 8 copies.
    assert hydro["copies"]["5"]["decks"] == 2
    assert hydro["copies"]["5"]["n"] == 6
    assert hydro["copies"]["5"]["win_rate"] == pytest.approx(4 / 6, abs=1e-4)
    assert "4" not in hydro["copies"]
    assert hydro["copies"]["2"]["decks"] == 1
    assert hydro["copies"]["0"]["decks"] == 2
    assert pyro["copies"]["3"]["decks"] == 1
    assert pyro["copies"]["0"]["decks"] == 4


def test_flex_slots_keep_ordinary_cards_on_the_four_copy_cap():
    decks = [
        Deck(1, 1, "p1", {"lightning bolt": 5, "mountain": 20}, {},
             {"lightning bolt": "Lightning Bolt", "mountain": "Mountain"}),
        Deck(2, 1, "p2", {"lightning bolt": 4, "mountain": 20}, {},
             {"lightning bolt": "Lightning Bolt", "mountain": "Mountain"}),
        Deck(3, 1, "p3", {"mountain": 20}, {}, {"mountain": "Mountain"}),
    ]
    slots = flex_slots(decks, {1: Record(1, 0), 2: Record(1, 1), 3: Record(0, 1)})
    copies = slots[0]["copies"]
    assert set(copies) == {"0", "4"}
    assert copies["4"]["decks"] == 2


def test_flex_slots_keep_blast_counts_above_eight():
    decks = [
        _blast_deck(1, hydro=4, beb=4),
        _blast_deck(2, hydro=4, beb=5),
        _blast_deck(3, pyro=4, reb=4),
        _blast_deck(4),
    ]
    slots = flex_slots(decks, {1: Record(2, 0), 2: Record(1, 1), 3: Record(0, 2), 4: Record(1, 1)})
    hydro = next(s for s in slots if s["card"] == "Hydroblast / Blue Elemental Blast")
    pyro = next(s for s in slots if s["card"] == "Pyroblast / Red Elemental Blast")
    assert hydro["copies"]["8"]["decks"] == 1
    assert hydro["copies"]["9"]["decks"] == 1
    assert pyro["copies"]["8"]["decks"] == 1
    assert pyro["copies"]["0"]["decks"] == 3


def test_flex_slots_keep_main_and_side_blast_counts_apart():
    decks = [
        _blast_deck(1, hydro=2, board="main"),
        _blast_deck(2, beb=2, board="side"),
        _blast_deck(3),
    ]
    slots = flex_slots(decks, {1: Record(1, 0), 2: Record(0, 1), 3: Record(1, 1)})
    hydro_main = next(s for s in slots if s["card"] == "Hydroblast / Blue Elemental Blast" and s["board"] == "main")
    hydro_side = next(s for s in slots if s["card"] == "Hydroblast / Blue Elemental Blast" and s["board"] == "side")
    assert hydro_main["copies"]["2"]["decks"] == 1
    assert hydro_side["copies"]["2"]["decks"] == 1
    assert hydro_main["copies"]["0"]["decks"] == 2
    assert hydro_side["copies"]["0"]["decks"] == 2


def test_representative_list_keeps_blast_prints_separate():
    from ontheplay.analytics import representative_list

    deck = _blast_deck(7, hydro=3, beb=2)
    deck.side["island"] = 10
    rep = representative_list([deck], {})
    names = {c["name"]: c["quantity"] for c in rep["sideboard"]}
    assert names["Hydroblast"] == 3
    assert names["Blue Elemental Blast"] == 2
    assert "Hydroblast / Blue Elemental Blast" not in names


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
        "last_14d.json", "last_14d_mtgo.json", "last_14d_paper.json",
        "last_30d.json", "last_30d_mtgo.json", "last_30d_paper.json",
        "last_60d.json", "last_60d_mtgo.json", "last_60d_paper.json",
        "last_7d.json", "last_7d_mtgo.json", "last_7d_paper.json"]
    assert not (tmp_path / "post_ban.json").exists()
    data = json.loads((tmp_path / "last_14d.json").read_text())
    assert data["preset"] == "last_14d" and data["window"]["until"] == "2026-11-16"  # as_of = newest event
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


def _deck(i, main, side=None, player=None):
    side = side or {}
    names = {k: k.title() for k in {**main, **side}}
    return Deck(i, 1, player or f"p{i}", dict(main), dict(side), names,
                event_name="Event", event_date="2026-11-12", event_source="MTGO", event_uri="u")


def test_representative_deck_is_the_real_deck_closest_to_the_centroid():
    from ontheplay.analytics import representative_deck
    from ontheplay.classifier import unit_vector
    from ontheplay.stats import cosine_similarity

    core = {"bolt": 4, "dart": 4, "fireblast": 4}
    decks = [
        _deck(1, {**core, "mountain": 20}, {"pyroblast": 3}),
        _deck(2, {**core, "skred": 4, "mountain": 18}, {"pyroblast": 3}),
        _deck(3, {"bolt": 1, "counterspell": 4, "island": 20}, {"hydroblast": 3}),
        _deck(4, {**core, "mountain": 20}, {"pyroblast": 2, "smash": 1}),
    ]
    best = representative_deck(decks)
    total = {}
    for d in decks:
        for k, v in unit_vector(d.vector()).items():
            total[k] = total.get(k, 0.0) + v
    centroid = unit_vector(total)
    scores = {d.id: cosine_similarity(d.vector(), centroid) for d in decks}
    assert best.id == max(scores, key=lambda i: (scores[i], -i))
    assert best in decks  # an actual decklist object, never a synthesized average


def test_representative_prefers_a_complete_75():
    from ontheplay.analytics import representative_deck

    def full(i, extra=None):
        main = {"bolt": 4, "dart": 4, "mountain": 52}
        main.update(extra or {})
        return _deck(i, main, {"pyroblast": 15})

    short = _deck(1, {"bolt": 4, "dart": 4, "mountain": 20}, {"pyroblast": 5})  # centroid-perfect but 4/5-card side
    decks = [short, full(2, {"skred": 1}), full(3, {"skred": 1})]
    assert representative_deck(decks).id in (2, 3)
    assert representative_deck([short]).id == 1  # falls back to the only real list there is
    assert representative_deck([]) is None


def test_best_finish_decks_keep_the_three_best_standings_including_incomplete_lists():
    from ontheplay.analytics import best_finish_decks, representative_deck

    def full(i, extra=None, standing=None, players=32, date="2026-11-12"):
        main = {"bolt": 4, "dart": 4, "mountain": 52}
        main.update(extra or {})
        deck = _deck(i, main, {"pyroblast": 15})
        deck.standing = standing
        deck.player_count = players
        deck.event_date = date
        return deck

    incomplete_first = _deck(1, {"bolt": 4, "dart": 4, "mountain": 52}, {})  # 60/0
    incomplete_first.standing = 1
    incomplete_first.player_count = 40
    incomplete_first.event_date = "2026-11-10"

    decks = [
        incomplete_first,
        full(2, standing=2, players=32),
        full(3, standing=3, players=16),
        full(4, {"skred": 1}, standing=8, players=64),
        full(5, standing=None, players=32),  # league list, no standing
        full(6, {"skred": 1}, standing=4, players=16),
    ]
    picked = best_finish_decks(decks)
    assert [d.id for d in picked] == [1, 2, 3]
    assert representative_deck(decks).id != 1  # centroid rule prefers a complete 75
    assert best_finish_decks([]) == []
    assert [d.id for d in best_finish_decks([full(9, standing=None)])] == []


def test_best_finish_ties_prefer_larger_event_then_newer_date():
    from ontheplay.analytics import best_finish_decks

    def placed(i, standing, players, date):
        deck = _deck(i, {"bolt": 4, "mountain": 56}, {"pyroblast": 15})
        deck.standing = standing
        deck.player_count = players
        deck.event_date = date
        return deck

    decks = [
        placed(1, 1, 16, "2026-11-12"),
        placed(2, 1, 64, "2026-11-10"),
        placed(3, 1, 64, "2026-11-14"),
        placed(4, 2, 128, "2026-11-15"),
    ]
    assert [d.id for d in best_finish_decks(decks)] == [3, 2, 1]


def test_representative_finish_lists_mark_unpublished_and_keep_real_cards():
    from ontheplay.analytics import representative_finish_lists

    published = _deck(7, {"bolt": 4, "mountain": 56}, {"pyroblast": 15}, player="Ana")
    published.standing = 2
    published.player_count = 32
    blank = _deck(8, {}, {}, player="Bo")
    blank.standing = 1
    blank.player_count = 32
    lists = representative_finish_lists([published, blank], {"bolt": "http://img/bolt"})
    assert [row["decklist_id"] for row in lists] == [8, 7]
    assert lists[0]["published"] is False
    assert lists[0]["mainboard"] == [] and lists[0]["sideboard"] == []
    assert lists[0]["player"] == "Bo" and lists[0]["standing"] == 1
    bolt = next(c for c in lists[1]["mainboard"] if c["name"] == "Bolt")
    assert bolt == {"name": "Bolt", "quantity": 4, "image_uri": "http://img/bolt"}
    assert lists[1]["published"] is True


def test_representative_list_fields_and_counts():
    from ontheplay.analytics import representative_list

    deck = _deck(7, {"bolt": 4, "mountain": 56}, {"pyroblast": 15}, player="Ana")
    rep = representative_list([deck], {"bolt": "http://img/bolt"})
    bolt = next(c for c in rep["mainboard"] if c["name"] == "Bolt")
    assert bolt == {"name": "Bolt", "quantity": 4, "image_uri": "http://img/bolt"}
    assert (rep["player"], rep["decklist_id"]) == ("Ana", 7)
    assert rep["event"] == {"id": 1, "name": "Event", "date": "2026-11-12", "source": "MTGO", "uri": "u"}
    assert (rep["mainboard_count"], rep["sideboard_count"]) == (60, 15)
    assert representative_list([], {}) == {"mainboard": [], "sideboard": []}


def test_every_exported_representative_list_is_one_actual_decklist(ready):
    conn, rules = ready
    payload = build_preset(conn, rules, Preset("p", days=30, min_players_thresholds=(2, 4)),
                           as_of=AS_OF, generated_at="t", min_archetype_decks=1)
    decks = {d.id: d for d in load_decks(conn, "pauper")}
    slug_by_row = {r["id"]: r["name"] for r in conn.execute("SELECT id, name FROM archetypes")}
    blocks = [payload, *payload["min_players_blocks"].values()]
    seen = 0
    for block in blocks:
        for a in block["archetypes"]:
            rep = a["representative_list"]
            deck = decks[rep["decklist_id"]]
            assert slug_by_row[deck.archetype_id] == a["name"]  # same archetype
            assert deck.event_date >= block["window"]["since"]  # same window
            assert rep["player"] == deck.player_name and rep["event"]["name"] == deck.event_name
            main = {c["name"]: c["quantity"] for c in rep["mainboard"]}
            side = {c["name"]: c["quantity"] for c in rep["sideboard"]}
            assert main == {deck.display[k]: q for k, q in deck.main.items()}
            assert side == {deck.display[k]: q for k, q in deck.side.items()}
            seen += 1
    assert seen >= 6
