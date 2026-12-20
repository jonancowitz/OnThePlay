from ontheplay.analytics import MatchRow
from ontheplay.decks import Deck
from ontheplay.high_impact import high_impact_rows


def _deck(i, cards):
    main = {k: v for k, v in cards.items()}
    display = {k: k.title() for k in main}
    return Deck(i, 1, f"p{i}", main, {}, display)


def _matches_for(deck_ids, wins_for):
    """Give each listed deck 3 wins or 3 losses against a dummy opponent deck 1000+."""
    matches = []
    opp = 1000
    for deck_id in deck_ids:
        for _ in range(3):
            winner = deck_id if deck_id in wins_for else opp
            matches.append(MatchRow(deck_id, opp, winner, False))
            opp += 1
    return matches


def test_package_lands_and_cantrips_are_not_credited_alone():
    decks = []
    arch = {}
    # 25 package lists that win, 25 other-build lists that lose.
    for i in range(1, 26):
        decks.append(_deck(i, {"ephemerate": 3, "glacial floodplain": 2, "preordain": 4, "counterspell": 4}))
        arch[i] = "ephemerate"
    for i in range(26, 51):
        decks.append(_deck(i, {"skred": 4, "mountain": 20, "counterspell": 4}))
        arch[i] = "ephemerate"
    # dummy opponents
    for i in range(1000, 1000 + 50 * 3):
        arch[i] = "other"
        decks.append(_deck(i, {"island": 20}))

    wins = set(range(1, 26))
    matches = _matches_for(range(1, 51), wins)
    rows = high_impact_rows(
        decks,
        arch,
        matches,
        {
            "glacial floodplain": "Land",
            "preordain": "Sorcery",
            "ephemerate": "Instant",
            "counterspell": "Instant",
            "skred": "Instant",
        },
    )
    cards = [r["card"] for r in rows]
    assert "Glacial Floodplain" not in cards
    assert "Preordain" not in cards
    # The package moves as one build, so otherwise-same lists do not exist.
    assert not any("Ephemerate" in c for c in cards)


def test_real_flex_card_still_counts_when_lists_are_otherwise_the_same():
    decks = []
    arch = {}
    for i in range(1, 26):
        decks.append(_deck(i, {"vandalblast": 2, "squadron hawk": 4, "plains": 20}))
        arch[i] = "gates"
    for i in range(26, 51):
        decks.append(_deck(i, {"squadron hawk": 4, "plains": 20}))
        arch[i] = "gates"
    for i in range(1000, 1000 + 50 * 3):
        arch[i] = "other"
        decks.append(_deck(i, {"island": 20}))
    matches = _matches_for(range(1, 51), set(range(1, 26)))
    rows = high_impact_rows(decks, arch, matches, {"vandalblast": "Sorcery", "squadron hawk": "Creature"})
    assert any(r["card"] == "Vandalblast" and r["gap"] >= 0.05 for r in rows)
