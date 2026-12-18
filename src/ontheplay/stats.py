"""Small statistics helpers (no numpy dependency)."""

from __future__ import annotations

import math
from dataclasses import dataclass

Z_95 = 1.959963984540054


@dataclass(frozen=True)
class WilsonCI:
    low: float | None
    point: float | None
    high: float | None


def wilson_interval(successes: int, n: int, z: float = Z_95) -> WilsonCI:
    """Wilson score interval for a binomial proportion.

    `point` is the observed proportion successes / n. With n == 0 every field
    is None (there is nothing to estimate).
    """
    if n <= 0:
        return WilsonCI(None, None, None)
    if not 0 <= successes <= n:
        raise ValueError(f"successes={successes} outside 0..{n}")
    p = successes / n
    z2 = z * z
    denom = 1 + z2 / n
    center = (p + z2 / (2 * n)) / denom
    margin = z * math.sqrt(p * (1 - p) / n + z2 / (4 * n * n)) / denom
    return WilsonCI(max(0.0, center - margin), p, min(1.0, center + margin))


def population_stdev(values: list[float]) -> float | None:
    if len(values) < 2:
        return None
    mean = sum(values) / len(values)
    return math.sqrt(sum((v - mean) ** 2 for v in values) / len(values))


def cosine_similarity(a: dict[str, float], b: dict[str, float]) -> float:
    if not a or not b:
        return 0.0
    if len(a) > len(b):
        a, b = b, a
    dot = sum(v * b.get(k, 0.0) for k, v in a.items())
    na = math.sqrt(sum(v * v for v in a.values()))
    nb = math.sqrt(sum(v * v for v in b.values()))
    return dot / (na * nb) if na and nb else 0.0
