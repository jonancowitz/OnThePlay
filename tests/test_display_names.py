import json
import sqlite3
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from ontheplay import cli, db
from ontheplay.display_names import (
    HARDCODED_DISPLAY_LABELS,
    Cluster,
    apply_hardcoded_display_labels,
    build_display_names,
    card_colors,
    iso_week,
    previous_week,
    validate_for_cluster,
    window_bounds,
)
from ontheplay.lexicon import AFFINITY_CARDS, FAMILIES, parse_title, rule_name_problems
from ontheplay.melee import (
    BROWSER_UA,
    decklist_id,
    extract_decklist_title,
    fetch_title,
    fetch_titles,
)
from ontheplay.names import normalize_name
from ontheplay.rules import load_rules, parse_rules

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize(
    "title, colors, families",
    [
        ("Dimir Faeries", "UB", ("faeries",)),
        ("Mono-Blue Faeries", "U", ("faeries",)),
        ("mono blue faeries", "U", ("faeries",)),
        ("Gruul Ruby Storm", "RG", ("storm",)),
        ("Ruby Storm", "R", ("storm",)),
        ("Grixis Affinity", "UBR", ("affinity",)),
        ("Jund Wildfire", "BRG", ("wildfire",)),
        ("Temur Monster Tron", "URG", ("tron",)),
        ("Mardu Cycling Storm", "BRW", ("storm",)),
        ("Bant Elves", "WUG", ("elves",)),
        ("Abzan Wildfire", "WBG", ("wildfire",)),
    ],
)
def test_color_plus_family_parses(title, colors, families):
    parsed = parse_title(title)
    assert parsed.ok
    assert set(parsed.colors) == set(colors)
    assert parsed.families == families


@pytest.mark.parametrize(
    "title, reason",
    [
        ("Selesnya", "color_only"),
        ("Izzet", "color_only"),
        ("Mono-Green", "color_only"),
        ("Faeries", "no_color"),
        ("W-U-B-R-G Wildfire", "no_color"),
        ("Dimir non Affinity", "negated_family"),
        ("Esper Non-Affinity", "negated_family"),
    ],
)
def test_titles_that_are_dropped(title, reason):
    parsed = parse_title(title)
    assert not parsed.ok and parsed.reason == reason


@pytest.mark.parametrize(
    "title, colors, families",
    [
        ("Golgari Gardens", "BG", ()),
        ("Golgari Pestilence", "BG", ()),
        ("Mono-Red Aggro", "R", ()),
        ("Abzan en-Kor Combo", "WBG", ()),
        ("Dimir Faeries Gardens", "UB", ("faeries",)),
    ],
)
def test_unknown_second_word_is_allowed(title, colors, families):
    parsed = parse_title(title)
    assert parsed.ok and set(parsed.colors) == set(colors) and parsed.families == families


def test_non_rejects_only_the_family_it_precedes():
    parsed = parse_title("Esper non Affinity Faeries")
    assert parsed.ok and parsed.families == ("faeries",)


def test_non_family_in_a_cluster_that_plays_it_rejects_the_title():
    parsed = parse_title("Dimir non Affinity Gardens")
    assert parsed.ok and parsed.negated == ("affinity",) and parsed.families == ()
    affinity = cluster("UB", [["Thoughtcast"]] * 4)
    other = cluster("UB", [["Counterspell"]] * 4)
    assert validate_for_cluster(parsed, "s", affinity)[1] == "family_negated"
    assert validate_for_cluster(parsed, "s", other)[0]


def test_redundant_repeat_of_a_mono_color_is_collapsed_and_votes_merge():
    a, b = parse_title("Mono-White White Weenie"), parse_title("mono white  weenie")
    assert a.label == "Mono-White Weenie" and a.key == b.key
    assert parse_title("Mono-Red Rally").key == parse_title("Mono Red Rally").key


def test_ruby_is_red_and_color_words_are_complete():
    assert parse_title("Ruby Storm").colors == "R"
    for word, letters in [("azorius", "WU"), ("simic", "GU"), ("bant", "WUG"), ("naya", "WRG"),
                          ("sultai", "UBG"), ("temur", "URG")]:
        assert set(parse_title(f"{word} Tron").colors) == set(letters)


def test_affinity_means_affinity_for_artifacts_cards():
    assert {"Thoughtcast", "Myr Enforcer", "Frogmite"} <= AFFINITY_CARDS
    assert "Atog" not in AFFINITY_CARDS  # not an affinity-for-artifacts card
    assert FAMILIES["affinity"].cards == AFFINITY_CARDS
    assert FAMILIES["wildfire"].cards == frozenset({"Cleansing Wildfire"})


def test_mana_symbols_drive_card_colors_and_hybrids_claim_nothing():
    assert card_colors("{1}{R}{R}", "Instant", "R") == "RR"
    assert card_colors("{G/U}", "Creature", "GU") == ""
    assert card_colors("", "Land", "WU") == "WU"
    assert card_colors("{1}{W}{U}", "Creature", "WU") == "WU"


def cluster(colors, decks):
    return Cluster([{normalize_name(c) for c in d} for d in decks], colors)


def test_named_color_missing_from_cluster_rejects_and_extra_color_warns():
    decks = [["Cleansing Wildfire"]] * 4
    esper = parse_title("Esper Wildfire")
    ok, reason, _ = validate_for_cluster(esper, "jund-wildfire", cluster("BRG", decks))
    assert not ok and reason == "color_not_in_cluster"
    ok, reason, warnings = validate_for_cluster(parse_title("Rakdos Wildfire"), "x", cluster("BRG", decks))
    assert ok and warnings == ["extra_color"]
    ok, _, warnings = validate_for_cluster(parse_title("Jund Wildfire"), "x", cluster("BRG", decks))
    assert ok and warnings == []


def test_family_word_must_match_the_clusters_cards():
    faeries = parse_title("Dimir Faeries")
    yes = cluster("UB", [["Spellstutter Sprite"]] * 3 + [["Island"]])
    no = cluster("UB", [["Counterspell"]] * 4)
    assert validate_for_cluster(faeries, "s", yes)[0]
    assert validate_for_cluster(faeries, "s", no)[1] == "family_not_in_cluster"


def test_weenie_only_confirms_the_white_weenie_rule():
    weenie = parse_title("Mono-White Weenie")
    c = cluster("W", [["Battle Screech"]] * 3)
    assert validate_for_cluster(weenie, "white-weenie", c)[0]
    assert validate_for_cluster(weenie, "mono-white-rally", c)[1] == "family_reserved"


def test_storm_clusters_with_different_colors_stay_apart():
    storm = parse_title("Gruul Ruby Storm")
    gruul = cluster("RG", [["Seething Song"]] * 3)
    blue = cluster("U", [["Seething Song"]] * 3)
    assert validate_for_cluster(storm, "gruul-storm", gruul)[0]
    assert validate_for_cluster(storm, "other", blue)[1] == "color_not_in_cluster"


# --- Melee page fetch ---------------------------------------------------------

PAGE = """<html><body>
<script id="t" type="x-tmpl-mustache"><div class="decklist-title" type="x-tmpl-mustache"><a>{{Decklist.Name}}</a></div></script>
<div class="decklist-header"><div class="decklist-title">Dimir &amp; Faeries</div></div>
<div class="decklist-title">Not the first</div>
</body></html>"""


def test_title_is_the_text_of_the_first_real_decklist_title():
    assert extract_decklist_title(PAGE) == "Dimir & Faeries"
    assert extract_decklist_title("<div class='x'>no title</div>") is None
    assert extract_decklist_title('<div class="decklist-title">  </div>') is None


def test_decklist_id_from_anchor_uri():
    guid = "9d0bcf39-c737-484e-96d7-b510010b0e01"
    assert decklist_id(f"https://melee.gg/Decklist/View/{guid.upper()}") == guid
    assert decklist_id("https://melee.gg/Tournament/View/1") is None
    assert decklist_id(None) is None


class FakeSession:
    def __init__(self, pages):
        self.pages, self.calls = pages, []

    def get(self, url, headers=None, timeout=None):
        self.calls.append((url, headers))
        guid = url.rsplit("/", 1)[-1]
        status, body = self.pages.get(guid, (403, ""))
        return type("R", (), {"status_code": status, "text": body})()


def test_fetch_uses_browser_user_agent_and_reports_failures():
    ok, blocked = "a" * 8 + "-0000-0000-0000-" + "0" * 12, "b" * 8 + "-0000-0000-0000-" + "1" * 12
    session = FakeSession({ok: (200, PAGE)})
    assert fetch_title(ok, session) == ("Dimir & Faeries", True)
    assert fetch_title(blocked, session, retries=0) == (None, False)
    assert all(h["User-Agent"] == BROWSER_UA for _, h in session.calls)
    assert "Mozilla" in BROWSER_UA


def test_fetch_titles_skips_cached_and_does_not_cache_failures():
    ok, bad, cached = "a" * 8 + "-0000-0000-0000-" + "0" * 12, "b" * 8 + "-0000-0000-0000-" + "1" * 12, "c" * 36
    session = FakeSession({ok: (200, PAGE), bad: (403, "")})
    titles, failed = fetch_titles([ok, bad, cached], {cached: "Old Title"}, session=session, workers=1, delay=0)
    assert titles[ok] == "Dimir & Faeries" and titles[cached] == "Old Title"
    assert bad not in titles and failed == {bad}
    assert len(session.calls) == 2  # cached GUID never fetched


# --- Voting ------------------------------------------------------------------

def guid(n):
    return f"{n:08d}-0000-0000-0000-{n:012d}"


def make_db(titles_by_slug, unclassified=0):
    """In-memory DB with Melee decks classified into given slugs. Returns (conn, rules, titles)."""
    conn = db.connect(":memory:")
    conn.execute(
        "INSERT INTO cards (oracle_id, name, mana_cost, cmc, type_line, colors, color_identity, pauper_legal) "
        "VALUES ('o1', 'Spellstutter Sprite', '{1}{U}', 2, 'Creature', 'U', 'U', 1), "
        "('o2', 'Cleansing Wildfire', '{1}{R}', 2, 'Sorcery', 'R', 'R', 1), "
        "('o3', 'Island', '', 0, 'Basic Land — Island', '', 'U', 1)"
    )
    conn.execute(
        "INSERT INTO tournaments (id, external_id, name, format, source, date, player_count, has_pairings) "
        "VALUES (1, 'u1', 'Melee Open', 'pauper', 'MELEE', '2026-11-20', 32, 1)"
    )
    rules = parse_rules({"archetypes": [
        {"name": "Mono-Blue Faeries", "color_identity": "U", "required_cards": ["Spellstutter Sprite"]},
        {"name": "Jund Wildfire", "color_identity": "BRG", "required_cards": ["Cleansing Wildfire"]},
    ]})
    from ontheplay.classifier import sync_archetypes

    ids = sync_archetypes(conn, rules)
    titles, n = {}, 0
    for slug, ts in titles_by_slug.items():
        card = "Spellstutter Sprite" if slug == "mono-blue-faeries" else "Cleansing Wildfire"
        for title in ts:
            n += 1
            raw = {"Player": f"p{n}", "AnchorUri": f"https://melee.gg/Decklist/View/{guid(n)}",
                   "Mainboard": [{"Count": 4, "CardName": card}], "Sideboard": []}
            conn.execute(
                "INSERT INTO decklists (tournament_id, player_name, archetype_id, raw_json) VALUES (1, ?, ?, ?)",
                (f"p{n}", ids[slug], json.dumps(raw)),
            )
            titles[guid(n)] = title
    for _ in range(unclassified):
        n += 1
        raw = {"Player": f"p{n}", "AnchorUri": f"https://melee.gg/Decklist/View/{guid(n)}",
               "Mainboard": [{"Count": 4, "CardName": "Spellstutter Sprite"}], "Sideboard": []}
        conn.execute("INSERT INTO decklists (tournament_id, player_name, raw_json) VALUES (1, ?, ?)",
                     (f"p{n}", json.dumps(raw)))
        titles[guid(n)] = "Mono-Blue Faeries"
    conn.commit()
    return conn, rules, titles


WEEK1, WEEK2 = date(2026, 11, 22), date(2026, 11, 29)
NOW = datetime(2026, 12, 1, tzinfo=timezone.utc)


def run(conn, rules, titles, as_of, previous=None, failed=frozenset()):
    return build_display_names(conn, rules, titles, set(failed), as_of=as_of, previous=previous, now=NOW)


def test_weeks_and_window():
    assert iso_week(date(2026, 11, 29)) == "2026-W48" and previous_week("2026-W01") == "2025-W52"
    assert window_bounds(date(2026, 11, 29)) == ("2026-10-01", "2026-11-29")


def test_label_needs_three_votes_and_two_consecutive_leading_weeks():
    conn, rules, titles = make_db({
        "mono-blue-faeries": ["Mono Blue Faeries", "Mono-Blue Faeries", "mono-blue faeries", "Mono-Blue Faeries"],
        "jund-wildfire": ["Jund Wildfire", "Jund Wildfire"],
    })
    w1 = run(conn, rules, titles, WEEK1)
    f1 = w1["labels"]["mono-blue-faeries"]
    assert f1["leader"] == {"title": "Mono-Blue Faeries", "decks": 4}  # spellings vote together
    assert f1["display_label"] == "Mono-Blue Faeries" and f1["label_source"] == "rule"  # one week only
    assert w1["labels"]["jund-wildfire"]["leader"] is None  # 2 votes < 3
    w2 = run(conn, rules, titles, WEEK2, previous=w1)
    assert w2["labels"]["mono-blue-faeries"]["label_source"] == "melee"
    assert w2["labels"]["jund-wildfire"]["label_source"] == "rule"
    assert w2["labels"]["jund-wildfire"]["display_label"] == "Jund Wildfire"


def test_rerun_in_the_same_week_does_not_advance_the_streak():
    conn, rules, titles = make_db({"mono-blue-faeries": ["Mono-Blue Faeries"] * 4})
    first = run(conn, rules, titles, WEEK2)
    again = run(conn, rules, titles, WEEK2, previous=first)
    assert again["labels"]["mono-blue-faeries"]["label_source"] == "rule"
    assert list(again["labels"]["mono-blue-faeries"]["history"]) == ["2026-W48"]


def test_a_week_with_a_different_leader_resets_the_label():
    conn, rules, titles = make_db({"mono-blue-faeries": ["Mono-Blue Faeries"] * 4})
    w1 = run(conn, rules, titles, WEEK1)
    # next week the same decks are titled differently
    other = {g: "Dimir Faeries" for g in titles}
    w2 = run(conn, rules, other, WEEK2, previous=w1)
    entry = w2["labels"]["mono-blue-faeries"]
    assert entry["leader"] is None or entry["leader"]["title"] != "Mono-Blue Faeries"
    assert entry["label_source"] == "rule"


def test_unclassified_decks_never_vote():
    conn, rules, titles = make_db({"jund-wildfire": []}, unclassified=5)
    out = run(conn, rules, titles, WEEK2)
    assert out["stats"]["unclassified_skipped"] == 5
    assert all(v["leader"] is None for v in out["labels"].values())


def test_failed_fetch_keeps_last_weeks_label():
    conn, rules, titles = make_db({"mono-blue-faeries": ["Mono-Blue Faeries"] * 4})
    w1 = run(conn, rules, titles, WEEK1)
    w2 = run(conn, rules, titles, WEEK2, previous=w1)
    assert w2["labels"]["mono-blue-faeries"]["label_source"] == "melee"
    lost = {g: t for g, t in titles.items()}
    failing = next(iter(lost))
    del lost[failing]
    w3 = run(conn, rules, lost, date(2026, 12, 6), previous=w2, failed={failing})
    kept = w3["labels"]["mono-blue-faeries"]
    assert kept["display_label"] == "Mono-Blue Faeries" and kept["kept_previous"] is True
    assert kept["history"] == w2["labels"]["mono-blue-faeries"]["history"]


def test_cluster_validation_blocks_wrong_color_titles_in_a_cluster():
    conn, rules, titles = make_db({"mono-blue-faeries": ["Esper Faeries"] * 4})
    out = run(conn, rules, titles, WEEK2)
    entry = out["labels"]["mono-blue-faeries"]
    assert entry["leader"] is None and entry["counts"]["rejected_color_not_in_cluster"] == 4


def test_label_does_not_depend_on_event_size_or_presets():
    conn, rules, titles = make_db({"mono-blue-faeries": ["Mono-Blue Faeries"] * 4})
    conn.execute("UPDATE tournaments SET player_count = 8")  # below every player floor
    out = run(conn, rules, titles, WEEK2)
    assert out["labels"]["mono-blue-faeries"]["leader"]["decks"] == 4
    assert out["window"] == {"since": "2026-10-01", "until": "2026-11-29", "days": 60, "events": "all"}


# --- lint-rules --------------------------------------------------------------

def test_lint_catches_name_color_and_anchor_disagreements():
    assert rule_name_problems("Dimir Faeries", "x", "UB", {"Spellstutter Sprite"}) == []
    assert rule_name_problems("Mono-Blue Faeries", "x", "UB", {"Spellstutter Sprite"})  # extra B
    assert rule_name_problems("Izzet Faeries", "x", "UB", {"Spellstutter Sprite"})  # wrong colors
    assert rule_name_problems("Jund Wildfire", "x", "BRG", {"Lightning Bolt"})  # no anchor card
    assert rule_name_problems("Gruul Storm", "x", "RG", {"Seething Song"}) == []
    assert rule_name_problems("Mono-Red Weenie", "mono-red", "R", {"Battle Screech"})  # reserved
    assert rule_name_problems("Hawks", "x", "WB", set()) == []  # nothing recognized: nothing to check


def test_shipped_rules_pass_the_name_lint():
    rules = load_rules(ROOT / "archetype_rules.yaml")
    for rule in rules.archetypes:
        cards = {r.card for r in rule.required_cards} | {c for g in rule.required_any for c in g.cards}
        assert rule_name_problems(rule.name, rule.id, rule.color_identity, cards) == [], rule.id


def test_lint_command_fails_on_a_mismatched_name(tmp_path, capsys):
    bad = tmp_path / "rules.yaml"
    bad.write_text(
        "format: pauper\narchetypes:\n"
        "  - name: Mono-Blue Faeries\n    color_identity: UB\n    required_cards: [Spellstutter Sprite]\n"
    )
    assert cli.main(["--db", str(tmp_path / "x.sqlite"), "lint-rules", "--rules", str(bad)]) == 1
    assert "do not match color_identity" in capsys.readouterr().err
    assert cli.main(["--db", str(tmp_path / "x.sqlite"), "lint-rules"]) == 0


def test_registered_title_with_an_unknown_word_beats_the_rule_name():
    conn, rules, titles = make_db({
        "mono-blue-faeries": ["Mono-Blue Gardens"] * 4 + ["Mono-Blue Tempo", "Mono-Blue"],
    })
    w1 = run(conn, rules, titles, WEEK1)
    entry = w1["labels"]["mono-blue-faeries"]
    assert entry["leader"] == {"title": "Mono-Blue Gardens", "decks": 4}
    assert entry["counts"]["parsed_free_form"] == 5 and entry["counts"]["dropped_color_only"] == 1
    assert entry["label_source"] == "rule"  # first week
    w2 = run(conn, rules, titles, WEEK2, previous=w1)
    final = w2["labels"]["mono-blue-faeries"]
    assert (final["display_label"], final["label_source"]) == ("Mono-Blue Gardens", "melee")
    assert final["rule_name"] == "Mono-Blue Faeries"


def test_missing_color_in_cluster_still_rejects_free_form_titles():
    conn, rules, titles = make_db({"mono-blue-faeries": ["Esper Gardens"] * 4})
    entry = run(conn, rules, titles, WEEK2)["labels"]["mono-blue-faeries"]
    assert entry["leader"] is None and entry["counts"]["rejected_color_not_in_cluster"] == 4


def test_hardcoded_labels_win_over_the_weekly_vote():
    labels = {
        "affinity": {"display_label": "Affinity", "label_source": "rule", "rule_name": "Affinity"},
        "golgari-dread-return": {
            "display_label": "Golgari Dread Return",
            "label_source": "rule",
            "rule_name": "Golgari Dread Return",
        },
        "boros-eidolons": {
            "display_label": "Boros Eidolons",
            "label_source": "rule",
            "rule_name": "Boros Eidolons",
        },
        "golgari-spy-combo": {
            "display_label": "Golgari Spy Combo",
            "label_source": "rule",
            "rule_name": "Golgari Spy Combo",
        },
        "mono-green-elves": {
            "display_label": "Mono-Green Elves",
            "label_source": "rule",
            "rule_name": "Mono-Green Elves",
        },
    }
    apply_hardcoded_display_labels(labels)
    assert labels["affinity"]["display_label"] == "Esper Affinity"
    assert labels["affinity"]["label_source"] == "hardcoded"
    assert labels["golgari-dread-return"]["display_label"] == "Dredge"
    assert labels["golgari-dread-return"]["label_source"] == "hardcoded"
    assert labels["boros-eidolons"]["display_label"] == "Inside Out Combo"
    assert labels["boros-eidolons"]["label_source"] == "hardcoded"
    assert labels["golgari-spy-combo"]["display_label"] == "Golgari Spy Combo"
    assert labels["mono-green-elves"]["display_label"] == "Mono-Green Elves"
    assert "golgari-spy-combo" not in HARDCODED_DISPLAY_LABELS
    assert "mono-green-elves" not in HARDCODED_DISPLAY_LABELS
    assert HARDCODED_DISPLAY_LABELS["green-tron"] == "Monster Tron"


def test_committed_display_names_carry_the_hardcoded_labels():
    payload = json.loads((ROOT / "analytics" / "names" / "display_names.json").read_text())
    labels = payload["labels"]
    for slug, name in HARDCODED_DISPLAY_LABELS.items():
        assert labels[slug]["display_label"] == name, slug
        assert labels[slug]["label_source"] == "hardcoded", slug
    assert labels["golgari-dread-return"]["display_label"] == "Dredge"
    assert labels["boros-eidolons"]["display_label"] == "Inside Out Combo"
    assert labels["mono-green-elves"]["display_label"] == "Mono-Green Elves"
    spy = labels.get("golgari-spy-combo")
    if spy:
        assert spy["display_label"] != "Dredge"
