// Recorded rides: 1 Hz samples plus summary statistics.

export interface RideData {
  /** Wall-clock start, ISO 8601 UTC. */
  startedAt: string;
  /** One value per second of ride time. */
  power: number[];
  cadence: number[];
  speedKmh: number[];
  /** ERG target in watts at each second (after any shift offset). */
  target: number[];
}

export interface RideStats {
  durationSec: number;
  avgPower: number;
  maxPower: number;
  normalizedPower: number;
  intensityFactor: number;
  tss: number;
  avgCadence: number;
  distanceKm: number;
}

export interface RideSummary extends RideStats {
  id: string;
  workoutId: string;
  workoutName: string;
  startedAt: string;
  ftp: number;
  /** The calendar entry this ride completed, if any. */
  scheduledItemId?: string;
}

export interface Ride extends RideSummary {
  data: RideData;
}

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

/** Normalized power: 30 s rolling mean, 4th-power mean, 4th root. */
export function normalizedPower(power: number[]): number {
  const win = 30;
  if (power.length < win) return mean(power);
  let sum = 0;
  let fourth = 0;
  let n = 0;
  for (let i = 0; i < power.length; i++) {
    sum += power[i];
    if (i >= win) sum -= power[i - win];
    if (i >= win - 1) {
      fourth += (sum / win) ** 4;
      n++;
    }
  }
  return (fourth / n) ** 0.25;
}

export function computeRideStats(data: RideData, ftp: number): RideStats {
  const n = data.power.length;
  const np = normalizedPower(data.power);
  const iff = ftp > 0 ? np / ftp : 0;
  const cadenceActive = data.cadence.filter((c) => c > 0);
  return {
    durationSec: n,
    avgPower: Math.round(mean(data.power)),
    maxPower: data.power.length ? Math.max(...data.power) : 0,
    normalizedPower: Math.round(np),
    intensityFactor: Math.round(iff * 1000) / 1000,
    tss: ftp > 0 ? Math.round(((n * np * iff) / (ftp * 3600)) * 1000) / 10 : 0,
    avgCadence: Math.round(mean(cadenceActive)),
    distanceKm: Math.round((data.speedKmh.reduce((s, v) => s + v, 0) / 3600) * 100) / 100,
  };
}
