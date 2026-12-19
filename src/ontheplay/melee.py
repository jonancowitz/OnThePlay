"""Fetch Melee deck-page titles for stored anchor_uri values.

Only the text of the page's `.decklist-title` element is kept. HTML is never
written to disk. Melee returns 403 to a plain client, so a browser User-Agent is
sent.
"""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path

import requests

BROWSER_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)
DECKLIST_URL = "https://melee.gg/Decklist/View/{id}"
_GUID = re.compile(r"melee\.gg/Decklist/View/([0-9a-fA-F-]{36})", re.IGNORECASE)


def decklist_id(anchor_uri: str | None) -> str | None:
    """The decklist GUID in a Melee deck URL, lower-cased, else None."""
    match = _GUID.search(anchor_uri or "")
    return match.group(1).lower() if match else None


class _TitleParser(HTMLParser):
    """Collect the text of the first real element with class `decklist-title`.

    The page also carries `decklist-title` inside mustache <script> templates;
    those hold `{{...}}` placeholders and no element text, so they are skipped.
    """

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title: str | None = None
        self._depth = 0
        self._parts: list[str] = []
        self._in_script = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script":
            self._in_script += 1
            return
        if self._in_script or self.title is not None:
            return
        if self._depth:
            self._depth += 1
        elif "decklist-title" in (attrs.get("class") or "").split():
            self._depth = 1

    def handle_endtag(self, tag):
        if tag == "script":
            self._in_script = max(0, self._in_script - 1)
            return
        if self._depth:
            self._depth -= 1
            if not self._depth:
                text = " ".join("".join(self._parts).split())
                self.title = text or None
                self._parts = []

    def handle_data(self, data):
        if self._depth and not self._in_script:
            self._parts.append(data)


def extract_decklist_title(html: str) -> str | None:
    parser = _TitleParser()
    parser.feed(html)
    return parser.title


def fetch_title(
    guid: str, session: requests.Session, *, retries: int = 2, timeout: int = 30
) -> tuple[str | None, bool]:
    """(title, ok). ok is False when the page could not be fetched at all."""
    for attempt in range(retries + 1):
        try:
            resp = session.get(
                DECKLIST_URL.format(id=guid), headers={"User-Agent": BROWSER_UA}, timeout=timeout
            )
        except requests.RequestException:
            resp = None
        if resp is not None and resp.status_code == 200:
            return extract_decklist_title(resp.text), True
        if resp is not None and resp.status_code in (403, 404, 410):
            break
        time.sleep(1.5 * (attempt + 1))
    return None, False


def load_cache(path: str | Path) -> dict[str, str | None]:
    path = Path(path)
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8")).get("titles", {})


def save_cache(path: str | Path, titles: dict[str, str | None]) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {"titles": dict(sorted(titles.items()))}
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")


def fetch_titles(
    guids: list[str],
    cache: dict[str, str | None],
    *,
    session: requests.Session | None = None,
    workers: int = 4,
    delay: float = 0.2,
) -> tuple[dict[str, str | None], set[str]]:
    """Fetch titles for GUIDs not yet cached.

    Returns (cache with new results added, GUIDs whose fetch failed). A page that
    loads but has no title is cached as None so it is not fetched again.
    """
    http = session or requests.Session()
    todo = [g for g in dict.fromkeys(guids) if g not in cache]
    failed: set[str] = set()
    updated = dict(cache)

    def work(guid: str):
        time.sleep(delay)
        return guid, *fetch_title(guid, http)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for guid, title, ok in pool.map(work, todo):
            if ok:
                updated[guid] = title
            else:
                failed.add(guid)
    return updated, failed
