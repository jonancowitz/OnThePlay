from ontheplay.analytics import MatchRow
from ontheplay.decks import Deck
from ontheplay.sideboard_against import color_group, sideboard_against


def deck(deck_id: int, side: dict[str, int], display: dict[str, str] | None = None) -> Deck:
    names = display or {k: k.title() for k in side}
    return Deck(id=deck_id, tournament_id=1, player_name=f"p{deck_id}", main={}, side=side, display=names)


def test_color_group_splits_mono_multi_and_colorless():
    assert color_group("U") == "U"
    assert color_group("WU") == "M"
    assert color_group("") == "C"
    assert color_group(None) == "C"


def test_sideboard_against_ranks_by_within_deck_lift_and_skips_mirrors():
    decks = {
        1: deck(1, {}),
        2: deck(2, {"hydroblast": 2}, {"hydroblast": "Hydroblast"}),
        3: deck(3, {"pyroblast": 1, "red elemental blast": 1}, {"pyroblast": "Pyroblast", "red elemental blast": "Red Elemental Blast"}),
        4: deck(4, {"hydroblast": 1}, {"hydroblast": "Hydroblast"}),
        5: deck(5, {}),
        6: deck(6, {}),
    }
    matches = [
        MatchRow(1, 2, 2, False),  # hydroblast opponent wins
        MatchRow(1, 2, 2, False),
        MatchRow(1, 5, 1, False),  # same opponent deck, no hydroblast, loses
        MatchRow(1, 5, 1, False),
        MatchRow(1, 3, 1, False),  # blast-pair opponent loses
        MatchRow(1, 6, 6, False),  # same opponent deck, no blast pair, wins
        MatchRow(1, 4, 1, False),  # mirror opponent with hydroblast
        MatchRow(1, 3, None, True),
    ]
    deck_arch = {1: "faeries", 2: "affinity", 3: "burn", 4: "faeries", 5: "affinity", 6: "burn"}
    colors = {"hydroblast": "U", "pyroblast": "R", "red elemental blast": "R"}
    rows = sideboard_against("faeries", decks, matches, deck_arch, colors, usual_win_rate=0.5)
    by_card = {row["card"]: row for row in rows}

    hydro = by_card["Hydroblast / Blue Elemental Blast"]
    assert hydro["wins"] == 2 and hydro["losses"] == 0 and hydro["n"] == 2
    assert hydro["without_wins"] == 0 and hydro["without_losses"] == 2 and hydro["without_n"] == 2
    assert hydro["win_rate"] == 1.0
    assert hydro["without_win_rate"] == 0.0
    assert hydro["lift"] == 1.0
    assert hydro["color_group"] == "U"

    blast = by_card["Pyroblast / Red Elemental Blast"]
    assert blast["wins"] == 0 and blast["losses"] == 1 and blast["draws"] == 1 and blast["n"] == 2
    assert blast["without_wins"] == 1 and blast["without_losses"] == 0 and blast["without_n"] == 1
    assert blast["win_rate"] == 0.0
    assert blast["without_win_rate"] == 1.0
    assert blast["lift"] == -1.0
    assert blast["color_group"] == "R"

    assert rows[0]["card"] == "Hydroblast / Blue Elemental Blast"
    # Mirror opponent 4 is excluded, so hydroblast n stays 2 rather than 3.
    assert hydro["n"] == 2


def test_card_with_no_without_sample_has_no_lift():
    decks = {
        1: deck(1, {}),
        2: deck(2, {"nihil spellbomb": 2}, {"nihil spellbomb": "Nihil Spellbomb"}),
    }
    rows = sideboard_against(
        "faeries",
        decks,
        [MatchRow(1, 2, 2, False)],
        {1: "faeries", 2: None},
        {"nihil spellbomb": ""},
        usual_win_rate=0.4,
    )
    assert len(rows) == 1
    assert rows[0]["card"] == "Nihil Spellbomb"
    assert rows[0]["wins"] == 1 and rows[0]["n"] == 1
    assert rows[0]["without_n"] == 0
    assert rows[0]["lift"] is None
    assert rows[0]["color_group"] == "C"


def test_min_n_requires_both_sides_inside_the_opponent_deck():
    decks = {1: deck(1, {})}
    matches = []
    deck_arch = {1: "faeries"}
    next_id = 2
    for i in range(15):
        decks[next_id] = deck(next_id, {"hydroblast": 1}, {"hydroblast": "Hydroblast"})
        deck_arch[next_id] = "affinity"
        matches.append(MatchRow(1, next_id, next_id, False))
        next_id += 1
    for i in range(14):
        decks[next_id] = deck(next_id, {})
        deck_arch[next_id] = "affinity"
        matches.append(MatchRow(1, next_id, 1, False))
        next_id += 1
    rows = sideboard_against(
        "faeries", decks, matches, deck_arch, {"hydroblast": "U"}, min_n=15
    )
    assert rows == []

    decks[next_id] = deck(next_id, {})
    deck_arch[next_id] = "affinity"
    matches.append(MatchRow(1, next_id, 1, False))
    rows = sideboard_against(
        "faeries", decks, matches, deck_arch, {"hydroblast": "U"}, min_n=15
    )
    assert len(rows) == 1
    assert rows[0]["card"] == "Hydroblast / Blue Elemental Blast"
    assert rows[0]["n"] == 15 and rows[0]["without_n"] == 15
    assert rows[0]["lift"] == 1.0
