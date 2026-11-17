// Power zones and FTP estimation.

export interface Zone {
  n: number;
  name: string;
  /** Inclusive lower and upper bound as a fraction of FTP; upper is null for open-ended. */
  from: number;
  to: number | null;
}

/** Coggan 7-zone model. */
export const ZONES: Zone[] = [
  { n: 1, name: 'Active recovery', from: 0, to: 0.55 },
  { n: 2, name: 'Endurance', from: 0.56, to: 0.75 },
  { n: 3, name: 'Tempo', from: 0.76, to: 0.9 },
  { n: 4, name: 'Threshold', from: 0.91, to: 1.05 },
  { n: 5, name: 'VO2 max', from: 1.06, to: 1.2 },
  { n: 6, name: 'Anaerobic', from: 1.21, to: 1.5 },
  { n: 7, name: 'Neuromuscular', from: 1.51, to: null },
];

export function zoneWatts(zone: Zone, ftp: number): { low: number; high: number | null } {
  return { low: Math.round(zone.from * ftp), high: zone.to === null ? null : Math.round(zone.to * ftp) };
}

/** Highest mean power over any window of `seconds` consecutive samples, or null if the ride is shorter. */
export function bestAverage(power: number[], seconds: number): number | null {
  if (power.length < seconds || seconds <= 0) return null;
  let sum = 0;
  for (let i = 0; i < seconds; i++) sum += power[i];
  let best = sum;
  for (let i = seconds; i < power.length; i++) {
    sum += power[i] - power[i - seconds];
    if (sum > best) best = sum;
  }
  return best / seconds;
}

export interface FtpEstimate {
  method: '20 minute test' | 'ramp test';
  watts: number;
  basis: string;
}

/** FTP suggestions from a recorded ride. Only meaningful if the ride was a maximal effort. */
export function estimateFtp(power: number[]): FtpEstimate[] {
  const out: FtpEstimate[] = [];
  const b20 = bestAverage(power, 1200);
  if (b20 !== null) out.push({ method: '20 minute test', watts: Math.round(b20 * 0.95), basis: `best 20 min ${Math.round(b20)} W × 0.95` });
  const b1 = bestAverage(power, 60);
  if (b1 !== null && power.length >= 600) out.push({ method: 'ramp test', watts: Math.round(b1 * 0.75), basis: `best 1 min ${Math.round(b1)} W × 0.75` });
  return out;
}
