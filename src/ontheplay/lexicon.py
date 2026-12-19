"""Color and family dictionary shared by the Melee display-name job and lint-rules.

A deck title like "Dimir Faeries" or "Gruul Ruby Storm" is a color word plus a
family word. Color words are a fixed list. A family word points at cards: it only
applies to a cluster whose decks actually play those cards.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

WUBRG = "WUBRG"

_GUILDS = {
    "azorius": "WU", "dimir": "UB", "rakdos": "BR", "gruul": "RG", "selesnya": "GW",
    "orzhov": "WB", "izzet": "UR", "golgari": "BG", "boros": "RW", "simic": "GU",
}
_SHARDS = {"bant": "GWU", "esper": "WUB", "grixis": "UBR", "jund": "BRG", "naya": "RGW"}
_WEDGES = {"abzan": "WBG", "jeskai": "URW", "sultai": "BGU", "mardu": "RWB", "temur": "GUR"}
_MONOS = {"white": "W", "blue": "U", "black": "B", "red": "R", "green": "G"}

# word -> color letters. Mono words are matched as "mono-white", "mono white" or "monowhite".
COLOR_WORDS: dict[str, str] = {**_GUILDS, **_SHARDS, **_WEDGES, "ruby": "R"}
MONO_DISPLAY = {f"mono-{name}": letters for name, letters in _MONOS.items()}

_MONO_RE = re.compile(r"\bmono[\s-]?(white|blue|black|red|green)\b")
_COLOR_RE = re.compile(r"\b(" + "|".join(sorted(COLOR_WORDS, key=len, reverse=True)) + r")\b")

# Pauper cards (legal or banned) whose rules text says "affinity for artifacts".
# Thoughtcast, Myr Enforcer and Frogmite are members of this set, not its definition.
AFFINITY_CARDS = frozenset(
    {
        "Sojourner's Companion", "Refurbished Familiar", "Into Thin Air", "Scale of Chiss-Goria",
        "Myr Enforcer", "Somber Hoverguard", "Quicksilver Behemoth", "Utrom Monitor",
        "Steelfin Whale", "Frogmite", "Thoughtcast", "Lens Flare", "Tooth of Chiss-Goria",
        "Gearseeker Serpent",
    }
)

STORM_CARDS = frozenset(
    {
        "Manamorphose", "Seething Song", "Desperate Ritual", "Seize the Storm",
        "Glimpse the Impossible", "Experimental Augury", "Contentious Plan", "Pentad Prism",
        "Reckless Impulse", "Wrenn's Resolve", "First Day of Class", "Weather the Storm",
    }
)


@dataclass(frozen=True)
class Family:
    key: str
    display: str
    aliases: tuple[str, ...]
    cards: frozenset[str]
    only_slug: str | None = None  # a family that may only confirm one existing rule


FAMILIES: dict[str, Family] = {
    f.key: f
    for f in (
        Family("wildfire", "Wildfire", ("wildfire",), frozenset({"Cleansing Wildfire"})),
        Family("affinity", "Affinity", ("affinity",), AFFINITY_CARDS),
        Family("storm", "Storm", ("storm",), STORM_CARDS),
        Family("weenie", "Weenie", ("weenie",), frozenset({"Battle Screech", "Thraben Inspector"}),
               only_slug="white-weenie"),
        Family("faeries", "Faeries", ("faeries", "faerie", "fae"),
               frozenset({"Spellstutter Sprite", "Faerie Seer", "Faerie Miscreant"})),
        Family("terror", "Terror", ("terror",), frozenset({"Tolarian Terror"})),
        Family("elves", "Elves", ("elves",),
               frozenset({"Priest of Titania", "Quirion Ranger", "Llanowar Elves", "Elvish Mystic",
                          "Fyndhorn Elves", "Arbor Elf", "Timberwatch Elf"})),
        Family("bogles", "Bogles", ("bogles",), frozenset({"Slippery Bogle", "Gladecover Scout"})),
        Family("tron", "Tron", ("tron",),
               frozenset({"Urza's Tower", "Urza's Mine", "Urza's Power Plant"})),
        Family("gates", "Gates", ("gates", "cawgate", "cawgates", "caw-gates", "caw gates"),
               frozenset({"Basilisk Gate", "Citadel Gate"})),
        Family("snacker", "Snacker", ("snacker",), frozenset({"Sneaky Snacker"})),
        Family("goblins", "Goblins", ("goblins",),
               frozenset({"Goblin Tomb Raider", "Goblin Bushwhacker", "Mogg War Marshal"})),
        Family("fog", "Fog", ("fog", "turbofog"),
               frozenset({"Weather the Storm", "Moment's Peace", "Fog"})),
        Family("ephemerate", "Ephemerate", ("ephemerate", "flicker"),
               frozenset({"Ephemerate", "Ghostly Flicker", "Archaeomancer"})),
        Family("rally", "Rally", ("rally",),
               frozenset({"Ramosian Rally", "Rally at the Hornburg"})),
        Family("slivers", "Slivers", ("slivers",),
               frozenset({"Muscle Sliver", "Predatory Sliver", "Plated Sliver", "Gemhide Sliver",
                          "Sidewinder Sliver", "Sinew Sliver", "Sentinel Sliver"})),
        Family("synthesizer", "Synthesizer", ("synthesizer",), frozenset({"Experimental Synthesizer"})),
        Family("petitioners", "Petitioners", ("petitioners",), frozenset({"Persistent Petitioners"})),
        Family("skred", "Skred", ("skred",), frozenset({"Skred"})),
        Family("spy", "Spy", ("spy",), frozenset({"Balustrade Spy"})),
        Family("familiars", "Familiars", ("familiars",), frozenset({"Refurbished Familiar"})),
        Family("glintblade", "Glintblade", ("glintblade",), frozenset({"Glint Hawk"})),
        Family("madness", "Madness", ("madness",),
               frozenset({"Fiery Temper", "Faithless Looting", "Sneaky Snacker"})),
    )
}

_ALIAS_TO_FAMILY = {alias: f for f in FAMILIES.values() for alias in f.aliases}
_FAMILY_RE = re.compile(
    r"(?:\b(non)[\s-]*)?\b("
    + "|".join(sorted((re.escape(a) for a in _ALIAS_TO_FAMILY), key=len, reverse=True))
    + r")\b"
)


def fold(text: str) -> str:
    """Lowercase, strip accents, unify dashes and spacing."""
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch)).lower()
    text = text.replace("\u2013", "-").replace("\u2014", "-").replace("\u2019", "'")
    return " ".join(text.split())


def order_letters(letters: str) -> str:
    present = set(letters)
    return "".join(c for c in WUBRG if c in present)


@dataclass
class ParsedTitle:
    """Outcome of parsing one deck title. `ok` titles have a color and a family."""

    raw: str
    ok: bool
    reason: str = ""  # why it was dropped: no_color, color_only, negated_family
    colors: str = ""
    families: tuple[str, ...] = ()
    key: str = ""  # vote key: folded title with redundant repeats removed
    label: str = ""  # display text with redundant repeats removed
    color_words: tuple[str, ...] = field(default=())
    negated: tuple[str, ...] = ()  # family keys a "non" rejected


def _dedupe_mono(label: str) -> str:
    """'Mono-White White Weenie' -> 'Mono-White Weenie' (bare color repeating a mono word)."""
    return re.sub(
        r"(?i)\b(mono[\s-]?(white|blue|black|red|green))\s+\2\b", r"\1", label
    )


def parse_title(title: str) -> ParsedTitle:
    """Parse a registered deck title: a color word plus anything else.

    A title counts when it has a recognized color word and at least one other
    word. A known family word (Wildfire, Affinity, Faeries, ...) is recorded so the
    cluster can be checked against its cards, but an unknown second word such as
    "Gardens" or "Pestilence" is allowed. Color-only titles and titles with no
    color word are dropped. A "non" directly before a family word rejects that
    family: the title cannot name a cluster that plays those cards.
    """
    text = fold(title)
    colors = ""
    words: list[str] = []

    def take_color(match: re.Match) -> str:
        nonlocal colors
        word = match.group(0)
        words.append(word)
        if word.startswith("mono"):
            colors += _MONOS[match.group(1)]
        else:
            colors += COLOR_WORDS[word]
        return " "

    rest = _MONO_RE.sub(take_color, text)
    rest = _COLOR_RE.sub(take_color, rest)

    if not words:
        return ParsedTitle(title, False, "no_color")

    families: list[str] = []
    negated: list[str] = []
    for match in _FAMILY_RE.finditer(rest):
        family = _ALIAS_TO_FAMILY[match.group(2)]
        if match.group(1):
            if family.key not in negated:
                negated.append(family.key)
        elif family.key not in families:
            families.append(family.key)

    leftovers = _FAMILY_RE.sub(" ", rest)
    has_other_words = bool(re.search(r"[a-z]{2,}", leftovers))
    if not families and not has_other_words:
        reason = "negated_family" if negated else "color_only"
        return ParsedTitle(title, False, reason, order_letters(colors))

    label = " ".join(_dedupe_mono(title.strip()).split())
    return ParsedTitle(
        raw=title,
        ok=True,
        colors=order_letters(colors),
        families=tuple(families),
        key=re.sub(r"[\s-]+", " ", fold(label)),
        label=label,
        color_words=tuple(words),
        negated=tuple(negated),
    )


def family_card_share(family: Family, deck_cards: list[set[str]]) -> float:
    """Share of decks (each a set of card names) that play at least one family card."""
    if not deck_cards:
        return 0.0
    return sum(1 for cards in deck_cards if cards & family.cards) / len(deck_cards)


def rule_name_problems(name: str, slug: str, color_identity: str, card_names: set[str]) -> list[str]:
    """Why a hand-written rule name disagrees with its color_identity or anchor cards.

    Only parts the dictionary recognizes are checked: a name with no color word
    skips the color check, and an unrecognized family word is ignored. `card_names`
    are the cards the rule requires (required_cards and required_any).
    """
    parsed = _parse_words(name)
    problems = []
    if parsed.colors and set(parsed.colors) != set(color_identity):
        problems.append(
            f"name colors {parsed.colors} do not match color_identity {color_identity or '(none)'}"
        )
    folded_cards = {fold(c) for c in card_names}
    for key in parsed.families:
        family = FAMILIES[key]
        if family.only_slug and slug != family.only_slug:
            problems.append(f"'{family.display}' is reserved for the {family.only_slug} rule")
            continue
        if not folded_cards & {fold(c) for c in family.cards}:
            problems.append(f"no {family.display} anchor card among the rule's cards")
    return problems


def _parse_words(name: str) -> ParsedTitle:
    """Like parse_title but keeps partial results (colors and/or families) for linting."""
    text = fold(name)
    colors = ""
    for match in _MONO_RE.finditer(text):
        colors += _MONOS[match.group(1)]
    stripped = _MONO_RE.sub(" ", text)
    for match in _COLOR_RE.finditer(stripped):
        colors += COLOR_WORDS[match.group(0)]
        stripped = stripped.replace(match.group(0), " ", 1)
    families = []
    for match in _FAMILY_RE.finditer(stripped):
        if match.group(1):
            continue
        key = _ALIAS_TO_FAMILY[match.group(2)].key
        if key not in families:
            families.append(key)
    return ParsedTitle(name, bool(colors and families), "", order_letters(colors), tuple(families))
