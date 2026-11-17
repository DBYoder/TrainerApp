// The UI talks to hardware only through this interface. MockTrainer is used for
// development; a WebSocket client to the Python device service replaces it later.

export interface TrainerSample {
  powerW: number;
  cadenceRpm: number;
  speedKmh: number;
}

export type ShiftDirection = 1 | -1;

export interface TrainerClient {
  readonly name: string;
  connect(): Promise<void>;
  disconnect(): void;
  setTargetPower(watts: number): void;
  onSample(cb: (s: TrainerSample) => void): () => void;
  onShift(cb: (dir: ShiftDirection) => void): () => void;
  /** Mock only: simulate a shift press (handy for keyboard testing). */
  simulateShift?(dir: ShiftDirection): void;
}
