"""Fitness Machine Service (FTMS) client for smart trainers such as the KICKR.

Packet encoding/decoding is pure and unit-tested; BLE I/O lives in
:class:`FtmsTrainer` and needs real hardware.
"""

from __future__ import annotations

import asyncio
import logging
import struct
from dataclasses import dataclass
from typing import Any, Callable

log = logging.getLogger(__name__)

FTMS_SERVICE_UUID = "00001826-0000-1000-8000-00805f9b34fb"
FTMS_FEATURE_UUID = "00002acc-0000-1000-8000-00805f9b34fb"
INDOOR_BIKE_DATA_UUID = "00002ad2-0000-1000-8000-00805f9b34fb"
POWER_RANGE_UUID = "00002ad8-0000-1000-8000-00805f9b34fb"
CONTROL_POINT_UUID = "00002ad9-0000-1000-8000-00805f9b34fb"
MACHINE_STATUS_UUID = "00002ada-0000-1000-8000-00805f9b34fb"

# Control point opcodes
OP_REQUEST_CONTROL = 0x00
OP_RESET = 0x01
OP_SET_TARGET_POWER = 0x05
OP_START_RESUME = 0x07
OP_STOP_PAUSE = 0x08
OP_SET_SIM_PARAMS = 0x11
OP_RESPONSE = 0x80

RESULT_NAMES = {
    0x01: "success",
    0x02: "op code not supported",
    0x03: "invalid parameter",
    0x04: "operation failed",
    0x05: "control not permitted",
}


class FtmsError(RuntimeError):
    pass


@dataclass(frozen=True)
class BikeData:
    """Decoded Indoor Bike Data notification. Absent fields are ``None``."""

    speed_kmh: float | None = None
    cadence_rpm: float | None = None
    power_w: int | None = None
    resistance_level: int | None = None
    heart_rate: int | None = None


def encode_request_control() -> bytes:
    return bytes([OP_REQUEST_CONTROL])


def encode_start() -> bytes:
    return bytes([OP_START_RESUME])


def encode_stop() -> bytes:
    return bytes([OP_STOP_PAUSE, 0x01])  # 0x01 = stop, 0x02 = pause


def encode_target_power(watts: int) -> bytes:
    """Set Target Power: sint16 watts, little endian."""
    if not -32768 <= watts <= 32767:
        raise ValueError(f"target power out of range: {watts}")
    return struct.pack("<Bh", OP_SET_TARGET_POWER, int(watts))


def encode_sim_params(
    grade_percent: float,
    *,
    wind_mps: float = 0.0,
    crr: float = 0.004,
    cw: float = 0.51,
) -> bytes:
    """Set Indoor Bike Simulation Parameters.

    Wind speed 0.001 m/s (sint16), grade 0.01 % (sint16), rolling resistance
    coefficient 0.0001 (uint8), wind resistance coefficient 0.01 kg/m (uint8).
    """
    return struct.pack(
        "<BhhBB",
        OP_SET_SIM_PARAMS,
        round(wind_mps * 1000),
        round(grade_percent * 100),
        round(crr * 10000),
        round(cw * 100),
    )


def decode_control_response(data: bytes) -> tuple[int, int]:
    """Return ``(request_opcode, result_code)`` from a control point response."""
    if len(data) < 3 or data[0] != OP_RESPONSE:
        raise FtmsError(f"not a control point response: {data.hex(' ')}")
    return data[1], data[2]


def decode_bike_data(data: bytes) -> BikeData:
    """Decode an Indoor Bike Data (0x2AD2) notification."""
    if len(data) < 2:
        raise FtmsError("indoor bike data too short")
    flags = struct.unpack_from("<H", data, 0)[0]
    pos = 2

    def take(fmt: str):
        nonlocal pos
        size = struct.calcsize(fmt)
        if pos + size > len(data):
            raise FtmsError("indoor bike data truncated")
        value = struct.unpack_from(fmt, data, pos)
        pos += size
        return value

    speed = cadence = power = resistance = hr = None
    if not flags & 0x0001:  # bit 0 is "more data": 0 means speed IS present
        speed = take("<H")[0] * 0.01
    if flags & 0x0002:  # average speed
        take("<H")
    if flags & 0x0004:
        cadence = take("<H")[0] * 0.5
    if flags & 0x0008:  # average cadence
        take("<H")
    if flags & 0x0010:  # total distance (uint24)
        take("<3s")
    if flags & 0x0020:
        resistance = take("<h")[0]
    if flags & 0x0040:
        power = take("<h")[0]
    if flags & 0x0080:  # average power
        take("<h")
    if flags & 0x0100:  # expended energy: total, per hour, per minute
        take("<HHB")
    if flags & 0x0200:
        hr = take("<B")[0]
    return BikeData(
        speed_kmh=speed,
        cadence_rpm=cadence,
        power_w=power,
        resistance_level=resistance,
        heart_rate=hr,
    )


BikeDataHandler = Callable[[BikeData], None]


class FtmsTrainer:
    """A connected FTMS trainer. Use as ``async with FtmsTrainer(device)``."""

    def __init__(self, device: Any, on_data: BikeDataHandler | None = None) -> None:
        self.device = device
        self.on_data = on_data
        self.client: Any = None
        self.control_granted = False
        self._responses: asyncio.Queue[tuple[int, int]] = asyncio.Queue()
        self.disconnected = asyncio.Event()
        self.power_range: tuple[int, int, int] | None = None

    async def __aenter__(self) -> "FtmsTrainer":
        from bleak import BleakClient

        loop = asyncio.get_running_loop()
        self.client = BleakClient(
            self.device,
            disconnected_callback=lambda _c: loop.call_soon_threadsafe(self.disconnected.set),
        )
        await self.client.connect()
        if self.client.services.get_service(FTMS_SERVICE_UUID) is None:
            await self.client.disconnect()
            raise FtmsError("device has no FTMS service (0x1826)")
        try:
            raw = await self.client.read_gatt_char(POWER_RANGE_UUID)
            self.power_range = struct.unpack("<hhH", bytes(raw[:6]))
        except Exception as exc:  # optional characteristic
            log.debug("power range unavailable: %s", exc)
        await self.client.start_notify(CONTROL_POINT_UUID, self._on_control)
        await self.client.start_notify(INDOOR_BIKE_DATA_UUID, self._on_bike_data)
        return self

    async def __aexit__(self, *exc: object) -> None:
        if self.client is not None and self.client.is_connected:
            try:
                if self.control_granted:
                    await self._write(encode_stop())
            except Exception:
                pass
            await self.client.disconnect()

    def _on_control(self, _char: Any, data: bytearray) -> None:
        try:
            self._responses.put_nowait(decode_control_response(bytes(data)))
        except FtmsError as exc:
            log.debug("%s", exc)

    def _on_bike_data(self, _char: Any, data: bytearray) -> None:
        try:
            parsed = decode_bike_data(bytes(data))
        except FtmsError as exc:
            log.debug("%s (%s)", exc, bytes(data).hex(" "))
            return
        if self.on_data is not None:
            self.on_data(parsed)

    async def _write(self, payload: bytes) -> None:
        await self.client.write_gatt_char(CONTROL_POINT_UUID, payload, response=True)

    async def command(self, payload: bytes, *, timeout: float = 5.0) -> None:
        """Write a control point command and wait for its success response."""
        while not self._responses.empty():  # drop stale responses
            self._responses.get_nowait()
        await self._write(payload)
        opcode = payload[0]
        deadline = asyncio.get_running_loop().time() + timeout
        while True:
            remaining = deadline - asyncio.get_running_loop().time()
            if remaining <= 0:
                raise FtmsError(f"no response to opcode 0x{opcode:02x}")
            request, result = await asyncio.wait_for(self._responses.get(), remaining)
            if request != opcode:
                continue
            if result != 0x01:
                name = RESULT_NAMES.get(result, f"0x{result:02x}")
                raise FtmsError(f"opcode 0x{opcode:02x} rejected: {name}")
            return

    async def take_control(self) -> None:
        await self.command(encode_request_control())
        await self.command(encode_start())
        self.control_granted = True

    async def set_target_power(self, watts: int) -> None:
        await self.command(encode_target_power(watts))

    async def set_grade(self, grade_percent: float) -> None:
        await self.command(encode_sim_params(grade_percent))
