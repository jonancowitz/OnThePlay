import json
from pathlib import Path

from ontheplay.cli import main
from ontheplay.freshness import (
    newest_event_date,
    newest_event_date_in_dir,
    rebuild_is_older,
)


def test_newest_event_date_prefers_window_until():
    assert newest_event_date({"window": {"until": "2026-12-18"}, "events": [{"date": "2026-11-01"}]}) == "2026-12-18"


def test_newest_event_date_falls_back_to_events():
    assert newest_event_date({"events": [{"date": "2026-12-01"}, {"date": "2026-12-18"}]}) == "2026-12-18"


def test_rebuild_is_older_only_when_the_newest_date_moves_backwards():
    assert rebuild_is_older("2026-12-18", "2026-11-29") is True
    assert rebuild_is_older("2026-12-18", "2026-12-18") is False
    assert rebuild_is_older("2026-12-18", "2026-12-19") is False
    assert rebuild_is_older(None, "2026-11-29") is False
    assert rebuild_is_older("2026-12-18", None) is True


def test_newest_event_date_in_dir_reads_events_json(tmp_path):
    out = tmp_path / "out"
    out.mkdir()
    (out / "events.json").write_text(json.dumps({"window": {"until": "2026-12-18"}}), encoding="utf-8")
    (out / "last_30d.json").write_text(json.dumps({"window": {"until": "2026-11-29"}}), encoding="utf-8")
    assert newest_event_date_in_dir(out) == "2026-12-18"


def test_cli_check_freshness_fails_when_rebuild_is_older(tmp_path, capsys, monkeypatch):
    repo = tmp_path / "repo"
    out = repo / "analytics" / "out"
    out.mkdir(parents=True)
    (out / "events.json").write_text(json.dumps({"window": {"until": "2026-12-18"}}), encoding="utf-8")
    subprocess_run = __import__("subprocess").run
    subprocess_run(["git", "init"], cwd=repo, check=True, capture_output=True)
    subprocess_run(["git", "config", "user.email", "test@example.com"], cwd=repo, check=True, capture_output=True)
    subprocess_run(["git", "config", "user.name", "Test"], cwd=repo, check=True, capture_output=True)
    subprocess_run(["git", "add", "analytics/out/events.json"], cwd=repo, check=True, capture_output=True)
    subprocess_run(["git", "commit", "-m", "committed december"], cwd=repo, check=True, capture_output=True)

    (out / "events.json").write_text(json.dumps({"window": {"until": "2026-11-29"}}), encoding="utf-8")
    monkeypatch.chdir(repo)
    assert main(["check-freshness"]) == 1
    err = capsys.readouterr().err
    assert "older than the committed analytics" in err

    (out / "events.json").write_text(json.dumps({"window": {"until": "2026-12-18"}}), encoding="utf-8")
    assert main(["check-freshness"]) == 0
