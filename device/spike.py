"""Milestone 0 hardware spike: KICKR Core 2 (FTMS/ERG) + Zwift Ride shifting.

Connects to the trainer and the Ride controller halves at the same time, prints
live power/cadence and shift presses, steps ERG target power, and writes a JSONL
log you can send back. Run on the Windows PC with the Bluetooth adapter.

    py spike.py                      # full test
    py spike.py --no-trainer         # controller only
    py spike.py --no-controller      # trainer only
    py spike.py --scan-only          # just list what is visible
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import sys
import time
from pathlib import Path

from cadence_device.buttons import ButtonEdges, shift_direction
from cadence_device.ftms import FTMS_SERVICE_UUID, BikeData, FtmsError, FtmsTrainer

T0 = time.monotonic()
_SCAN_LOCK: asyncio.Lock | None = None


def scan_lock() -> asyncio.Lock:
    # Windows BLE scans collide if two run at once, so serialise them.
    global _SCAN_LOCK
    if _SCAN_LOCK is None:
        _SCAN_LOCK = asyncio.Lock()
    return _SCAN_LOCK

LOG_FILE = None


def log_event(kind: str, **data) -> None:
    rec = {"t": round(time.monotonic() - T0, 3), "kind": kind, **data}
    line = json.dumps(rec, default=str)
    if kind == "error":
        print(f"ERROR: {rec.get('msg')}")
    else:
        print(line if kind in ("step", "result") else _pretty(rec))
    if LOG_FILE:
        LOG_FILE.write(line + "\n")
        LOG_FILE.flush()


def _pretty(rec: dict) -> str:
    rest = " ".join(f"{k}={v}" for k, v in rec.items() if k not in ("t", "kind"))
    return f"[{rec['t']:7.1f}s] {rec['kind']:<9} {rest}"


async def find_trainer(name_hint: str, address: str | None, timeout: float):
    from bleak import BleakScanner

    async with scan_lock():
        found = await BleakScanner.discover(timeout=timeout, return_adv=True)
    candidates = []
    for device, adv in found.values():
        name = adv.local_name or device.name or ""
        has_ftms = FTMS_SERVICE_UUID in [u.lower() for u in adv.service_uuids]
        if address and device.address.lower() == address.lower():
            return device
        if has_ftms or name_hint.lower() in name.lower():
            candidates.append((device, name, adv.rssi, has_ftms))
    for device, name, rssi, ftms in candidates:
        log_event("scan", kind_of="trainer?", name=name, address=device.address, rssi=rssi, ftms=ftms)
    if not candidates:
        return None
    candidates.sort(key=lambda c: (not c[3], -(c[2] or -999)))
    return candidates[0][0]


async def run_controller(args, stop: asyncio.Event, state: dict) -> None:
    from ridecontroller.ble import RideConnection, scan
    from ridecontroller.protocol import BatteryLevel, ControllerInput

    async with scan_lock():
        controllers = await scan(timeout=args.scan_time, ride_only=False)
    for c in controllers:
        log_event("scan", kind_of="zwift", name=c.name, address=c.address, type=c.device_type, rssi=c.rssi)
    controllers = [c for c in controllers if c.is_ride] or controllers
    if not controllers:
        log_event("error", msg="no Zwift controller found: wake it, and close Zwift/Companion")
        return

    edges = {c.address: ButtonEdges() for c in controllers}

    def handler(conn, message):
        if isinstance(message, ControllerInput):
            pressed, released = edges[conn.address].update(message.buttons)
            for name in pressed:
                direction = shift_direction(name)
                state["shifts"] += direction != 0
                log_event("button", device=conn.name, pressed=name, shift=direction,
                          map=hex(message.raw_button_map), analog=message.analog)
            for name in released:
                log_event("button", device=conn.name, released=name)
            state["buttons_seen"] += len(pressed)
        elif isinstance(message, BatteryLevel):
            log_event("battery", device=conn.name, percent=message.percent)

    conns = [
        RideConnection(c, handler, on_state_change=lambda conn, up: log_event(
            "link", device=conn.name, connected=up))
        for c in controllers
    ]
    await asyncio.gather(*(c.run(stop) for c in conns))


async def run_trainer(args, stop: asyncio.Event, state: dict) -> None:
    device = await find_trainer(args.trainer_name, args.trainer_address, args.scan_time)
    if device is None:
        log_event("error", msg="no FTMS trainer found: wake the KICKR and close Zwift/Wahoo apps")
        return
    log_event("step", msg=f"connecting to trainer {device.name} {device.address}")

    def on_data(d: BikeData) -> None:
        state["last"] = d
        state["samples"] += 1

    try:
        async with FtmsTrainer(device, on_data) as trainer:
            log_event("link", device="trainer", connected=True, power_range=trainer.power_range)
            await trainer.take_control()
            log_event("step", msg="control granted")
            steps = [args.base_watts, args.base_watts + 50, args.base_watts]
            for watts in steps:
                if stop.is_set():
                    break
                t_cmd = time.monotonic()
                await trainer.set_target_power(watts)
                log_event("step", msg=f"ERG target {watts} W accepted",
                          ack_ms=round((time.monotonic() - t_cmd) * 1000))
                end = time.monotonic() + args.step_seconds
                while time.monotonic() < end and not stop.is_set():
                    await asyncio.sleep(1.0)
                    d = state.get("last")
                    if d:
                        log_event("ride", target=watts, power=d.power_w, cadence=d.cadence_rpm,
                                  speed=d.speed_kmh)
            if not stop.is_set() and not args.no_grade:
                await trainer.set_grade(2.0)
                log_event("step", msg="sim grade 2.0% accepted")
                await asyncio.sleep(5)
    except FtmsError as exc:
        log_event("error", msg=f"FTMS: {exc}")


async def main_async(args) -> int:
    stop = asyncio.Event()
    state = {"shifts": 0, "buttons_seen": 0, "samples": 0, "last": None}
    tasks = []
    if args.scan_only:
        args.no_trainer = True
        await run_controller_scan_only(args)
        return 0
    if not args.no_controller:
        tasks.append(asyncio.create_task(run_controller(args, stop, state)))
    trainer_task = None
    if not args.no_trainer:
        trainer_task = asyncio.create_task(run_trainer(args, stop, state))
        tasks.append(trainer_task)

    if trainer_task is not None:
        await trainer_task  # the ERG sequence defines the test length
        if not args.no_controller:
            log_event("step", msg=f"ERG sequence done; keep pressing shifts for {args.tail_seconds}s")
            await asyncio.sleep(args.tail_seconds)
    else:
        log_event("step", msg=f"controller only: press buttons for {args.tail_seconds}s")
        await asyncio.sleep(args.tail_seconds)
    stop.set()
    await asyncio.gather(*tasks, return_exceptions=True)
    log_event("result", shifts=state["shifts"], buttons=state["buttons_seen"],
              trainer_samples=state["samples"])
    return 0


async def run_controller_scan_only(args) -> None:
    from ridecontroller.ble import scan
    for c in await scan(timeout=args.scan_time, ride_only=False):
        log_event("scan", kind_of="zwift", name=c.name, address=c.address, type=c.device_type, rssi=c.rssi)
    await find_trainer(args.trainer_name, args.trainer_address, args.scan_time)


def main() -> int:
    global LOG_FILE
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--no-trainer", action="store_true")
    p.add_argument("--no-controller", action="store_true")
    p.add_argument("--scan-only", action="store_true")
    p.add_argument("--trainer-name", default="KICKR")
    p.add_argument("--trainer-address")
    p.add_argument("--base-watts", type=int, default=150)
    p.add_argument("--step-seconds", type=int, default=20)
    p.add_argument("--tail-seconds", type=int, default=30)
    p.add_argument("--scan-time", type=float, default=10.0)
    p.add_argument("--no-grade", action="store_true", help="skip the simulation-grade test")
    p.add_argument("--log", default="spike-log.jsonl")
    p.add_argument("--debug", action="store_true")
    args = p.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.debug else logging.WARNING)
    LOG_FILE = open(Path(args.log), "w", encoding="utf-8")
    import platform

    try:
        import bleak
        bleak_version = getattr(bleak, "__version__", "?")
    except ImportError:
        bleak_version = "not installed"
    log_event("env", python=platform.python_version(), system=platform.platform(), bleak=bleak_version, argv=sys.argv[1:])
    try:
        return asyncio.run(main_async(args))
    except KeyboardInterrupt:
        return 130
    except Exception as exc:  # report instead of a bare traceback; the log carries it back to me
        import traceback

        log_event("error", msg=f"{type(exc).__name__}: {exc}", trace=traceback.format_exc())
        print("\nThe test stopped with an error (details saved in the log).")
        print("Common causes: Bluetooth is off, another app (Zwift, Wahoo, Companion) is connected to the device.")
        return 1
    finally:
        LOG_FILE.close()


if __name__ == "__main__":
    sys.exit(main())
