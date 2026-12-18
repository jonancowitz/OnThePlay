"""Hybrid archetype classifier: rules first, cosine similarity to centroids second."""

from __future__ import annotations

import json
import math
import sqlite3
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from .decks import Deck, load_decks
from .rules import RuleSet
from .stats import cosine_similarity

SIMILARITY_THRESHOLD = 0.75
MIN_CENTROID_DECKS = 3
RULE = "rule"
SIMILARITY = "similarity"


def unit_vector(vec: dict[str, float]) -> dict[str, float]:
    norm = math.sqrt(sum(v * v for v in vec.values()))
    return {k: v / norm for k, v in vec.items()} if norm else {}


def build_centroids(
    members: dict[str, list[dict[str, float]]], min_decks: int = MIN_CENTROID_DECKS
) -> dict[str, dict[str, float]]:
    """Mean of L2-normalized member vectors, re-normalized, per archetype."""
    centroids: dict[str, dict[str, float]] = {}
    for arch, vectors in members.items():
        if len(vectors) < min_decks:
            continue
        total: dict[str, float] = defaultdict(float)
        for vec in vectors:
            for key, value in unit_vector(vec).items():
                total[key] += value
        centroids[arch] = unit_vector(total)
    return centroids


def nearest_centroid(
    vec: dict[str, float], centroids: dict[str, dict[str, float]]
) -> tuple[str | None, float]:
    best_id, best = None, 0.0
    for arch, centroid in centroids.items():
        sim = cosine_similarity(vec, centroid)
        if sim > best:
            best_id, best = arch, sim
    return best_id, best


@dataclass
class Assignment:
    deck_id: int
    archetype: str | None  # rule id, None when unclassified
    method: str | None  # "rule" | "similarity" | None
    similarity: float | None = None
    nearest: str | None = None


@dataclass
class ClassificationResult:
    assignments: list[Assignment]
    centroids: dict[str, dict[str, float]]
    decks: dict[int, Deck] = field(default_factory=dict)

    def counts(self) -> Counter:
        return Counter(a.method or "unclassified" for a in self.assignments)


def classify_decks(
    decks: list[Deck],
    rules: RuleSet,
    *,
    threshold: float = SIMILARITY_THRESHOLD,
    min_centroid_decks: int = MIN_CENTROID_DECKS,
) -> ClassificationResult:
    """Rules first; otherwise nearest centroid at similarity >= threshold.

    Centroids are built from the decks the rules matched.
    """
    assignments: dict[int, Assignment] = {}
    members: dict[str, list[dict[str, float]]] = defaultdict(list)
    vectors: dict[int, dict[str, float]] = {}
    for deck in decks:
        vec = deck.vector()
        vectors[deck.id] = vec
        rule = rules.classify(deck.main, deck.side)
        if rule is not None:
            assignments[deck.id] = Assignment(deck.id, rule.id, RULE, 1.0, rule.id)
            members[rule.id].append(vec)

    centroids = build_centroids(members, min_centroid_decks)
    for deck in decks:
        if deck.id in assignments:
            continue
        nearest, sim = nearest_centroid(vectors[deck.id], centroids)
        if nearest is not None and sim >= threshold:
            assignments[deck.id] = Assignment(deck.id, nearest, SIMILARITY, sim, nearest)
        else:
            assignments[deck.id] = Assignment(deck.id, None, None, sim, nearest)
    return ClassificationResult(
        assignments=[assignments[d.id] for d in decks],
        centroids=centroids,
        decks={d.id: d for d in decks},
    )


def sync_archetypes(conn: sqlite3.Connection, rules: RuleSet) -> dict[str, int]:
    """Upsert rule archetypes into `archetypes`; returns slug -> row id."""
    from .rules import slugify

    ids: dict[str, int] = {}
    with conn:
        conn.execute("UPDATE archetypes SET is_active = 0 WHERE format = ?", (rules.format,))
        for rule in rules.archetypes:
            conn.execute(
                """INSERT INTO archetypes (format, name, color_identity, is_active)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(format, name) DO UPDATE SET
                       color_identity = excluded.color_identity,
                       is_active = excluded.is_active""",
                (rules.format, rule.name, rule.color_identity, int(rule.active)),
            )
            row = conn.execute(
                "SELECT id FROM archetypes WHERE format = ? AND name = ?", (rules.format, rule.name)
            ).fetchone()
            ids[rule.id] = row[0]
    return ids


def write_assignments(
    conn: sqlite3.Connection, result: ClassificationResult, archetype_ids: dict[str, int]
) -> None:
    with conn:
        conn.executemany(
            "UPDATE decklists SET archetype_id = ? WHERE id = ?",
            [(archetype_ids.get(a.archetype) if a.archetype else None, a.deck_id)
             for a in result.assignments],
        )


def classify_database(
    conn: sqlite3.Connection,
    rules: RuleSet,
    *,
    threshold: float = SIMILARITY_THRESHOLD,
    min_centroid_decks: int = MIN_CENTROID_DECKS,
) -> ClassificationResult:
    """Classify every decklist of the rule set's format and persist the result."""
    decks = list(load_decks(conn, rules.format))
    result = classify_decks(
        decks, rules, threshold=threshold, min_centroid_decks=min_centroid_decks
    )
    write_assignments(conn, result, sync_archetypes(conn, rules))
    return result


def build_unclassified_report(
    conn: sqlite3.Connection,
    result: ClassificationResult,
    rules: RuleSet,
    *,
    threshold: float = SIMILARITY_THRESHOLD,
    top_cards: int = 40,
    sample_size: int = 50,
    generated_at: str | None = None,
) -> dict:
    """Summarize decks no rule or centroid claimed so rules can be improved."""
    names = {r.id: r.name for r in rules.archetypes}
    unclassified = [a for a in result.assignments if a.archetype is None]
    total = len(result.assignments)
    by_method = result.counts()

    card_decks: Counter = Counter()
    display: dict[str, str] = {}
    for a in unclassified:
        deck = result.decks[a.deck_id]
        display.update(deck.display)
        card_decks.update(deck.vector().keys())

    tournament = {
        r[0]: (r[1], r[2])
        for r in conn.execute("SELECT id, name, date FROM tournaments")
    }
    ranked = sorted(unclassified, key=lambda a: -(a.similarity or 0))
    step = max(1, len(ranked) // sample_size) if ranked else 1
    samples = []
    for a in ranked[::step][:sample_size]:
        deck = result.decks[a.deck_id]
        top = sorted(deck.vector().items(), key=lambda kv: (-kv[1], kv[0]))[:10]
        t_name, t_date = tournament.get(deck.tournament_id, (None, None))
        samples.append(
            {
                "decklist_id": deck.id,
                "player": deck.player_name,
                "tournament": t_name,
                "date": t_date,
                "nearest_archetype": names.get(a.nearest),
                "similarity": round(a.similarity or 0.0, 4),
                "top_cards": [{"name": deck.display.get(k, k), "quantity": int(q)} for k, q in top],
            }
        )

    buckets: Counter = Counter()
    for a in unclassified:
        buckets[f"{math.floor((a.similarity or 0.0) * 10) / 10:.1f}"] += 1

    return {
        "format": rules.format,
        "generated_at": generated_at or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "similarity_threshold": threshold,
        "total_decks": total,
        "classified_by_rule": by_method.get(RULE, 0),
        "classified_by_similarity": by_method.get(SIMILARITY, 0),
        "unclassified": len(unclassified),
        "unclassified_share": round(len(unclassified) / total, 4) if total else 0.0,
        "centroid_archetypes": sorted(names[a] for a in result.centroids if a in names),
        "nearest_similarity_histogram": dict(sorted(buckets.items())),
        "top_cards": [
            {"name": display.get(k, k), "decks": n,
             "share": round(n / len(unclassified), 4)}
            for k, n in card_decks.most_common(top_cards)
        ],
        "samples": samples,
    }


def write_json(path: str | Path, payload: dict, *, compact: bool = False) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if compact:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(payload, indent=2, ensure_ascii=False)
    path.write_text(text + "\n", encoding="utf-8")
    return path
