import type { RideData } from '../core/ride';

interface Props {
  data: RideData;
  height?: number;
}

const W = 1000;

/** Recorded power (solid) against the ERG target (dashed). */
export function RideChart({ data, height = 180 }: Props) {
  const n = data.power.length;
  if (n < 2) return <div className="chart-empty">Not enough data</div>;
  const peak = Math.max(100, ...data.power, ...data.target) * 1.1;
  const step = Math.max(1, Math.floor(n / 800)); // keep the polyline light
  const line = (arr: number[]) =>
    arr
      .map((v, i) => [i, v] as const)
      .filter(([i]) => i % step === 0)
      .map(([i, v]) => `${(i / (n - 1)) * W},${height - (v / peak) * height}`)
      .join(' ');
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" style={{ height }} role="img" aria-label="Recorded power against target">
      <polyline className="target-line" fill="none" points={line(data.target)} />
      <polyline className="power-line" fill="none" points={line(data.power)} />
    </svg>
  );
}
