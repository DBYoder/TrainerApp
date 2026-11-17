"""Quick no-hardware check that this machine can run the Cadence device service.

    python selfcheck.py

Checks Python, the packages, Bluetooth visibility, and a full round trip through the
device service using the simulated backend.
"""

from __future__ import annotations

import asyncio
import json
import platform
import sys

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" - {detail}" if detail else ""))


def main() -> int:
    print(f"Python {platform.python_version()} on {platform.platform()}")
    check("Python 3.10 or newer", sys.version_info >= (3, 10), platform.python_version())

    for mod in ("bleak", "websockets"):
        try:
            m = __import__(mod)
            check(f"import {mod}", True, getattr(m, "__version__", ""))
        except Exception as exc:
            check(f"import {mod}", False, f"{exc}. Run 1-setup.bat again.")
    try:
        from ridecontroller.ble import scan  # noqa: F401
        from ridecontroller.protocol import decode_packet, encode_keypad_status

        pkt = encode_keypad_status({"shift_up_right"})
        decoded = decode_packet(pkt)
        check("Zwift Ride decoder", "shift_up_right" in decoded.buttons, "shift_up_right round trip")
    except Exception as exc:
        check("Zwift Ride decoder", False, str(exc))

    async def bluetooth() -> None:
        try:
            from bleak import BleakScanner

            found = await BleakScanner.discover(timeout=3.0)
            check("Bluetooth adapter works", True, f"{len(found)} BLE devices seen in 3 s")
        except Exception as exc:
            check("Bluetooth adapter works", False, f"{exc}. Is Bluetooth switched on?")

    asyncio.run(bluetooth())

    async def service() -> None:
        try:
            from websockets.asyncio.client import connect
            from websockets.asyncio.server import serve

            from cadence_device.backend import SimBackend
            from cadence_device.service import DeviceService

            svc = DeviceService(SimBackend(tick=0.05, seed=1), "t")
            async with serve(svc.handler, "127.0.0.1", 0) as server:
                port = server.sockets[0].getsockname()[1]
                async with connect(f"ws://127.0.0.1:{port}/?token=t") as ws:
                    hello = json.loads(await ws.recv())
                    await ws.send(json.dumps({"type": "connect", "trainerId": "sim-kickr", "controllerIds": []}))
                    await ws.send(json.dumps({"type": "target_power", "watts": 200}))
                    power = 0
                    for _ in range(60):
                        msg = json.loads(await asyncio.wait_for(ws.recv(), 3))
                        if msg["type"] == "sample":
                            power = msg["powerW"]
                            if power > 120:
                                break
            check("Device service (simulated)", hello["backend"] == "sim" and power > 120, f"power reached {power} W")
        except Exception as exc:
            check("Device service (simulated)", False, str(exc))

    asyncio.run(service())

    bad = [r for r in results if not r[1]]
    print()
    print("ALL CHECKS PASSED" if not bad else f"{len(bad)} CHECK(S) FAILED")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
