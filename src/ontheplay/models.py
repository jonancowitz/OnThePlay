"""Typed, casing-independent shape for one decklist-cache file."""

from __future__ import annotations

from dataclasses import dataclass, field

SOURCES = ("MTGO", "MELEE", "TOPDECK", "CARDSREALM")


@dataclass(frozen=True)
class CardEntry:
    name: str
    quantity: int


@dataclass
class ParsedDeck:
    player: str
    mainboard: list[CardEntry]
    sideboard: list[CardEntry]
    result: str | None = None
    anchor_uri: str | None = None
    raw: dict = field(default_factory=dict)


@dataclass(frozen=True)
class ParsedStanding:
    player: str
    rank: int | None = None
    points: int | None = None
    wins: int | None = None
    losses: int | None = None
    draws: int | None = None


@dataclass(frozen=True)
class ParsedMatch:
    player1: str
    player2: str
    result: str | None = None


@dataclass
class ParsedRound:
    name: str
    matches: list[ParsedMatch]


@dataclass
class ParsedTournament:
    """List-only data (`decks`, `standings`) is kept apart from `rounds`."""

    external_id: str
    name: str
    date: str
    source: str
    formats: list[str]
    uri: str | None
    decks: list[ParsedDeck]
    standings: list[ParsedStanding] = field(default_factory=list)
    rounds: list[ParsedRound] = field(default_factory=list)
    decks_dropped: int = 0

    @property
    def is_league_dump(self) -> bool:
        """MTGO leagues only publish 5-0 lists, never round pairings."""
        return self.source == "MTGO" and "league" in self.name.casefold()

    @property
    def has_pairings(self) -> bool:
        if self.is_league_dump:
            return False
        return any(r.matches for r in self.rounds)

    @property
    def player_count(self) -> int:
        return max(len(self.decks), len(self.standings))
