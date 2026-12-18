"""Format registry loaded from formats.yaml."""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from importlib import resources

import yaml


@dataclass(frozen=True)
class FormatConfig:
    key: str
    display_name: str
    scryfall_legality_key: str
    cache_names: tuple[str, ...]

    def matches_cache_format(self, value: str) -> bool:
        wanted = {n.casefold() for n in self.cache_names}
        return value.strip().casefold() in wanted


@lru_cache(maxsize=1)
def _registry() -> dict[str, FormatConfig]:
    text = resources.files("ontheplay").joinpath("formats.yaml").read_text("utf-8")
    raw = yaml.safe_load(text)["formats"]
    return {
        key: FormatConfig(
            key=key,
            display_name=cfg["display_name"],
            scryfall_legality_key=cfg["scryfall_legality_key"],
            cache_names=tuple(cfg["cache_names"]),
        )
        for key, cfg in raw.items()
    }


def get_format(key: str) -> FormatConfig:
    try:
        return _registry()[key.lower()]
    except KeyError:
        known = ", ".join(sorted(_registry()))
        raise ValueError(f"Unknown format {key!r}; configured formats: {known}") from None


def available_formats() -> list[str]:
    return sorted(_registry())
