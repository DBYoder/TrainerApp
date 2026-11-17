import type { ShiftDirection, TrainerClient, TrainerSample } from './types';

/** Simulated KICKR: power follows the target with lag and noise. */
export class MockTrainer implements TrainerClient {
  readonly name = 'Simulated trainer';
  private target = 0;
  private power = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sampleCbs = new Set<(s: TrainerSample) => void>();
  private shiftCbs = new Set<(d: ShiftDirection) => void>();

  async connect(): Promise<void> {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.power += (this.target - this.power) * 0.35 + (Math.random() - 0.5) * 4;
      const p = Math.max(0, Math.round(this.power));
      const s: TrainerSample = {
        powerW: p,
        cadenceRpm: p > 0 ? Math.round(88 + (Math.random() - 0.5) * 4) : 0,
        speedKmh: Math.round(p * 0.12 * 10) / 10,
      };
      this.sampleCbs.forEach((cb) => cb(s));
    }, 1000);
  }

  disconnect(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  setTargetPower(watts: number): void {
    this.target = watts;
  }

  onSample(cb: (s: TrainerSample) => void): () => void {
    this.sampleCbs.add(cb);
    return () => this.sampleCbs.delete(cb);
  }

  onShift(cb: (d: ShiftDirection) => void): () => void {
    this.shiftCbs.add(cb);
    return () => this.shiftCbs.delete(cb);
  }

  simulateShift(dir: ShiftDirection): void {
    this.shiftCbs.forEach((cb) => cb(dir));
  }
}
