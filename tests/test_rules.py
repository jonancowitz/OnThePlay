from pathlib import Path

import pytest

from ontheplay.rules import RulesError, load_rules, parse_rules, slugify
from ontheplay.names import normalize_name

REPO = Path(__file__).resolve().parents[1]


def deck(**cards):
    return {normalize_name(k.replace("_", " ")): v for k, v in cards.items()}


def rs(*archetypes):
    return parse_rules({"archetypes": list(archetypes)})


def test_min_exact_and_default_counts():
    rules = rs({"name": "A", "required_cards": [
        "Lightning Bolt", {"card": "Counterspell", "min": 2}, {"card": "Island", "exact": 4}]})
    rule = rules.archetypes[0]
    assert rule.matches(deck(Lightning_Bolt=1, Counterspell=2, Island=4), {})
    assert not rule.matches(deck(Lightning_Bolt=1, Counterspell=1, Island=4), {})
    assert not rule.matches(deck(Lightning_Bolt=1, Counterspell=2, Island=5), {})
    assert not rule.matches(deck(Counterspell=2, Island=4), {})


def test_board_selection():
    rule = rs({"name": "A", "required_cards": [{"card": "Pyroblast", "board": "side"}]}).archetypes[0]
    assert rule.matches({}, deck(Pyroblast=1))
    assert not rule.matches(deck(Pyroblast=1), {})
    anyb = rs({"name": "A", "required_cards": [{"card": "Pyroblast", "min": 3, "board": "any"}]}).archetypes[0]
    assert anyb.matches(deck(Pyroblast=2), deck(Pyroblast=1))


def test_excluded_and_required_any():
    rule = rs({"name": "A", "required_cards": ["Dandân"],
               "required_any": [{"cards": ["Island", "Mountain"], "min_total": 3}],
               "excluded_cards": ["Black Lotus"]}).archetypes[0]
    assert rule.matches(deck(Dandan=1, Island=2, Mountain=1), {})
    assert not rule.matches(deck(Dandan=1, Island=2), {})
    assert not rule.matches(deck(Dandan=1, Island=3, Black_Lotus=1), {})
    assert rule.matches(deck(Dandan=1, Island=3), deck(Black_Lotus=1))  # exclusion is mainboard by default


def test_first_matching_rule_wins():
    rules = rs({"name": "Specific", "required_cards": ["A", "B"]}, {"name": "Generic", "required_cards": ["A"]})
    assert rules.classify(deck(A=1, B=1), {}).id == "specific"
    assert rules.classify(deck(A=1), {}).id == "generic"
    assert rules.classify(deck(B=1), {}) is None


@pytest.mark.parametrize(
    "bad",
    [
        {},
        {"archetypes": [{"required_cards": ["A"]}]},
        {"archetypes": [{"name": "X"}]},
        {"archetypes": [{"name": "X", "required_cards": [{"card": "A", "min": 1, "exact": 1}]}]},
        {"archetypes": [{"name": "X", "required_cards": [{"card": "A", "board": "hand"}]}]},
        {"archetypes": [{"name": "X", "required_cards": ["A"], "color_identity": "Q"}]},
        {"archetypes": [{"name": "X", "required_cards": ["A"], "typo_key": 1}]},
        {"archetypes": [{"name": "X", "required_cards": ["A"]}, {"name": "X", "required_cards": ["B"]}]},
    ],
)
def test_invalid_rules_rejected(bad):
    with pytest.raises(RulesError):
        parse_rules(bad)


def test_slugify():
    assert slugify("Mono-Blue Faeries") == "mono-blue-faeries"
    assert slugify("Caw-Gates") == "caw-gates"


def test_shipped_rules_load_and_cover_named_archetypes():
    rules = load_rules(REPO / "archetype_rules.yaml")
    ids = {r.id for r in rules.archetypes}
    assert {"affinity", "grixis-affinity", "mono-blue-faeries", "jund-wildfire", "caw-gates",
            "bogles", "dimir-flicker", "mono-green-slivers", "pest-aristocrats",
            "golgari-spy-combo", "golgari-dread-return"} <= ids
    # retired: key cards banned, or no decks in the current window
    assert not ids & {"kuldotha-red", "broodscale", "mono-red-burn", "izzet-delver", "rakdos-aggro"}
    assert all(r.active for r in rules.archetypes)
    assert len(ids) == len(rules.archetypes)
    assert all(r.color_identity for r in rules.archetypes)


def test_shipped_rule_match_and_specificity():
    rules = load_rules(REPO / "archetype_rules.yaml")
    grixis = deck(Thoughtcast=4, Refurbished_Familiar=4, Myr_Enforcer=4, Seat_of_the_Synod=4,
                  Galvanic_Blast=4, Fireblast=2)
    assert rules.classify(grixis, {}).id == "grixis-affinity"
    plain = deck(Thoughtcast=4, Myr_Enforcer=4, Utrom_Monitor=4, Frogmite=4, Seat_of_the_Synod=4)
    assert rules.classify(plain, {}).id == "affinity"
    gates = deck(Basilisk_Gate=4, Citadel_Gate=4, Sacred_Cat=4, Journey_to_Nowhere=3)
    assert rules.classify(gates, {}).id == "caw-gates"
    bogles = deck(Slippery_Bogle=4, Gladecover_Scout=4, Ethereal_Armor=4, Rancor=4, Armadillo_Cloak=4)
    assert rules.classify(bogles, {}).id == "bogles"
    faeries = deck(Spellstutter_Sprite=4, Faerie_Miscreant=4, Ninja_of_the_Deep_Hours=4, Counterspell=4)
    assert rules.classify(faeries, {}).id == "mono-blue-faeries"
    black_faeries = dict(faeries, **deck(Snuff_Out=3, Cast_Down=3, Baleful_Strix=3))
    assert rules.classify(black_faeries, {}).id == "dimir-faeries"
    assert rules.classify(deck(Island=20, Counterspell=4), {}) is None


def test_shipped_rules_for_new_archetypes():
    rules = load_rules(REPO / "archetype_rules.yaml")
    flicker = deck(Ephemerate=4, Archaeomancer=4, Mulldrifter=3, Baleful_Strix=4, Cast_Down=3,
                   Counterspell=3, Seat_of_the_Synod=4)
    assert rules.classify(flicker, {}).id == "dimir-flicker"
    mono_blue = deck(Ephemerate=4, Archaeomancer=4, Mulldrifter=3, Counterspell=3)
    assert rules.classify(mono_blue, {}).id == "mono-blue-flicker"
    slivers = deck(Muscle_Sliver=4, Predatory_Sliver=4, Plated_Sliver=4, Gemhide_Sliver=4, Winding_Way=4)
    assert rules.classify(slivers, {}).id == "mono-green-slivers"
    spy = deck(Balustrade_Spy=4, Dread_Return=2, Lotleth_Giant=2, Land_Grant=4,
               Overgrown_Battlement=4, Winding_Way=4)
    assert rules.classify(spy, {}).id == "golgari-spy-combo"
    dredge = deck(Dread_Return=4, Lotleth_Giant=4, Stinkweed_Imp=4, Satyr_Wayfinder=4,
                  Circle_of_the_Land_Druid=4)
    assert rules.classify(dredge, {}).id == "golgari-dread-return"
    # Sideboard Spy is graveyard hate in other decks; it must not rename dredge.
    assert rules.classify(dredge, deck(Balustrade_Spy=2)).id == "golgari-dread-return"
    # Spy without the Dread Return payoff stays with the deck that actually matches.
    rituals = deck(Dark_Ritual=4, Cabal_Ritual=4, Balustrade_Spy=4, Dread_Return=1, Lotleth_Giant=1)
    assert rules.classify(rituals, {}).id == "black-rituals"
    assert rules.classify(deck(Kuldotha_Rebirth=4, Goblin_Bushwhacker=4), {}) is None  # banned: retired
