import json
from pathlib import Path

from ontheplay.weekly import build_weekly, week_start
from datetime import date


def _write_event(root: Path, event: dict) -> None:
    events = root / "events"
    events.mkdir(exist_ok=True)
    (events / f"{event['id']}.json").write_text(json.dumps(event), encoding="utf-8")


def test_week_start_is_monday():
    assert week_start(date(2026, 12, 22)) == date(2026, 12, 21)


def test_weekly_share_and_win_rate_follow_site_rules(tmp_path):
    index = {
        "format": "pauper",
        "generated_at": "t",
        "window": {"since": "2026-12-21", "until": "2026-12-22", "days": 2},
        "events": [
            {"id": 1, "source": "MTGO", "date": "2026-12-22", "player_count": 32},
            {"id": 2, "source": "MELEE", "date": "2026-12-22", "player_count": 8},
        ],
    }
    (tmp_path / "events.json").write_text(json.dumps(index), encoding="utf-8")
    _write_event(
        tmp_path,
        {
            "id": 1,
            "source": "MTGO",
            "date": "2026-12-22",
            "player_count": 32,
            "players": [
                {"player": "A", "archetype_id": "burn"},
                {"player": "B", "archetype_id": "faeries"},
                {"player": "C", "archetype_id": "burn"},
                {"player": "D", "archetype_id": None},
            ],
            "pairings": [
                {"player_a": "A", "player_b": "B", "winner": "A", "is_draw": False},
                {"player_a": "C", "player_b": "A", "winner": "C", "is_draw": False},
                {"player_a": "B", "player_b": "D", "winner": None, "is_draw": True},
            ],
        },
    )
    _write_event(
        tmp_path,
        {
            "id": 2,
            "source": "MELEE",
            "date": "2026-12-22",
            "player_count": 8,
            "players": [
                {"player": "E", "archetype_id": "faeries"},
                {"player": "F", "archetype_id": "faeries"},
            ],
            "pairings": [],
        },
    )

    payload = build_weekly(tmp_path)
    assert len(payload["weeks"]) == 1
    week = payload["weeks"][0]
    assert week["start"] == "2026-12-21"
    assert week["partial"] is True

    all_slice = week["slices"]["all|all"]
    assert all_slice["decks"] == 6
    assert all_slice["decks_by_archetype"]["burn"] == 2
    assert all_slice["decks_by_archetype"]["faeries"] == 3
    assert all_slice["decks_by_archetype"]["unclassified"] == 1
    # Mirror and draw stay out. Burn beat Faeries once.
    assert all_slice["matches"]["burn"] == {"wins": 1, "losses": 0}
    assert all_slice["matches"]["faeries"] == {"wins": 0, "losses": 1}

    mtgo = week["slices"]["mtgo|all"]
    assert mtgo["decks"] == 4
    paper_small = week["slices"]["paper|all"]
    assert paper_small["decks"] == 2
    assert "paper|16plus" not in week["slices"]
    assert week["slices"]["mtgo|32plus"]["decks"] == 4
    assert len(payload["days"]) == 1
    assert payload["days"][0]["date"] == "2026-12-22"
    assert payload["days"][0]["slices"]["all|all"]["matches"]["burn"] == {"wins": 1, "losses": 0}
