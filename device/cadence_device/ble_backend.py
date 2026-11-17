"""Real Bluetooth backend: KICKR over FTMS plus the Zwift Ride controller.

UNTESTED ON HARDWARE. It reuses the same pieces as ``spike.py`` (milestone 0), so
run that first. Needs ``bleak`` and the RideController package
(``pip install --no-deps git+https://github.com/DBYoder/RideController.git``).
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from .backend import DeviceBackend
from .buttons import ButtonEdges, shift_direction
from .ftms import FTMS_SERVICE_UUID, BikeData, FtmsError, FtmsTrainer

log = logging.getLogger(__name__)


class BleBackend(DeviceBackend):
    name = "ble"

    def __init__(self, scan_seconds: float = 8.0) -> None:
        super().__init__()
        self.scan_seconds = scan_seconds
        self._trainers: dict[str, Any] = {}
        self._controllers: dict[str, Any] = {}
        self._stop = asyncio.Event()
        self._tasks: list[asyncio.Task] = []
        self._trainer: FtmsTrainer | None = None
        self._scan_lock = asyncio.Lock()  # Windows BLE scans collide if run at once

    async def scan(self) -> dict[str, list[dict[str, Any]]]:
        from bleak import BleakScanner
        from ridecontroller.ble import scan as scan_controllers

        async with self._scan_lock:
            found = await BleakScanner.discover(timeout=self.scan_seconds, return_adv=True)
            controllers = await scan_controllers(timeout=self.scan_seconds, ride_only=False)
        self._trainers.clear()
        self._controllers.clear()
        trainers = []
        for device, adv in found.values():
            name = adv.local_name or device.name or ""
            if FTMS_SERVICE_UUID in [u.lower() for u in adv.service_uuids] or "kickr" in name.lower():
                self._trainers[device.address] = device
                trainers.append({"id": device.address, "name": name or device.address, "rssi": adv.rssi})
        ctrl = []
        for c in controllers:
            self._controllers[c.address] = c
            ctrl.append({"id": c.address, "name": c.name or c.address, "rssi": c.rssi})
        return {"trainers": trainers, "controllers": ctrl}

    async def connect(self, trainer_id: str | None, controller_ids: list[str]) -> None:
        await self.disconnect()
        self._stop = asyncio.Event()
        if trainer_id:
            device = self._trainers.get(trainer_id)
            if device is None:
                raise ValueError("unknown trainer: scan first")
            self._tasks.append(asyncio.create_task(self._run_trainer(device)))
        picked = [self._controllers[i] for i in controller_ids if i in self._controllers]
        if controller_ids and not picked:
            raise ValueError("unknown controller: scan first")
        if picked:
            self._tasks.append(asyncio.create_task(self._run_controllers(picked)))

    async def _run_trainer(self, device: Any) -> None:
        await self.emit({"type": "status", "trainer": {"state": "connecting"}})

        def on_data(d: BikeData) -> None:
            asyncio.get_running_loop().create_task(self.emit({
                "type": "sample",
                "powerW": d.power_w or 0,
                "cadenceRpm": round(d.cadence_rpm or 0),
                "speedKmh": round(d.speed_kmh or 0, 1),
            }))

        try:
            async with FtmsTrainer(device, on_data) as trainer:
                await trainer.take_control()
                self._trainer = trainer
                await self.emit({"type": "status", "trainer": {"state": "connected", "name": device.name or device.address}})
                stop = asyncio.ensure_future(self._stop.wait())
                lost = asyncio.ensure_future(trainer.disconnected.wait())
                await asyncio.wait({stop, lost}, return_when=asyncio.FIRST_COMPLETED)
                stop.cancel()
                lost.cancel()
        except (FtmsError, Exception) as exc:
            log.warning("trainer: %s", exc)
            await self.emit({"type": "error", "message": f"trainer: {exc}"})
        finally:
            self._trainer = None
            await self.emit({"type": "status", "trainer": {"state": "disconnected"}})

    async def _run_controllers(self, controllers: list[Any]) -> None:
        from ridecontroller.ble import RideConnection
        from ridecontroller.protocol import ControllerInput

        edges = {c.address: ButtonEdges() for c in controllers}

        def handler(conn: Any, message: Any) -> None:
            if not isinstance(message, ControllerInput):
                return
            pressed, released = edges[conn.address].update(message.buttons)
            loop = asyncio.get_running_loop()
            for name in pressed:
                d = shift_direction(name)
                loop.create_task(self.emit({"type": "shift", "dir": d} if d else {"type": "button", "name": name, "pressed": True}))
            for name in released:
                if not shift_direction(name):
                    loop.create_task(self.emit({"type": "button", "name": name, "pressed": False}))

        def on_state(_conn: Any, up: bool) -> None:
            asyncio.get_running_loop().create_task(self.emit({
                "type": "status",
                "controller": {"state": "connected" if up else "connecting", "name": "Zwift Ride"},
            }))

        conns = [RideConnection(c, handler, on_state_change=on_state) for c in controllers]
        try:
            await asyncio.gather(*(c.run(self._stop) for c in conns))
        finally:
            await self.emit({"type": "status", "controller": {"state": "disconnected"}})

    async def set_target_power(self, watts: int) -> None:
        if self._trainer is None:
            raise ValueError("trainer not connected")
        await self._trainer.set_target_power(watts)

    async def set_grade(self, percent: float) -> None:
        if self._trainer is None:
            raise ValueError("trainer not connected")
        await self._trainer.set_grade(percent)

    async def disconnect(self) -> None:
        self._stop.set()
        tasks, self._tasks = self._tasks, []
        for t in tasks:
            try:
                await asyncio.wait_for(t, 5)
            except Exception:
                t.cancel()
