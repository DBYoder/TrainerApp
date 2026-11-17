"""Turn the Ride's full-state snapshots into press/release events."""

from __future__ import annotations

from typing import Iterable

SHIFT_UP = ("shift_up_left", "shift_up_right")
SHIFT_DOWN = ("shift_down_left", "shift_down_right")


class ButtonEdges:
    """Diffs successive pressed-button sets. Keep one instance per rider."""

    def __init__(self) -> None:
        self._down: frozenset[str] = frozenset()

    def update(self, pressed: Iterable[str]) -> tuple[list[str], list[str]]:
        """Return ``(newly_pressed, newly_released)`` names, sorted."""
        now = frozenset(pressed)
        pressed_now = sorted(now - self._down)
        released = sorted(self._down - now)
        self._down = now
        return pressed_now, released

    def reset(self) -> None:
        self._down = frozenset()


def shift_direction(name: str) -> int:
    """+1 for shift up, -1 for shift down, 0 for anything else."""
    if name in SHIFT_UP:
        return 1
    if name in SHIFT_DOWN:
        return -1
    return 0
