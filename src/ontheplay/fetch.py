"""Fetch a bounded slice of fbettega/MTG_decklistcache at runtime.

The cache is ~175 MB of JSON, so we do not clone it. One GitHub trees API call
lists every path; we keep the Pauper-looking files inside the date window and
download only those into a git-ignored directory. Nothing here is committed.

Candidate selection is by path (`.../YYYY/MM/DD/<slug>.json` with the format in
the slug). CardsRealm files are kept even when the slug omits the format name,
because some Pauper events use names such as `ritual-de-ter-a-...`. The parser
still checks the format declared inside each file. Pass `--cache-dir` pointing
at a full local clone to scan by in-file format instead.
"""

from __future__ import annotations

import os
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

import requests

from .formats import FormatConfig
from .ingest import path_date

REPO = "fbettega/MTG_decklistcache"
BRANCH = "main"
TREE_URL = f"https://api.github.com/repos/{REPO}/git/trees/{BRANCH}?recursive=1"
RAW_URL = f"https://raw.githubusercontent.com/{REPO}/{BRANCH}/"
DEFAULT_CACHE_DIR = Path("data/decklist-cache")
DEFAULT_WINDOW_DAYS = 30
USER_AGENT = "OnThePlay/0.1 (decklist cache fetcher)"
SUPPORTED_SOURCE_DIRS = ("MTGO", "MTGmelee", "Topdeck", "CardsRealm")
# CardsRealm slugs sometimes omit the format name (`ritual-de-ter-a-...`).
# Keep every CardsRealm JSON in the date window; ingest still checks the
# format declared inside each file.
CONTENT_FORMAT_SOURCE_DIRS = frozenset({"CardsRealm"})


@dataclass
class FetchStats:
    listed: int = 0
    candidates: int = 0
    downloaded: int = 0
    reused: int = 0
    failed: list[str] = field(default_factory=list)


def select_candidate_paths(
    tree_paths: list[str],
    fmt: FormatConfig,
    since: date | None,
    until: date | None,
) -> list[str]:
    """Pick Tournaments/<source>/YYYY/MM/DD/*.json paths that look like `fmt`."""
    needles = {n.casefold().replace(" ", "-") for n in fmt.cache_names}
    selected = []
    for path in tree_paths:
        parts = path.split("/")
        if len(parts) < 3 or parts[0] != "Tournaments" or parts[1] not in SUPPORTED_SOURCE_DIRS:
            continue
        if not path.endswith(".json"):
            continue
        if parts[1] not in CONTENT_FORMAT_SOURCE_DIRS and not any(
            n in parts[-1].casefold() for n in needles
        ):
            continue
        d = path_date(Path(path))
        if d is None:
            continue
        if (since and d < since) or (until and d > until):
            continue
        selected.append(path)
    return sorted(selected)


def _headers() -> dict[str, str]:
    headers = {"User-Agent": USER_AGENT, "Accept": "application/vnd.github+json"}
    token = os.environ.get("GITHUB_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def list_remote_paths(session: requests.Session | None = None) -> list[str]:
    http = session or requests.Session()
    resp = http.get(TREE_URL, headers=_headers(), timeout=60)
    resp.raise_for_status()
    payload = resp.json()
    return [e["path"] for e in payload.get("tree", []) if e.get("type") == "blob"]


def fetch_window(
    dest: str | Path,
    fmt: FormatConfig,
    *,
    since: date | None,
    until: date | None,
    workers: int = 8,
    session: requests.Session | None = None,
) -> FetchStats:
    dest = Path(dest)
    http = session or requests.Session()
    stats = FetchStats()
    all_paths = list_remote_paths(http)
    stats.listed = len(all_paths)
    wanted = select_candidate_paths(all_paths, fmt, since, until)
    stats.candidates = len(wanted)

    def download(rel: str) -> tuple[str, str]:
        target = dest / rel
        if target.exists() and target.stat().st_size > 0:
            return rel, "reused"
        try:
            resp = http.get(RAW_URL + rel, headers={"User-Agent": USER_AGENT}, timeout=60)
            resp.raise_for_status()
        except requests.RequestException:
            return rel, "failed"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(resp.content)
        return rel, "downloaded"

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for rel, outcome in pool.map(download, wanted):
            if outcome == "failed":
                stats.failed.append(rel)
            elif outcome == "reused":
                stats.reused += 1
            else:
                stats.downloaded += 1
    return stats


def window_bounds(window_days: int | None, today: date | None = None) -> tuple[date | None, date | None]:
    """(since, until) for a trailing window; (None, None) means full history."""
    if window_days is None:
        return None, None
    end = today or date.today()
    return end - timedelta(days=window_days), end
