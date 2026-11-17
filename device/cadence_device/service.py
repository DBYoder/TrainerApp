"""Local WebSocket service the Cadence app uses to reach the trainer and controller.

Protocol (JSON text frames, version 1)

client -> service
  {"type": "scan"}
  {"type": "connect", "trainerId": str | null, "controllerIds": [str]}
  {"type": "target_power", "watts": int}
  {"type": "grade", "percent": float}
  {"type": "disconnect"}
  {"type": "ping"}

service -> client
  {"type": "hello", "version": 1, "backend": str}
  {"type": "devices", "trainers": [...], "controllers": [...]}
  {"type": "status", "trainer": {"state", "name"?}, "controller": {...}}
  {"type": "sample", "powerW": int, "cadenceRpm": int, "speedKmh": float}
  {"type": "shift", "dir": 1 | -1}
  {"type": "button", "name": str, "pressed": bool}
  {"type": "error", "message": str}
  {"type": "pong"}

Security: binds to 127.0.0.1 only and requires ``?token=...`` matching the token
the app generated, so other local web pages cannot drive the trainer.
"""

from __future__ import annotations

import argparse
import asyncio
import hmac
import json
import logging
import sys
from typing import Any
from urllib.parse import parse_qs, urlparse

from websockets.asyncio.server import ServerConnection, serve

from .backend import DeviceBackend, SimBackend

log = logging.getLogger("cadence_device")
PROTOCOL_VERSION = 1
MAX_WATTS = 2500


class DeviceService:
    def __init__(self, backend: DeviceBackend, token: str) -> None:
        self.backend = backend
        self.token = token
        self.clients: set[ServerConnection] = set()
        backend.set_emit(self.broadcast)

    async def broadcast(self, event: dict[str, Any]) -> None:
        text = json.dumps(event)
        for ws in list(self.clients):
            try:
                await ws.send(text)
            except Exception:  # client went away; its handler will clean up
                pass

    def authorised(self, ws: ServerConnection) -> bool:
        query = parse_qs(urlparse(ws.request.path).query) if ws.request else {}
        supplied = (query.get("token") or [""])[0]
        return hmac.compare_digest(supplied.encode(), self.token.encode())

    async def handler(self, ws: ServerConnection) -> None:
        if not self.authorised(ws):
            await ws.close(code=4401, reason="bad token")
            return
        self.clients.add(ws)
        try:
            await ws.send(json.dumps({"type": "hello", "version": PROTOCOL_VERSION, "backend": self.backend.name}))
            async for raw in ws:
                await self.handle(ws, raw)
        finally:
            self.clients.discard(ws)
            if not self.clients:
                # Never leave the trainer holding a target with nobody in charge.
                try:
                    await self.backend.disconnect()
                except Exception:
                    log.exception("disconnect on last client failed")

    async def handle(self, ws: ServerConnection, raw: str | bytes) -> None:
        try:
            msg = json.loads(raw)
            kind = msg["type"]
        except (ValueError, KeyError, TypeError):
            await ws.send(json.dumps({"type": "error", "message": "malformed message"}))
            return
        try:
            if kind == "ping":
                await ws.send(json.dumps({"type": "pong"}))
            elif kind == "scan":
                found = await self.backend.scan()
                await ws.send(json.dumps({"type": "devices", **found}))
            elif kind == "connect":
                ids = msg.get("controllerIds") or []
                if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
                    raise ValueError("controllerIds must be a list of strings")
                await self.backend.connect(msg.get("trainerId"), ids)
            elif kind == "target_power":
                watts = int(msg["watts"])
                if not 0 <= watts <= MAX_WATTS:
                    raise ValueError(f"watts out of range: {watts}")
                await self.backend.set_target_power(watts)
            elif kind == "grade":
                percent = float(msg["percent"])
                if not -40 <= percent <= 40:
                    raise ValueError(f"grade out of range: {percent}")
                await self.backend.set_grade(percent)
            elif kind == "disconnect":
                await self.backend.disconnect()
            elif kind == "sim_shift":
                await self.backend.sim_shift(int(msg.get("dir", 1)))
            else:
                raise ValueError(f"unknown message type: {kind}")
        except Exception as exc:  # report to the client instead of dropping the link
            log.warning("%s failed: %s", kind, exc)
            await ws.send(json.dumps({"type": "error", "message": f"{kind}: {exc}"}))


def make_backend(name: str) -> DeviceBackend:
    if name == "sim":
        return SimBackend()
    if name == "ble":
        from .ble_backend import BleBackend  # imported lazily: needs bleak and the RideController package

        return BleBackend()
    raise SystemExit(f"unknown backend {name!r}")


async def run(host: str, port: int, token: str, backend: DeviceBackend) -> None:
    service = DeviceService(backend, token)
    async with serve(service.handler, host, port) as server:
        actual = server.sockets[0].getsockname()[1]
        # The app reads this line to learn the port.
        print(json.dumps({"listening": actual}), flush=True)
        await asyncio.Future()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Cadence device service")
    p.add_argument("--port", type=int, default=0, help="0 = pick a free port")
    p.add_argument("--token", required=True)
    p.add_argument("--backend", choices=["sim", "ble"], default="sim")
    p.add_argument("--debug", action="store_true")
    args = p.parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.debug else logging.INFO, stream=sys.stderr)
    try:
        asyncio.run(run("127.0.0.1", args.port, args.token, make_backend(args.backend)))
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
