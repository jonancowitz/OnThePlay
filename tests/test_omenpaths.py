import json
from datetime import date
from pathlib import Path

from ontheplay.analytics import Preset, build_preset
from ontheplay.card_census import card_census
from ontheplay.classifier import classify_database
from ontheplay.decks import load_decks
from ontheplay.events import export_events
from ontheplay.ingest import ingest_directory
from ontheplay.names import (
    OMENPATHS_PRINTED_TO_ORACLE,
    CardIndex,
    canonical_card_name,
    omenpaths_oracle_name,
)
from ontheplay.rules import load_rules

from conftest import FIXTURES

AS_OF = date(2026, 11, 15)
SKYWARD_ID = "d6ba76fa-441c-4a74-bfea-8ae2a2c9e391"
WEB_SLINGER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
SHOCK_ID = "bbbbbbbb-cccc-dddd-eeee-ffffffffffff"


def _insert_card(conn, oracle_id: str, name: str, image: str) -> None:
    conn.execute(
        """INSERT INTO cards (oracle_id, name, cmc, colors, color_identity, image_uri, pauper_legal)
           VALUES (?, ?, 2, '', '', ?, 1)""",
        (oracle_id, name, image),
    )
    conn.commit()


def _write_league(cache_dir: Path, cards: list[tuple[int, str]]) -> Path:
    path = cache_dir / "Tournaments" / "MTGO" / "2026" / "11" / "15" / "omenpaths-league.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "Tournament": {
            "Date": "2026-11-15",
            "Name": "Omenpaths League",
            "Uri": "https://www.mtgo.com/decklist/omenpaths-league-fixture",
            "Formats": "Pauper",
        },
        "Decks": [
            {
                "Date": "2026-11-15T00:00:00+00:00",
                "Player": "OmenPlayer",
                "Result": "5-0",
                "Mainboard": [{"Count": n, "CardName": name} for n, name in cards]
                + [{"Count": 20, "CardName": "Mountain"}],
                "Sideboard": [{"Count": 2, "CardName": "Wonderweave Aerialist"}],
            }
        ],
        "Standings": [],
        "Rounds": [],
    }
    path.write_text(json.dumps(payload), encoding="utf-8")
    return path


def test_mapping_covers_renamed_omenpaths_cards():
    oracle_names = set(OMENPATHS_PRINTED_TO_ORACLE.values())
    assert len(oracle_names) == 153
    assert len(OMENPATHS_PRINTED_TO_ORACLE) == 163
    assert OMENPATHS_PRINTED_TO_ORACLE["Wonderweave Aerialist"] == "Skyward Spider"
    assert OMENPATHS_PRINTED_TO_ORACLE["Darval, Whose Web Protects"] == "Spider-Man, Web-Slinger"
    assert "Shock" not in OMENPATHS_PRINTED_TO_ORACLE
    assert omenpaths_oracle_name("Shock") is None
    assert canonical_card_name("Shock") == "Shock"
    assert canonical_card_name("Wonderweave Aerialist") == "Skyward Spider"
    assert canonical_card_name("Surris, Spidersilk Innovator") == (
        "Peter Parker // Amazing Spider-Man"
    )


def test_card_index_resolves_omenpaths_printed_names():
    index = CardIndex()
    index.add("Skyward Spider", SKYWARD_ID)
    index.add("Spider-Man, Web-Slinger", WEB_SLINGER_ID)
    index.add("Shock", SHOCK_ID)
    index.add("Peter Parker // Amazing Spider-Man", "oid-peter")
    assert index.lookup("Wonderweave Aerialist") == SKYWARD_ID
    assert index.lookup("Darval, Whose Web Protects") == WEB_SLINGER_ID
    assert index.lookup("Shock") == SHOCK_ID
    assert index.lookup("Surris, Spidersilk Innovator") == "oid-peter"
    assert index.lookup("Surris, Spidersilk Innovator // Surris, Silk-Tech Vanguard") == "oid-peter"
    assert index.lookup("Skyward Spider") == SKYWARD_ID


def test_load_decks_and_ingest_use_oracle_names(seeded, pauper, tmp_path):
    _insert_card(seeded, SKYWARD_ID, "Skyward Spider", "https://cards.example/Skyward_Spider.jpg")
    _insert_card(
        seeded, WEB_SLINGER_ID, "Spider-Man, Web-Slinger", "https://cards.example/Web_Slinger.jpg"
    )
    _insert_card(seeded, SHOCK_ID, "Shock", "https://cards.example/Shock.jpg")
    cache = tmp_path / "cache"
    _write_league(
        cache,
        [
            (4, "Wonderweave Aerialist"),
            (4, "Darval, Whose Web Protects"),
            (4, "Shock"),
            (4, "Lightning Bolt"),
        ],
    )
    stats = ingest_directory(seeded, cache, pauper)
    assert stats.unresolved_card_names == 0
    deck_id = seeded.execute(
        "SELECT id FROM decklists WHERE player_name = 'OmenPlayer'"
    ).fetchone()[0]
    stored = {
        row["name"]: row["quantity"]
        for row in seeded.execute(
            """SELECT c.name, SUM(dc.quantity) AS quantity
               FROM decklist_cards dc JOIN cards c USING (oracle_id)
               WHERE dc.decklist_id = ? GROUP BY c.name""",
            (deck_id,),
        )
    }
    assert stored["Skyward Spider"] == 6  # 4 main + 2 side
    assert stored["Spider-Man, Web-Slinger"] == 4
    assert stored["Shock"] == 4
    assert "Wonderweave Aerialist" not in stored

    raw = json.loads(
        seeded.execute("SELECT raw_json FROM decklists WHERE id = ?", (deck_id,)).fetchone()[0]
    )
    assert any(card["CardName"] == "Wonderweave Aerialist" for card in raw["Mainboard"])

    deck = next(d for d in load_decks(seeded, "pauper") if d.player_name == "OmenPlayer")
    assert deck.display["skyward spider"] == "Skyward Spider"
    assert deck.main["skyward spider"] == 4
    assert deck.side["skyward spider"] == 2
    assert deck.display["spider-man, web-slinger"] == "Spider-Man, Web-Slinger"
    assert deck.display["shock"] == "Shock"
    assert "wonderweave aerialist" not in deck.main
    assert "darval, whose web protects" not in deck.main


def test_census_flex_representative_and_art_use_oracle_names(seeded, pauper, tmp_path):
    _insert_card(seeded, SKYWARD_ID, "Skyward Spider", "https://cards.example/Skyward_Spider.jpg")
    _insert_card(
        seeded, WEB_SLINGER_ID, "Spider-Man, Web-Slinger", "https://cards.example/Web_Slinger.jpg"
    )
    _insert_card(seeded, SHOCK_ID, "Shock", "https://cards.example/Shock.jpg")
    cache = tmp_path / "cache"
    _write_league(
        cache,
        [
            (4, "Wonderweave Aerialist"),
            (4, "Skyward Spider"),
            (4, "Darval, Whose Web Protects"),
            (4, "Shock"),
            (4, "Lightning Bolt"),
        ],
    )
    ingest_directory(seeded, cache, pauper)
    rules = load_rules(FIXTURES / "rules_test.yaml")
    classify_database(seeded, rules)

    decks = list(load_decks(seeded, "pauper"))
    census = card_census(decks, {d.id: "burn" for d in decks})
    by_card = {row["card"]: row for row in census["cards"]}
    # Combined printed + oracle copies of the same card count as one census row.
    # Play-rate floor is 5%; this fixture has one list, so the merged card appears.
    assert "Wonderweave Aerialist" not in by_card
    assert "Darval, Whose Web Protects" not in by_card
    skyward = by_card["Skyward Spider"]
    assert skyward["decks"] == 1
    assert skyward["avg_copies"] == 10  # 4 printed + 4 oracle main + 2 printed side

    payload = build_preset(
        seeded, rules, Preset("p", days=30), as_of=AS_OF, generated_at="t", min_archetype_decks=1
    )
    names = json.dumps(payload)
    assert "Wonderweave Aerialist" not in names
    assert "Darval, Whose Web Protects" not in names
    assert "Skyward Spider" in names
    assert "Spider-Man, Web-Slinger" in names

    export_events(seeded, rules, tmp_path / "out", as_of=AS_OF, days=30, generated_at="t")
    images = json.loads((tmp_path / "out" / "card_images.json").read_text())
    assert images["Skyward Spider"] == "https://cards.example/Skyward_Spider.jpg"
    assert "Wonderweave Aerialist" not in images
    event_index = json.loads((tmp_path / "out" / "events.json").read_text())
    event = json.loads(
        (tmp_path / "out" / "events" / f"{event_index['events'][0]['id']}.json").read_text()
    )
    board_names = {card["name"] for card in event["players"][0]["mainboard"]}
    assert "Skyward Spider" in board_names
    assert "Spider-Man, Web-Slinger" in board_names
    assert "Shock" in board_names
    assert "Wonderweave Aerialist" not in board_names
