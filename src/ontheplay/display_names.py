"""Weekly display-label suggestions from Melee deck titles.

For each archetype cluster the rules already assigned, the modal registered Melee
title (a color word plus any other word) becomes the display label once it has led
the cluster for at least three decks and two consecutive weeks. The rule name is
only the fallback. Nothing here edits archetype_rules.yaml or
classifies a deck, and the vote always uses the 60-day, all-events set so the
label does not move with the UI's window or player floor.
"""

from __future__ import annotations

import json
import re
import sqlite3
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any

from .analytics import _archetype_infos
from .decks import load_decks
from .lexicon import FAMILIES, parse_title
from .melee import decklist_id
from .names import normalize_name
from .rules import RuleSet

WINDOW_DAYS = 60
MIN_VOTES = 3
LEAD_WEEKS = 2
FAMILY_MIN_SHARE = 0.5
COLOR_MIN_SHARE = 0.25
HISTORY_WEEKS = 8

# Hand-set labels. These win over the weekly Melee vote so a later run cannot
# restore the rule name or a different registered title. Keep archetype keys
# unchanged. golgari-spy-combo stays Golgari Spy Combo.
HARDCODED_DISPLAY_LABELS: dict[str, str] = {
    "mono-red-snacker": "Mono-Red Madness",
    "boros-snacker": "Boros Moxite",
    "mono-red-goblins": "Mono-Red Rally",
    "green-tron": "Monster Tron",
    "affinity": "Esper Affinity",
    "golgari-lembas": "Golgari Food",
    "tron": "Pactdoll Tron",
    "mono-blue-flicker": "UWx Familiars",
    "simic-fog": "Turbo Fog",
    "mono-black-aristocrats": "Mono Black Sac",
    "green-ramp": "Gruul Ponza",
    "golgari-dread-return": "Dredge",
    "boros-eidolons": "Inside Out Combo",
}


def iso_week(day: date) -> str:
    year, week, _ = day.isocalendar()
    return f"{year}-W{week:02d}"


def previous_week(week: str) -> str:
    year, num = week.split("-W")
    monday = date.fromisocalendar(int(year), int(num), 1)
    return iso_week(monday - timedelta(days=7))


def window_bounds(as_of: date) -> tuple[str, str]:
    return (as_of - timedelta(days=WINDOW_DAYS - 1)).isoformat(), as_of.isoformat()


@dataclass(frozen=True)
class MeleeDeck:
    deck_id: int
    guid: str
    slug: str | None


def melee_decks(
    conn: sqlite3.Connection, rules: RuleSet, since: str, until: str
) -> list[MeleeDeck]:
    """Melee decks in the window (every event, any size) with a deck-page GUID."""
    row_to_slug, _ = _archetype_infos(conn, rules)
    out = []
    for row in conn.execute(
        """SELECT d.id, d.archetype_id, d.raw_json FROM decklists d
           JOIN tournaments t ON t.id = d.tournament_id
           WHERE t.format = ? AND t.source = 'MELEE' AND t.date BETWEEN ? AND ?
           ORDER BY d.id""",
        (rules.format, since, until),
    ):
        raw = json.loads(row["raw_json"])
        anchor = raw.get("AnchorUri") or raw.get("anchor_uri")
        guid = decklist_id(anchor)
        if guid:
            out.append(MeleeDeck(row["id"], guid, row_to_slug.get(row["archetype_id"])))
    return out


@dataclass
class Cluster:
    """Cards a cluster's decks actually play (all sources, 60-day window)."""

    decks: list[set[str]]
    colors: str  # colors on at least COLOR_MIN_SHARE of the decks, WUBRG order


_MANA_SYMBOL = re.compile(r"\{([^}]+)\}")


def card_colors(mana_cost: str | None, type_line: str | None, color_identity: str | None) -> str:
    """Colors a card shows a deck is playing.

    Spells count their non-hybrid colored mana symbols, so a hybrid card such as
    Slippery Bogle ({G/U}) does not claim a color on its own. Lands use their
    color identity.
    """
    if "Land" in (type_line or ""):
        return color_identity or ""
    found = ""
    for symbol in _MANA_SYMBOL.findall(mana_cost or ""):
        if "/" in symbol:
            continue
        found += "".join(c for c in symbol if c in "WUBRG")
    return found


def _card_colors(conn: sqlite3.Connection) -> dict[str, str]:
    """normalized card name (full name and each face) -> colors shown by the card."""
    out: dict[str, str] = {}
    for row in conn.execute("SELECT name, mana_cost, type_line, color_identity FROM cards"):
        key = normalize_name(row["name"])
        colors = card_colors(row["mana_cost"], row["type_line"], row["color_identity"])
        out[key] = colors
        for face in key.split(" // ")[1:] + key.split(" // ")[:1]:
            out.setdefault(face, colors)
    return out


def cluster_stats(conn, rules, since, until) -> dict[str, Cluster]:
    row_to_slug, _ = _archetype_infos(conn, rules)
    identities = _card_colors(conn)
    members: dict[str, list[set[str]]] = defaultdict(list)
    for deck in load_decks(conn, rules.format, since=since, until=until):
        slug = row_to_slug.get(deck.archetype_id)
        if slug:
            members[slug].append(set(deck.main))
    out = {}
    for slug, decks in members.items():
        share: Counter = Counter()
        for cards in decks:
            colors = set("".join(identities.get(c, "") for c in cards))
            share.update(colors)
        present = "".join(c for c in "WUBRG" if share[c] / len(decks) >= COLOR_MIN_SHARE)
        out[slug] = Cluster(decks, present)
    return out


def validate_for_cluster(parsed, slug: str, cluster: Cluster) -> tuple[bool, str, list[str]]:
    """(accepted, rejection reason, warnings) for a parsed title in one cluster.

    A named color the cluster does not play rejects the title; a color the
    cluster plays but the title omits only warns.
    """
    warnings: list[str] = []
    if not set(parsed.colors) <= set(cluster.colors):
        return False, "color_not_in_cluster", warnings
    if set(cluster.colors) - set(parsed.colors):
        warnings.append("extra_color")
    for key in parsed.families:
        family = FAMILIES[key]
        if family.only_slug and slug != family.only_slug:
            return False, "family_reserved", warnings
        if _family_share(family, cluster) < FAMILY_MIN_SHARE:
            return False, "family_not_in_cluster", warnings
    for key in parsed.negated:
        if _family_share(FAMILIES[key], cluster) >= FAMILY_MIN_SHARE:
            return False, "family_negated", warnings
    return True, "", warnings


def _family_share(family, cluster: Cluster) -> float:
    names = {normalize_name(c) for c in family.cards}
    decks = cluster.decks
    return sum(1 for cards in decks if cards & names) / len(decks) if decks else 0.0


def _consecutive_leader(history: dict[str, str | None], week: str) -> str | None:
    this, last = history.get(week), history.get(previous_week(week))
    return this if this and this == last else None


def apply_hardcoded_display_labels(labels: dict[str, Any]) -> None:
    """Force the hand-set labels onto matching archetype entries."""
    for slug, label in HARDCODED_DISPLAY_LABELS.items():
        entry = labels.get(slug)
        if not entry:
            continue
        entry["display_label"] = label
        entry["label_source"] = "hardcoded"


def build_display_names(
    conn: sqlite3.Connection,
    rules: RuleSet,
    titles: dict[str, str | None],
    failed: set[str],
    *,
    as_of: date,
    previous: dict[str, Any] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    since, until = window_bounds(as_of)
    week = iso_week(as_of)
    now = now or datetime.now(timezone.utc)
    previous_slugs = (previous or {}).get("labels", {})
    rule_by_slug = {r.id: r for r in rules.archetypes}
    clusters = cluster_stats(conn, rules, since, until)
    decks = melee_decks(conn, rules, since, until)

    parse_stats: Counter = Counter(melee_decks=len(decks))
    by_slug: dict[str, list[MeleeDeck]] = defaultdict(list)
    for d in decks:
        if d.slug is None:
            parse_stats["unclassified_skipped"] += 1
        else:
            by_slug[d.slug].append(d)

    labels: dict[str, Any] = {}
    for slug, rule in rule_by_slug.items():
        members = by_slug.get(slug, [])
        votes: Counter = Counter()
        display: dict[str, Counter] = defaultdict(Counter)
        counts: Counter = Counter(melee_decks=len(members))
        warnings: Counter = Counter()
        slug_failed = False
        for d in members:
            if d.guid in failed:
                slug_failed = True
                counts["fetch_failed"] += 1
                continue
            title = titles.get(d.guid)
            if not title:
                counts["no_title"] += 1
                continue
            counts["titled"] += 1
            parsed = parse_title(title)
            if not parsed.ok:
                counts[f"dropped_{parsed.reason}"] += 1
                continue
            counts["parsed"] += 1
            if not parsed.families:
                counts["parsed_free_form"] += 1
            ok, reason, warn = validate_for_cluster(
                parsed, slug, clusters.get(slug) or Cluster([], "")
            )
            for w in warn:
                warnings[w] += 1
            if not ok:
                counts[f"rejected_{reason}"] += 1
                continue
            counts["accepted"] += 1
            votes[parsed.key] += 1
            display[parsed.key][parsed.label] += 1

        old = previous_slugs.get(slug) or {}
        history = dict(old.get("history", {}))
        if slug_failed and old:
            entry = dict(old)
            entry["rule_name"] = rule.name
            entry["kept_previous"] = True
            entry["counts"] = dict(counts)
            labels[slug] = entry
            continue

        ranked = votes.most_common()
        leader_key = None
        if ranked and ranked[0][1] >= MIN_VOTES and (len(ranked) == 1 or ranked[0][1] > ranked[1][1]):
            leader_key = ranked[0][0]
        history[week] = leader_key
        history = dict(sorted(history.items())[-HISTORY_WEEKS:])
        confirmed = _consecutive_leader(history, week)
        leader = None
        if leader_key:
            leader = {
                "title": display[leader_key].most_common(1)[0][0],
                "decks": votes[leader_key],
            }
        labels[slug] = {
            "rule_name": rule.name,
            "display_label": leader["title"] if confirmed and leader else rule.name,
            "label_source": "melee" if confirmed and leader else "rule",
            "leader": leader,
            "history": history,
            "candidates": [
                {"title": display[k].most_common(1)[0][0], "decks": n} for k, n in ranked[:5]
            ],
            "cluster_colors": clusters[slug].colors if slug in clusters else "",
            "counts": dict(counts),
            "warnings": dict(warnings),
            "kept_previous": False,
        }
        for key, n in counts.items():
            if key != "melee_decks":
                parse_stats[key] += n

    apply_hardcoded_display_labels(labels)

    return {
        "format": rules.format,
        "generated_at": now.isoformat(timespec="seconds"),
        "week": week,
        "window": {"since": since, "until": until, "days": WINDOW_DAYS, "events": "all"},
        "min_votes": MIN_VOTES,
        "lead_weeks": LEAD_WEEKS,
        "stats": dict(parse_stats, fetch_failed_total=len(failed)),
        "labels": dict(sorted(labels.items())),
    }
