"""Scryfall bulk seeder: fill `cards` with format-legal rows only.

The bulk dump is downloaded at runtime into a git-ignored directory and is
never committed. Only cards legal in the requested format are stored.
"""

from __future__ import annotations

import gzip
import json
import sqlite3
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Iterator

import requests

from .formats import FormatConfig

BULK_INDEX_URL = "https://api.scryfall.com/bulk-data/oracle-cards"
DEFAULT_CARDS_INDEX_URL = "https://api.scryfall.com/bulk-data/default-cards"
DEFAULT_BULK_DIR = Path("data/scryfall")
BULK_MAX_AGE_SECONDS = 24 * 3600
USER_AGENT = "OnThePlay/0.1 (+https://github.com/OnThePlay)"
HEADERS = {"User-Agent": USER_AGENT, "Accept": "application/json;q=0.9,*/*;q=0.8"}
WUBRG = "WUBRG"


@dataclass
class SeedStats:
    cards_seen: int = 0
    cards_stored: int = 0
    cards_marked_illegal: int = 0


def order_colors(colors: Iterable[str] | None) -> str:
    present = set(colors or [])
    return "".join(c for c in WUBRG if c in present)


def _face_values(card: dict, key: str) -> list[str]:
    return [f[key] for f in card.get("card_faces") or [] if f.get(key)]


def _price(card: dict, key: str) -> float | None:
    raw = (card.get("prices") or {}).get(key)
    if raw in (None, ""):
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        return None


def cheapest_printing_prices(cards: Iterable[dict]) -> dict[str, tuple[float | None, float | None]]:
    """Lowest paper USD and MTGO tix for each oracle id across printings.

    Oracle-cards bulk often leaves basics and some staples unpriced because the
    preferred printing has no listing. default-cards has one row per printing.
    """
    cheapest: dict[str, list[float | None]] = {}
    for card in cards:
        oracle_id = card.get("oracle_id")
        if not oracle_id:
            continue
        usd, tix = _price(card, "usd"), _price(card, "tix")
        slot = cheapest.setdefault(oracle_id, [None, None])
        if usd is not None and (slot[0] is None or usd < slot[0]):
            slot[0] = usd
        if tix is not None and (slot[1] is None or tix < slot[1]):
            slot[1] = tix
    return {oid: (vals[0], vals[1]) for oid, vals in cheapest.items()}


def apply_printing_prices(conn: sqlite3.Connection, prices: dict[str, tuple[float | None, float | None]]) -> int:
    """Fill missing card prices from cheaper printings. Returns rows updated."""
    updated = 0
    with conn:
        for oracle_id, (usd, tix) in prices.items():
            row = conn.execute(
                "SELECT price_usd, price_tix FROM cards WHERE oracle_id = ?", (oracle_id,)
            ).fetchone()
            if row is None:
                continue
            new_usd = row["price_usd"] if row["price_usd"] is not None else usd
            new_tix = row["price_tix"] if row["price_tix"] is not None else tix
            # Prefer the cheaper printing when both exist: a 75 estimate should not
            # jump because the oracle bulk picked an expensive default printing.
            if usd is not None and (new_usd is None or usd < new_usd):
                new_usd = usd
            if tix is not None and (new_tix is None or tix < new_tix):
                new_tix = tix
            if new_usd != row["price_usd"] or new_tix != row["price_tix"]:
                conn.execute(
                    "UPDATE cards SET price_usd = ?, price_tix = ? WHERE oracle_id = ?",
                    (new_usd, new_tix, oracle_id),
                )
                updated += 1
    return updated


def _image_uri(card: dict) -> str | None:
    uris = card.get("image_uris")
    if not uris:
        for face in card.get("card_faces") or []:
            if face.get("image_uris"):
                uris = face["image_uris"]
                break
    if not uris:
        return None
    return uris.get("normal") or uris.get("large") or uris.get("small")


def card_to_row(card: dict) -> dict:
    """Flatten a Scryfall oracle card object into a `cards` row."""
    mana_cost = card.get("mana_cost")
    if not mana_cost:
        mana_cost = " // ".join(_face_values(card, "mana_cost")) or None

    colors = card.get("colors")
    if colors is None:
        colors = [c for f in card.get("card_faces") or [] for c in f.get("colors") or []]

    return {
        "oracle_id": card["oracle_id"],
        "name": card["name"],
        "mana_cost": mana_cost,
        "cmc": float(card.get("cmc") or 0),
        "type_line": card.get("type_line"),
        "colors": order_colors(colors),
        "color_identity": order_colors(card.get("color_identity")),
        "image_uri": _image_uri(card),
        "scryfall_uri": card.get("scryfall_uri"),
        "price_usd": _price(card, "usd"),
        "price_tix": _price(card, "tix"),
    }


def is_legal(card: dict, legality_key: str) -> bool:
    return (card.get("legalities") or {}).get(legality_key) == "legal"


def seed_cards(
    conn: sqlite3.Connection, cards: Iterable[dict], fmt: FormatConfig
) -> SeedStats:
    """Upsert legal cards; mark previously stored cards that are no longer legal.

    Rows are never deleted so decklist_cards foreign keys stay valid.
    """
    stats = SeedStats()
    seen_ids: set[str] = set()
    rows = []
    for card in cards:
        stats.cards_seen += 1
        if "oracle_id" not in card or not is_legal(card, fmt.scryfall_legality_key):
            continue
        row = card_to_row(card)
        if row["oracle_id"] in seen_ids:
            continue
        seen_ids.add(row["oracle_id"])
        rows.append(row)

    with conn:
        conn.executemany(
            """
            INSERT INTO cards (oracle_id, name, mana_cost, cmc, type_line, colors,
                               color_identity, image_uri, scryfall_uri, price_usd, price_tix,
                               pauper_legal)
            VALUES (:oracle_id, :name, :mana_cost, :cmc, :type_line, :colors,
                    :color_identity, :image_uri, :scryfall_uri, :price_usd, :price_tix, 1)
            ON CONFLICT(oracle_id) DO UPDATE SET
                name = excluded.name,
                mana_cost = excluded.mana_cost,
                cmc = excluded.cmc,
                type_line = excluded.type_line,
                colors = excluded.colors,
                color_identity = excluded.color_identity,
                image_uri = excluded.image_uri,
                scryfall_uri = excluded.scryfall_uri,
                price_usd = excluded.price_usd,
                price_tix = excluded.price_tix,
                pauper_legal = 1
            """,
            rows,
        )
        existing = {r[0] for r in conn.execute("SELECT oracle_id FROM cards WHERE pauper_legal = 1")}
        stale = sorted(existing - seen_ids)
        conn.executemany(
            "UPDATE cards SET pauper_legal = 0 WHERE oracle_id = ?", [(i,) for i in stale]
        )
    stats.cards_stored = len(rows)
    stats.cards_marked_illegal = len(stale)
    return stats


def iter_bulk_file(path: str | Path) -> Iterator[dict]:
    """Yield card objects from a bulk file: JSON array, JSONL, or either gzipped."""
    path = Path(path)
    opener = gzip.open if path.suffix == ".gz" else open
    inner = path.name[:-3] if path.suffix == ".gz" else path.name
    with opener(path, "rt", encoding="utf-8") as fh:
        if inner.endswith(".jsonl"):
            for line in fh:
                line = line.strip()
                if line:
                    yield json.loads(line)
            return
        data = json.load(fh)
    if not isinstance(data, list):
        raise ValueError(f"{path} is not a Scryfall bulk array")
    yield from data


def load_bulk_file(path: str | Path) -> list[dict]:
    return list(iter_bulk_file(path))


def _fresh(path: Path) -> bool:
    return path.exists() and time.time() - path.stat().st_mtime < BULK_MAX_AGE_SECONDS


def download_bulk(
    dest_dir: str | Path = DEFAULT_BULK_DIR,
    *,
    refresh: bool = False,
    session: requests.Session | None = None,
    index_url: str = BULK_INDEX_URL,
    stem: str = "oracle-cards",
) -> Path:
    """Download a Scryfall bulk dump (reusing a <24h-old copy).

    Uses the plain JSON array when the bulk-data index offers one, otherwise the
    gzipped JSONL file.
    """
    dest_dir = Path(dest_dir)
    dest_dir.mkdir(parents=True, exist_ok=True)
    known = [dest_dir / f"{stem}.json", dest_dir / f"{stem}.jsonl.gz"]
    if not refresh:
        for path in known:
            if _fresh(path):
                return path

    http = session or requests.Session()
    meta = http.get(index_url, headers=HEADERS, timeout=30)
    meta.raise_for_status()
    info = meta.json()
    if info.get("download_uri"):
        url, dest = info["download_uri"], known[0]
    elif info.get("jsonl_download_uri"):
        url, dest = info["jsonl_download_uri"], known[1]
    else:
        raise RuntimeError("Scryfall bulk-data index has no download URI")

    tmp = dest.with_name(dest.name + ".part")
    with http.get(url, headers=HEADERS, stream=True, timeout=120) as resp:
        resp.raise_for_status()
        with open(tmp, "wb") as fh:
            for chunk in resp.iter_content(chunk_size=1 << 20):
                fh.write(chunk)
    tmp.replace(dest)
    return dest


def seed_from_scryfall(
    conn: sqlite3.Connection,
    fmt: FormatConfig,
    *,
    bulk_file: str | Path | None = None,
    bulk_dir: str | Path = DEFAULT_BULK_DIR,
    refresh: bool = False,
) -> SeedStats:
    path = Path(bulk_file) if bulk_file else download_bulk(bulk_dir, refresh=refresh)
    stats = seed_cards(conn, iter_bulk_file(path), fmt)
    # Local fixture files stay self-contained. Live seeds also read default-cards
    # so basics and other oracle rows with no preferred-printing price can still
    # be estimated from the cheapest listed printing.
    if bulk_file is None:
        printings = download_bulk(
            bulk_dir, refresh=refresh, index_url=DEFAULT_CARDS_INDEX_URL, stem="default-cards"
        )
        apply_printing_prices(conn, cheapest_printing_prices(iter_bulk_file(printings)))
    return stats
