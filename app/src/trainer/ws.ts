import type { ShiftDirection, TrainerClient, TrainerSample } from './types';

export interface DiscoveredDevice {
  id: string;
  name: string;
  rssi?: number;
}

export interface DeviceList {
  trainers: DiscoveredDevice[];
  controllers: DiscoveredDevice[];
}

export interface LinkStatus {
  trainer: { state: 'disconnected' | 'connecting' | 'connected'; name?: string };
  controller: { state: 'disconnected' | 'connecting' | 'connected'; name?: string };
}

type Listener<T> = (v: T) => void;

/**
 * Talks to the Python device service over a local WebSocket (protocol in
 * device/cadence_device/service.py). Reconnects if the link drops.
 */
export class DeviceClient implements TrainerClient {
  readonly name: string;
  private ws: WebSocket | null = null;
  private wantOpen = false;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private samples = new Set<Listener<TrainerSample>>();
  private shifts = new Set<Listener<ShiftDirection>>();
  private statuses = new Set<Listener<LinkStatus>>();
  private errors = new Set<Listener<string>>();
  private devices = new Set<Listener<DeviceList>>();
  private links = new Set<Listener<boolean>>();
  status: LinkStatus = { trainer: { state: 'disconnected' }, controller: { state: 'disconnected' } };
  backend = '';
  private lastTarget: number | null = null;

  constructor(private url: string, label = 'Device service') {
    this.name = label;
  }

  /** Resolves once the service says hello; rejects if it cannot be reached. */
  connect(): Promise<void> {
    this.wantOpen = true;
    return new Promise((resolve, reject) => {
      let settled = false;
      const open = () => {
        const ws = new WebSocket(this.url);
        this.ws = ws;
        ws.onmessage = (ev) => {
          const msg = JSON.parse(String(ev.data)) as Record<string, any>;
          if (msg.type === 'hello') {
            this.backend = msg.backend;
            this.retry = 0;
            this.links.forEach((l) => l(true));
            if (this.lastTarget !== null) this.setTargetPower(this.lastTarget);
            if (!settled) { settled = true; resolve(); }
          } else this.dispatch(msg);
        };
        // Browsers fire error then close; Node's WebSocket fires only error for a failed
        // connection. Handle whichever comes first, once per socket.
        let closed = false;
        const onGone = () => {
          if (closed) return;
          closed = true;
          this.links.forEach((l) => l(false));
          if (!settled) { settled = true; reject(new Error('device service unreachable')); }
          if (this.wantOpen) {
            const delay = Math.min(10_000, 500 * 2 ** this.retry++);
            this.timer = setTimeout(open, delay);
          }
        };
        ws.onclose = onGone;
        ws.onerror = onGone;
      };
      open();
    });
  }

  private dispatch(msg: Record<string, any>): void {
    switch (msg.type) {
      case 'sample':
        this.samples.forEach((l) => l({ powerW: msg.powerW, cadenceRpm: msg.cadenceRpm, speedKmh: msg.speedKmh }));
        break;
      case 'shift':
        this.shifts.forEach((l) => l(msg.dir > 0 ? 1 : -1));
        break;
      case 'status':
        this.status = {
          trainer: { ...this.status.trainer, ...msg.trainer },
          controller: { ...this.status.controller, ...msg.controller },
        };
        this.statuses.forEach((l) => l(this.status));
        break;
      case 'devices':
        this.devices.forEach((l) => l({ trainers: msg.trainers ?? [], controllers: msg.controllers ?? [] }));
        break;
      case 'error':
        this.errors.forEach((l) => l(String(msg.message)));
        break;
    }
  }

  private send(msg: object): boolean {
    if (this.ws?.readyState !== 1) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  disconnect(): void {
    this.wantOpen = false;
    if (this.timer) clearTimeout(this.timer);
    this.send({ type: 'disconnect' });
    this.ws?.close();
    this.ws = null;
  }

  scan(): void { this.send({ type: 'scan' }); }
  /** Drop the trainer and controller but keep the link to the service. */
  disconnectDevices(): void {
    this.lastTarget = null;
    this.send({ type: 'disconnect' });
  }
  connectDevices(trainerId: string | null, controllerIds: string[]): void {
    this.send({ type: 'connect', trainerId, controllerIds });
  }
  setTargetPower(watts: number): void {
    this.lastTarget = watts;
    this.send({ type: 'target_power', watts: Math.round(watts) });
  }
  setGrade(percent: number): void { this.send({ type: 'grade', percent }); }
  /** Test/sim backend only. */
  simulateShift(dir: ShiftDirection): void { this.send({ type: 'sim_shift', dir }); }

  private on<T>(set: Set<Listener<T>>, cb: Listener<T>): () => void {
    set.add(cb);
    return () => set.delete(cb);
  }
  onSample(cb: Listener<TrainerSample>) { return this.on(this.samples, cb); }
  onShift(cb: Listener<ShiftDirection>) { return this.on(this.shifts, cb); }
  onStatus(cb: Listener<LinkStatus>) { return this.on(this.statuses, cb); }
  onError(cb: Listener<string>) { return this.on(this.errors, cb); }
  onDevices(cb: Listener<DeviceList>) { return this.on(this.devices, cb); }
  /** Called with true when the service link is up, false when it drops. */
  onLink(cb: Listener<boolean>) { return this.on(this.links, cb); }
}
