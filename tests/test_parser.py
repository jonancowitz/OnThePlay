import json

import pytest

from ontheplay.parser import (
    UnparseableFile,
    UnsupportedSource,
    parse_match_result,
    parse_placement,
    parse_tournament_data,
    parse_tournament_file,
    to_snake,
)

from conftest import CACHE_FIXTURE

PASCAL = {
    "Tournament": {"Date": "2026-05-01T12:00:00+00:00", "Name": "T", "Uri": "https://melee.gg/Tournament/View/1", "Formats": "Pauper"},
    "Decks": [{"Player": "A", "Result": "1st Place", "AnchorUri": "u",
               "Mainboard": [{"Count": 4, "CardName": "Lightning Bolt"}],
               "Sideboard": [{"Count": 2, "CardName": "Pyroblast"}]}],
    "Rounds": [{"RoundName": "Round 1", "Matches": [{"Player1": "A", "Player2": "B", "Result": "2-0-0"}]}],
    "Standings": [{"Rank": 1, "Player": "A", "Points": 3, "Wins": 1, "Losses": 0, "Draws": 0, "OMWP": 0.5}],
}
SNAKE = {
    "tournament": {"date": "2026-05-01", "name": "T", "uri": "https://melee.gg/Tournament/View/1", "formats": ["Pauper"]},
    "decks": [{"player": "A", "result": "1st Place", "anchor_uri": "u",
               "mainboard": [{"count": 4, "card_name": "Lightning Bolt"}],
               "sideboard": [{"count": 2, "card_name": "Pyroblast"}]}],
    "rounds": [{"round_name": "Round 1", "matches": [{"player1": "A", "player2": "B", "result": "2-0-0"}]}],
    "standings": [{"rank": 1, "player": "A", "points": 3, "wins": 1, "losses": 0, "draws": 0, "omwp": 0.5}],
}


def test_to_snake():
    assert to_snake("CardName") == "card_name"
    assert to_snake("card_name") == "card_name"
    assert to_snake("OMWP") == "omwp"
    assert to_snake("AnchorUri") == "anchor_uri"


def test_both_casings_parse_to_same_shape():
    a = parse_tournament_data(PASCAL)
    b = parse_tournament_data(SNAKE)
    assert a.source == b.source == "MELEE"
    assert a.date == b.date == "2026-05-01"
    assert a.formats == b.formats == ["Pauper"]
    assert [(c.name, c.quantity) for c in a.decks[0].mainboard] == [("Lightning Bolt", 4)]
    assert a.decks[0].mainboard == b.decks[0].mainboard
    assert a.decks[0].sideboard == b.decks[0].sideboard
    assert a.standings == b.standings
    assert a.rounds == b.rounds


def test_raw_deck_keeps_original_casing():
    assert "Mainboard" in parse_tournament_data(PASCAL).decks[0].raw
    assert "mainboard" in parse_tournament_data(SNAKE).decks[0].raw


@pytest.mark.parametrize("bad", [[], "x", {}, {"Tournament": {}}, {"Tournament": {"Name": "x"}}])
def test_unparseable_shapes(bad):
    with pytest.raises(UnparseableFile):
        parse_tournament_data(bad)


def test_missing_decks_is_unparseable():
    data = {"Tournament": PASCAL["Tournament"]}
    with pytest.raises(UnparseableFile):
        parse_tournament_data(data)


def test_cardsrealm_source_is_supported():
    data = json.loads(json.dumps(PASCAL))
    data["Tournament"]["Uri"] = "https://mtg.cardsrealm.com/x"
    parsed = parse_tournament_data(data)
    assert parsed.source == "CARDSREALM"


def test_unknown_source_is_unsupported():
    data = json.loads(json.dumps(PASCAL))
    data["Tournament"]["Uri"] = "https://manatraders.com/x"
    with pytest.raises(UnsupportedSource):
        parse_tournament_data(data)


def test_bad_deck_rows_are_dropped_not_fatal():
    data = json.loads(json.dumps(PASCAL))
    data["Decks"].append({"Player": "", "Mainboard": []})
    parsed = parse_tournament_data(data)
    assert len(parsed.decks) == 1 and parsed.decks_dropped == 1


def test_broken_json_file(tmp_path):
    path = tmp_path / "x.json"
    path.write_text('{"Tournament": ')
    with pytest.raises(UnparseableFile):
        parse_tournament_file(path)


def test_match_result_and_placement():
    assert parse_match_result("2-1-0") == (2, 1, 0)
    assert parse_match_result("2-1") == (2, 1, 0)
    assert parse_match_result("bye") is None
    assert parse_placement("12th Place") == 12
    assert parse_placement("5-0") is None


def test_fixture_files_parse():
    parsed = parse_tournament_file(
        CACHE_FIXTURE / "Tournaments/MTGmelee/2026/11/14/fixture-pauper-open-900001-2026-11-14.json"
    )
    assert parsed.source == "MELEE" and len(parsed.decks) == 3 and len(parsed.rounds) == 2


@pytest.mark.parametrize(
    "name, qty, expected",
    [
        ("4 Lembas", 4, "Lembas"),
        ("14 Mountain", 14, "Mountain"),
        ("3 Krark-Clan Shaman", 3, "Krark-Clan Shaman"),
        ("2x Island", 2, "Island"),
        ("4 Stormshriek Feral // Flush Out", 4, "Stormshriek Feral // Flush Out"),
        ("Lembas", 4, "Lembas"),
        ("4 Lembas", 3, "4 Lembas"),  # prefix disagrees with Count: left alone
    ],
)
def test_strip_glued_count(name, qty, expected):
    from ontheplay.parser import strip_glued_count

    assert strip_glued_count(name, qty) == expected


def test_glued_count_rows_parse_to_clean_card_names():
    data = json.loads(json.dumps(PASCAL))
    data["Decks"][0]["Mainboard"] = [
        {"Count": 14, "CardName": "14 Mountain"}, {"Count": 4, "CardName": "4 Lembas"}]
    deck = parse_tournament_data(data).decks[0]
    assert [(c.name, c.quantity) for c in deck.mainboard] == [("Mountain", 14), ("Lembas", 4)]
    assert deck.raw["Mainboard"][1]["CardName"] == "4 Lembas"  # raw_json keeps the source row
