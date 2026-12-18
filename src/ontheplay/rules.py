"""Archetype rules: load, validate and evaluate `archetype_rules.yaml`.

Rules are evaluated top to bottom; the first rule that matches a deck wins, so
put specific archetypes above the generic ones they overlap with.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping

import yaml

from .names import normalize_name

BOARDS = ("main", "side", "any")
WUBRG = "WUBRG"


class RulesError(ValueError):
    """The rules file is malformed."""


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", normalize_name(text)).strip("-")


@dataclass(frozen=True)
class CardRequirement:
    card: str
    key: str
    min: int = 1
    exact: int | None = None
    board: str = "main"

    def satisfied_by(self, main: Mapping[str, int], side: Mapping[str, int]) -> bool:
        qty = _copies(self.key, self.board, main, side)
        if self.exact is not None:
            return qty == self.exact
        return qty >= self.min


@dataclass(frozen=True)
class AnyOfRequirement:
    cards: tuple[str, ...]
    keys: tuple[str, ...]
    min_total: int = 1
    board: str = "main"

    def satisfied_by(self, main: Mapping[str, int], side: Mapping[str, int]) -> bool:
        return sum(_copies(k, self.board, main, side) for k in self.keys) >= self.min_total


@dataclass(frozen=True)
class CardExclusion:
    card: str
    key: str
    board: str = "main"

    def violated_by(self, main: Mapping[str, int], side: Mapping[str, int]) -> bool:
        return _copies(self.key, self.board, main, side) > 0


@dataclass
class ArchetypeRule:
    id: str
    name: str
    color_identity: str
    active: bool = True
    notes: str = ""
    required_cards: list[CardRequirement] = field(default_factory=list)
    required_any: list[AnyOfRequirement] = field(default_factory=list)
    excluded_cards: list[CardExclusion] = field(default_factory=list)

    def matches(self, main: Mapping[str, int], side: Mapping[str, int]) -> bool:
        return (
            all(r.satisfied_by(main, side) for r in self.required_cards)
            and all(r.satisfied_by(main, side) for r in self.required_any)
            and not any(x.violated_by(main, side) for x in self.excluded_cards)
        )

    def card_names(self) -> list[str]:
        names = [r.card for r in self.required_cards]
        names += [c for g in self.required_any for c in g.cards]
        names += [x.card for x in self.excluded_cards]
        return names


@dataclass
class RuleSet:
    format: str
    archetypes: list[ArchetypeRule]

    def classify(self, main: Mapping[str, int], side: Mapping[str, int]) -> ArchetypeRule | None:
        for rule in self.archetypes:
            if rule.matches(main, side):
                return rule
        return None


def _copies(key: str, board: str, main: Mapping[str, int], side: Mapping[str, int]) -> int:
    if board == "main":
        return main.get(key, 0)
    if board == "side":
        return side.get(key, 0)
    return main.get(key, 0) + side.get(key, 0)


def _board(value: Any, where: str) -> str:
    board = value or "main"
    if board not in BOARDS:
        raise RulesError(f"{where}: board must be one of {BOARDS}, got {board!r}")
    return board


def _int(value: Any, where: str, minimum: int = 0) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise RulesError(f"{where}: expected an integer >= {minimum}, got {value!r}")
    return value


def _parse_required(item: Any, where: str) -> CardRequirement:
    if isinstance(item, str):
        return CardRequirement(card=item, key=normalize_name(item))
    if not isinstance(item, dict) or "card" not in item:
        raise RulesError(f"{where}: expected a card name or a mapping with `card`")
    unknown = set(item) - {"card", "min", "exact", "board"}
    if unknown:
        raise RulesError(f"{where}: unknown keys {sorted(unknown)}")
    if "min" in item and "exact" in item:
        raise RulesError(f"{where}: use either `min` or `exact`, not both")
    exact = _int(item["exact"], where) if "exact" in item else None
    minimum = _int(item["min"], where, 1) if "min" in item else 1
    name = str(item["card"])
    return CardRequirement(name, normalize_name(name), minimum, exact, _board(item.get("board"), where))


def _parse_any(item: Any, where: str) -> AnyOfRequirement:
    if not isinstance(item, dict) or not isinstance(item.get("cards"), list) or not item["cards"]:
        raise RulesError(f"{where}: expected a mapping with a non-empty `cards` list")
    unknown = set(item) - {"cards", "min_total", "board"}
    if unknown:
        raise RulesError(f"{where}: unknown keys {sorted(unknown)}")
    cards = tuple(str(c) for c in item["cards"])
    return AnyOfRequirement(
        cards=cards,
        keys=tuple(normalize_name(c) for c in cards),
        min_total=_int(item.get("min_total", 1), where, 1),
        board=_board(item.get("board"), where),
    )


def _parse_excluded(item: Any, where: str) -> CardExclusion:
    if isinstance(item, str):
        return CardExclusion(item, normalize_name(item))
    if not isinstance(item, dict) or "card" not in item or set(item) - {"card", "board"}:
        raise RulesError(f"{where}: expected a card name or {{card, board}}")
    name = str(item["card"])
    return CardExclusion(name, normalize_name(name), _board(item.get("board"), where))


def _color_identity(value: Any, where: str) -> str:
    text = "" if value is None else str(value).upper()
    if set(text) - set(WUBRG):
        raise RulesError(f"{where}: color_identity may only contain {WUBRG}, got {value!r}")
    return "".join(c for c in WUBRG if c in text)


def parse_rules(data: Any) -> RuleSet:
    if not isinstance(data, dict) or not isinstance(data.get("archetypes"), list):
        raise RulesError("rules file needs a top-level `archetypes` list")
    fmt = str(data.get("format", "pauper")).lower()
    rules: list[ArchetypeRule] = []
    seen: set[str] = set()
    for idx, item in enumerate(data["archetypes"], start=1):
        where = f"archetypes[{idx}]"
        if not isinstance(item, dict) or not item.get("name"):
            raise RulesError(f"{where}: needs a `name`")
        unknown = set(item) - {
            "id", "name", "color_identity", "active", "notes",
            "required_cards", "required_any", "excluded_cards",
        }
        if unknown:
            raise RulesError(f"{where} ({item['name']}): unknown keys {sorted(unknown)}")
        name = str(item["name"])
        where = f"archetypes[{idx}] ({name})"
        rule_id = str(item.get("id") or slugify(name))
        if rule_id in seen:
            raise RulesError(f"{where}: duplicate id {rule_id!r}")
        seen.add(rule_id)
        rule = ArchetypeRule(
            id=rule_id,
            name=name,
            color_identity=_color_identity(item.get("color_identity"), where),
            active=bool(item.get("active", True)),
            notes=str(item.get("notes") or "").strip(),
            required_cards=[_parse_required(r, where) for r in item.get("required_cards") or []],
            required_any=[_parse_any(r, where) for r in item.get("required_any") or []],
            excluded_cards=[_parse_excluded(r, where) for r in item.get("excluded_cards") or []],
        )
        if not rule.required_cards and not rule.required_any:
            raise RulesError(f"{where}: needs at least one required card or required_any group")
        rules.append(rule)
    return RuleSet(format=fmt, archetypes=rules)


def load_rules(path: str | Path) -> RuleSet:
    with open(path, encoding="utf-8") as fh:
        return parse_rules(yaml.safe_load(fh))


def unknown_card_names(rules: RuleSet, known_keys: set[str]) -> dict[str, list[str]]:
    """Rule card names that match no known card (typos, banned or unreleased cards)."""
    out: dict[str, list[str]] = {}
    for rule in rules.archetypes:
        missing = sorted({n for n in rule.card_names() if normalize_name(n) not in known_keys})
        if missing:
            out[rule.id] = missing
    return out
