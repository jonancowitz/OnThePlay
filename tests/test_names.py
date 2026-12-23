import pytest

from ontheplay.names import CardIndex, canonical_card_name, name_keys, normalize_name


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("Lightning Bolt", "lightning bolt"),
        ("  Lightning   Bolt ", "lightning bolt"),
        ("Dandân", "dandan"),
        ("Lim-Dûl's Vault", "lim-dul's vault"),
        ("Chainer\u2019s Edict", "chainer's edict"),
        ("Fire // Ice", "fire // ice"),
        ("Fire/Ice", "fire // ice"),
        ("Fire//Ice", "fire // ice"),
        ("Æther Spellbomb", "æther spellbomb"),
    ],
)
def test_normalize_name(raw, expected):
    assert normalize_name(raw) == expected


def test_name_keys_include_faces():
    assert name_keys("Delver of Secrets // Insectile Aberration") == [
        "delver of secrets // insectile aberration",
        "delver of secrets",
        "insectile aberration",
    ]


def test_card_index_resolves_variants():
    index = CardIndex()
    index.add("Fire // Ice", "oid-fire-ice")
    index.add("Dandân", "oid-dandan")
    assert index.lookup("Fire/Ice") == "oid-fire-ice"
    assert index.lookup("fire") == "oid-fire-ice"
    assert index.lookup("DANDAN") == "oid-dandan"
    assert index.lookup("Nope") is None


def test_full_name_beats_face_collision():
    index = CardIndex()
    index.add("Wear // Tear", "oid-split")
    index.add("Wear", "oid-single")
    assert index.lookup("Wear") == "oid-single"


def test_omenpaths_printed_name_maps_to_oracle():
    assert canonical_card_name("Wonderweave Aerialist") == "Skyward Spider"
    assert canonical_card_name("Shock") == "Shock"
    index = CardIndex()
    index.add("Skyward Spider", "oid-skyward")
    assert index.lookup("Wonderweave Aerialist") == "oid-skyward"
