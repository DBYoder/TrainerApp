import asyncio
import json

import pytest
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

from cadence_device.backend import SimBackend
from cadence_device.service import DeviceService

TOKEN = "s3cret"


async def with_service(fn, backend=None):
    backend = backend or SimBackend(tick=0.02, seed=1)
    service = DeviceService(backend, TOKEN)
    async with serve(service.handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        await fn(f"ws://127.0.0.1:{port}", backend)


async def recv_until(ws, kind, limit=50):
    for _ in range(limit):
        msg = json.loads(await asyncio.wait_for(ws.recv(), 3))
        if msg["type"] == kind:
            return msg
    raise AssertionError(f"never saw {kind}")


def run(fn, **kw):
    asyncio.run(with_service(fn, **kw))


def test_rejects_bad_token():
    async def body(url, _b):
        async with connect(f"{url}/?token=wrong") as ws:
            with pytest.raises(ConnectionClosed) as e:
                await asyncio.wait_for(ws.recv(), 3)
            assert e.value.rcvd.code == 4401

    run(body)


def test_hello_scan_connect_samples_and_shift():
    async def body(url, backend):
        async with connect(f"{url}/?token={TOKEN}") as ws:
            hello = await recv_until(ws, "hello")
            assert hello["version"] == 1 and hello["backend"] == "sim"
            await ws.send(json.dumps({"type": "scan"}))
            devices = await recv_until(ws, "devices")
            assert devices["trainers"][0]["id"] == "sim-kickr"
            await ws.send(json.dumps({"type": "connect", "trainerId": "sim-kickr", "controllerIds": ["sim-ride-left"]}))
            status = await recv_until(ws, "status")
            assert status["trainer"]["state"] == "connecting"
            await ws.send(json.dumps({"type": "target_power", "watts": 200}))
            sample = None
            for _ in range(40):  # power should climb toward the target
                sample = await recv_until(ws, "sample")
                if sample["powerW"] > 150:
                    break
            assert sample["powerW"] > 150
            await ws.send(json.dumps({"type": "sim_shift", "dir": -1}))
            assert (await recv_until(ws, "shift"))["dir"] == -1

    run(body)


def test_validation_errors_keep_the_link_open():
    async def body(url, _b):
        async with connect(f"{url}/?token={TOKEN}") as ws:
            await recv_until(ws, "hello")
            for bad in ['not json', '{"type":"target_power","watts":99999}', '{"type":"grade","percent":"x"}', '{"type":"nope"}', '{"type":"connect","controllerIds":"a"}']:
                await ws.send(bad)
                assert (await recv_until(ws, "error"))["message"]
            await ws.send(json.dumps({"type": "ping"}))
            await recv_until(ws, "pong")

    run(body)


def test_last_client_leaving_zeroes_the_trainer():
    async def body(url, backend):
        async with connect(f"{url}/?token={TOKEN}") as ws:
            await recv_until(ws, "hello")
            await ws.send(json.dumps({"type": "connect", "trainerId": "sim-kickr", "controllerIds": []}))
            await ws.send(json.dumps({"type": "target_power", "watts": 250}))
            await recv_until(ws, "sample")
            assert backend.target == 250
        await asyncio.sleep(0.2)
        assert backend.target == 0 and not backend.trainer_connected

    run(body)
