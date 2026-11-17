import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import type { WebSocket as ServerSocket } from 'ws';
import { DeviceClient } from './ws';

const servers: WebSocketServer[] = [];
afterEach(() => { servers.splice(0).forEach((s) => s.close()); });

function fakeService() {
  const wss = new WebSocketServer({ port: 0 });
  servers.push(wss);
  const received: any[] = [];
  const sockets: ServerSocket[] = [];
  wss.on('connection', (ws) => {
    sockets.push(ws);
    ws.send(JSON.stringify({ type: 'hello', version: 1, backend: 'fake' }));
    ws.on('message', (m) => received.push(JSON.parse(String(m))));
  });
  const port = (wss.address() as { port: number }).port;
  return { url: `ws://127.0.0.1:${port}`, received, sockets };
}
const until = async (fn: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('DeviceClient', () => {
  it('connects, sends commands, and dispatches events', async () => {
    const svc = fakeService();
    const c = new DeviceClient(svc.url);
    await c.connect();
    expect(c.backend).toBe('fake');

    const got = { samples: [] as number[], shifts: [] as number[], errors: [] as string[], statuses: [] as string[] };
    c.onSample((s) => got.samples.push(s.powerW));
    c.onShift((d) => got.shifts.push(d));
    c.onError((e) => got.errors.push(e));
    c.onStatus((s) => got.statuses.push(`${s.trainer.state}/${s.controller.state}`));

    c.setTargetPower(199.6);
    c.connectDevices('t1', ['c1', 'c2']);
    await until(() => svc.received.length === 2);
    expect(svc.received[0]).toEqual({ type: 'target_power', watts: 200 });
    expect(svc.received[1]).toEqual({ type: 'connect', trainerId: 't1', controllerIds: ['c1', 'c2'] });

    const ws = svc.sockets[0];
    ws.send(JSON.stringify({ type: 'sample', powerW: 180, cadenceRpm: 90, speedKmh: 30 }));
    ws.send(JSON.stringify({ type: 'shift', dir: -1 }));
    ws.send(JSON.stringify({ type: 'status', trainer: { state: 'connected', name: 'K' } }));
    ws.send(JSON.stringify({ type: 'status', controller: { state: 'connecting' } }));
    ws.send(JSON.stringify({ type: 'error', message: 'boom' }));
    await until(() => got.errors.length === 1);
    expect(got.samples).toEqual([180]);
    expect(got.shifts).toEqual([-1]);
    expect(got.statuses).toEqual(['connected/disconnected', 'connected/connecting']);
    expect(got.errors).toEqual(['boom']);
    c.disconnect();
  });

  it('disconnectDevices keeps the link and stops resending the target after reconnect', async () => {
    const svc = fakeService();
    const c = new DeviceClient(svc.url);
    await c.connect();
    c.setTargetPower(180);
    c.disconnectDevices();
    await until(() => svc.received.length === 2);
    expect(svc.received[1]).toEqual({ type: 'disconnect' });
    svc.sockets[0].terminate();
    await until(() => svc.sockets.length === 2, 4000);
    await new Promise((r) => setTimeout(r, 200));
    expect(svc.received.filter((m) => m.type === 'target_power')).toHaveLength(1); // not resent
    c.disconnect();
  });

  it('rejects when nothing is listening', async () => {
    const c = new DeviceClient('ws://127.0.0.1:1');
    await expect(c.connect()).rejects.toThrow(/unreachable/);
    c.disconnect();
  });

  it('reconnects and resends the last target power', async () => {
    const svc = fakeService();
    const c = new DeviceClient(svc.url);
    await c.connect();
    c.setTargetPower(150);
    await until(() => svc.received.length === 1);
    svc.sockets[0].terminate();
    await until(() => svc.sockets.length === 2, 4000);
    await until(() => svc.received.filter((m) => m.type === 'target_power').length === 2, 4000);
    expect(svc.received.at(-1)).toEqual({ type: 'target_power', watts: 150 });
    c.disconnect();
  });
});
