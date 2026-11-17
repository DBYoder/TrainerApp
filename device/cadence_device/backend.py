"""Device backends: what actually talks to a trainer and a controller.

The WebSocket service only knows this interface, so the UI can be developed and
tested against :class:`SimBackend` with no Bluetooth hardware.
"""

from __future__ import annotations

import asyncio
import random
from abc import ABC, abstractmethod
from typing import Any, Awaitable, Callable

Emit = Callable[[dict[str, Any]], Awaitable[None] | None]


class DeviceBackend(ABC):
    name = "abstract"

    def __init__(self) -> None:
        self._emit: Emit = lambda _e: None

    def set_emit(self, emit: Emit) -> None:
        self._emit = emit

    async def emit(self, event: dict[str, Any]) -> None:
        result = self._emit(event)
        if asyncio.iscoroutine(result):
            await result

    @abstractmethod
    async def scan(self) -> dict[str, list[dict[str, Any]]]:
        """Return ``{"trainers": [...], "controllers": [...]}``; each item has id, name, rssi."""

    @abstractmethod
    async def connect(self, trainer_id: str | None, controller_ids: list[str]) -> None: ...

    @abstractmethod
    async def set_target_power(self, watts: int) -> None: ...

    @abstractmethod
    async def set_grade(self, percent: float) -> None: ...

    @abstractmethod
    async def disconnect(self) -> None: ...

    async def sim_shift(self, direction: int) -> None:
        """Test hook: pretend a shift button was pressed. Real backends ignore it."""


class SimBackend(DeviceBackend):
    """A pretend KICKR and Zwift Ride: power follows the target with lag and noise."""

    name = "sim"

    def __init__(self, tick: float = 1.0, seed: int | None = None) -> None:
        super().__init__()
        self.tick = tick
        self.rng = random.Random(seed)
        self.target = 0.0
        self.power = 0.0
        self.grade = 0.0
        self.trainer_connected = False
        self._task: asyncio.Task | None = None

    async def scan(self) -> dict[str, list[dict[str, Any]]]:
        await asyncio.sleep(0.05)
        return {
            "trainers": [{"id": "sim-kickr", "name": "Simulated KICKR CORE 2", "rssi": -48}],
            "controllers": [
                {"id": "sim-ride-left", "name": "Simulated Zwift Ride (left)", "rssi": -52},
                {"id": "sim-ride-right", "name": "Simulated Zwift Ride (right)", "rssi": -54},
            ],
        }

    async def connect(self, trainer_id: str | None, controller_ids: list[str]) -> None:
        if trainer_id:
            await self.emit({"type": "status", "trainer": {"state": "connecting"}})
            await asyncio.sleep(0.05)
            self.trainer_connected = True
            await self.emit({"type": "status", "trainer": {"state": "connected", "name": "Simulated KICKR CORE 2"}})
            if self._task is None:
                self._task = asyncio.create_task(self._run())
        if controller_ids:
            await self.emit({"type": "status", "controller": {"state": "connected", "name": f"Simulated Zwift Ride ({len(controller_ids)} halves)"}})

    async def _run(self) -> None:
        while True:
            await asyncio.sleep(self.tick)
            self.power += (self.target - self.power) * 0.35 + self.rng.uniform(-2, 2)
            p = max(0, round(self.power))
            await self.emit({
                "type": "sample",
                "powerW": p,
                "cadenceRpm": round(88 + self.rng.uniform(-2, 2)) if p > 0 else 0,
                "speedKmh": round(p * 0.12, 1),
            })

    async def set_target_power(self, watts: int) -> None:
        self.target = float(watts)

    async def set_grade(self, percent: float) -> None:
        self.grade = percent

    async def disconnect(self) -> None:
        if self._task:
            self._task.cancel()
            self._task = None
        self.trainer_connected = False
        self.target = self.power = 0.0
        await self.emit({"type": "status", "trainer": {"state": "disconnected"}, "controller": {"state": "disconnected"}})

    async def sim_shift(self, direction: int) -> None:
        await self.emit({"type": "shift", "dir": 1 if direction > 0 else -1})
