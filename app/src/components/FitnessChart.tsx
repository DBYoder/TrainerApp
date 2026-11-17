import type { LoadPoint } from '../core/load';

const W = 1000;
const H = 180;

/** Fitness (CTL), fatigue (ATL) and form (TSB) over time. Days after today are shaded as a projection. */
export function FitnessChart({ points }: { points: LoadPoint[] }) {
  if (points.length < 2) return <div className="chart-empty">Not enough data yet</div>;
  const hi = Math.max(20, ...points.flatMap((p) => [p.ctl, p.atl])) * 1.1;
  const lo = Math.min(0, ...points.map((p) => p.tsb)) * 1.1;
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const line = (f: (p: LoadPoint) => number) => points.map((p, i) => `${x(i)},${y(f(p))}`).join(' ');
  const firstProjected = points.findIndex((p) => p.projected);
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }} role="img" aria-label="Fitness, fatigue and form">
        {firstProjected > 0 && <rect x={x(firstProjected)} y="0" width={W - x(firstProjected)} height={H} className="projection" />}
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="ftp-line" />
        <polyline className="line-tsb" fill="none" points={line((p) => p.tsb)} />
        <polyline className="line-atl" fill="none" points={line((p) => p.atl)} />
        <polyline className="line-ctl" fill="none" points={line((p) => p.ctl)} />
      </svg>
      <p className="muted legend">
        <span className="key ctl" /> Fitness (CTL) <span className="key atl" /> Fatigue (ATL) <span className="key tsb" /> Form (TSB)
        {firstProjected > 0 && ' · shaded: projected from your schedule'}
      </p>
    </>
  );
}
