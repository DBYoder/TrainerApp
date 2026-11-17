// Workout model. Power is always a fraction of FTP (1.0 = 100% FTP).

export type Block =
  | { kind: 'steady'; durationSec: number; power: number; label?: string }
  | { kind: 'ramp'; durationSec: number; from: number; to: number; label?: string }
  | {
      kind: 'intervals';
      reps: number;
      onSec: number;
      onPower: number;
      offSec: number;
      offPower: number;
      label?: string;
    };

export interface Workout {
  id: string;
  /** Where a library workout came from (shown in the UI). */
  source?: string;
  /** Precomputed for imported library workouts. */
  metrics?: Metrics;
  name: string;
  description: string;
  tags: string[];
  blocks: Block[];
}

/** One constant or linearly ramping piece of the ride. */
export interface Segment {
  durationSec: number;
  from: number;
  to: number;
  label?: string;
}

export function flatten(blocks: Block[]): Segment[] {
  const out: Segment[] = [];
  for (const b of blocks) {
    if (b.kind === 'steady') {
      out.push({ durationSec: b.durationSec, from: b.power, to: b.power, label: b.label });
    } else if (b.kind === 'ramp') {
      out.push({ durationSec: b.durationSec, from: b.from, to: b.to, label: b.label });
    } else {
      for (let i = 0; i < b.reps; i++) {
        out.push({ durationSec: b.onSec, from: b.onPower, to: b.onPower, label: `${b.label ?? 'Interval'} ${i + 1}/${b.reps}` });
        if (b.offSec > 0 && i < b.reps - 1)
          out.push({ durationSec: b.offSec, from: b.offPower, to: b.offPower, label: 'Recovery' });
      }
    }
  }
  return out.filter((s) => s.durationSec > 0);
}

export function totalSeconds(blocks: Block[]): number {
  return flatten(blocks).reduce((sum, s) => sum + s.durationSec, 0);
}

/** Target power (fraction of FTP) at elapsed time t, or null past the end. */
export function powerAt(segments: Segment[], t: number): number | null {
  let start = 0;
  for (const s of segments) {
    if (t < start + s.durationSec) {
      const f = (t - start) / s.durationSec;
      return s.from + (s.to - s.from) * f;
    }
    start += s.durationSec;
  }
  return null;
}

/** Index of the segment active at time t (or -1). */
export function segmentIndexAt(segments: Segment[], t: number): number {
  let start = 0;
  for (let i = 0; i < segments.length; i++) {
    if (t < start + segments[i].durationSec) return i;
    start += segments[i].durationSec;
  }
  return -1;
}

export interface Metrics {
  durationSec: number;
  /** Normalized power as a fraction of FTP (equals Intensity Factor). */
  intensityFactor: number;
  tss: number;
}

/** Normalized power: 30 s rolling mean, 4th-power mean, 4th root (1 Hz samples). */
export function computeMetrics(blocks: Block[]): Metrics {
  const segs = flatten(blocks);
  const dur = segs.reduce((s, x) => s + x.durationSec, 0);
  if (dur === 0) return { durationSec: 0, intensityFactor: 0, tss: 0 };
  const samples: number[] = [];
  for (const seg of segs) {
    for (let t = 0; t < seg.durationSec; t++) {
      samples.push(seg.from + (seg.to - seg.from) * ((t + 0.5) / seg.durationSec));
    }
  }
  const win = 30;
  let sum = 0;
  let fourth = 0;
  let n = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i];
    if (i >= win) sum -= samples[i - win];
    if (i >= win - 1) {
      fourth += (sum / win) ** 4;
      n++;
    }
  }
  // Workouts shorter than the window: fall back to the plain mean.
  const np = n > 0 ? (fourth / n) ** 0.25 : samples.reduce((a, b) => a + b, 0) / samples.length;
  return { durationSec: dur, intensityFactor: np, tss: (dur / 3600) * np * np * 100 };
}

export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

/** Zone colour index 1-7 (Coggan) for a fraction of FTP. */
export function zoneOf(power: number): number {
  if (power < 0.55) return 1;
  if (power < 0.76) return 2;
  if (power < 0.91) return 3;
  if (power < 1.06) return 4;
  if (power < 1.21) return 5;
  if (power < 1.51) return 6;
  return 7;
}

/** Precomputed metrics for library workouts, computed on demand otherwise. */
export function metricsOf(w: Workout): Metrics {
  return w.metrics ?? computeMetrics(w.blocks);
}

export interface SegmentInfo {
  index: number;
  remainingSec: number;
  next: Segment | null;
}

/** Which segment is active at time t, how long is left in it, and what follows. */
export function segmentInfoAt(segments: Segment[], t: number): SegmentInfo | null {
  let start = 0;
  for (let i = 0; i < segments.length; i++) {
    const end = start + segments[i].durationSec;
    if (t < end) return { index: i, remainingSec: Math.ceil(end - t), next: segments[i + 1] ?? null };
    start = end;
  }
  return null;
}
