"""Small numeric helpers and constants shared by the scale and fitness readings."""

from __future__ import annotations

DAYS_PER_MONTH = 30.4375
RATE_WINDOW_DAYS = 28


def slope(xs: list[float], ys: list[float]) -> float:
    """Least squares slope; 0 when there is nothing to fit."""
    n = len(xs)
    if n < 2:
        return 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    den = sum((x - mx) ** 2 for x in xs)
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True)) / den if den else 0.0


def rounded(value: float | None, digits: int = 1) -> float | None:
    return None if value is None else round(value, digits)
