import { flatten, totalSeconds, zoneOf } from '../core/workout';
import type { Block } from '../core/workout';

interface Props {
  blocks: Block[];
  ftp?: number;
  /** Elapsed seconds; draws a progress marker and dims the finished part. */
  cursor?: number;
  height?: number;
  /** Extra power trace, as [elapsedSec, fractionOfFtp] points. */
  trace?: Array<[number, number]>;
}

const W = 1000;

export function PowerChart({ blocks, ftp, cursor, height = 140, trace }: Props) {
  const segs = flatten(blocks);
  const total = totalSeconds(blocks);
  if (total === 0) return <div className="chart-empty">Add a block to see the power profile</div>;
  const peak = Math.max(1.3, ...segs.map((s) => Math.max(s.from, s.to)), ...(trace ?? []).map((p) => p[1])) + 0.05;
  const y = (p: number) => height - (p / peak) * height;
  let x0 = 0;
  const shapes = segs.map((s, i) => {
    const x1 = x0 + (s.durationSec / total) * W;
    const pts = `${x0},${height} ${x0},${y(s.from)} ${x1},${y(s.to)} ${x1},${height}`;
    const shape = (
      <polygon key={i} points={pts} className={`z${zoneOf((s.from + s.to) / 2)}`}>
        <title>
          {s.label ?? 'Block'}: {Math.round(s.from * (ftp ?? 1) * (ftp ? 1 : 100))}
          {s.from !== s.to ? `–${Math.round(s.to * (ftp ?? 1) * (ftp ? 1 : 100))}` : ''} {ftp ? 'W' : '% FTP'}
        </title>
      </polygon>
    );
    x0 = x1;
    return shape;
  });
  const cx = cursor !== undefined ? (cursor / total) * W : null;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" style={{ height }} role="img" aria-label="Workout power profile">
      <line x1="0" x2={W} y1={y(1)} y2={y(1)} className="ftp-line" />
      {shapes}
      {trace && trace.length > 1 && (
        <polyline
          className="trace"
          fill="none"
          points={trace.map(([t, p]) => `${(t / total) * W},${y(p)}`).join(' ')}
        />
      )}
      {cx !== null && <line x1={cx} x2={cx} y1="0" y2={height} className="cursor" />}
    </svg>
  );
}
