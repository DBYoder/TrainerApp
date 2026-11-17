import { useState } from 'react';
import { PowerChart } from '../components/PowerChart';
import { computeMetrics, formatDuration } from '../core/workout';
import { toZwo } from '../core/zwo';
import { downloadFile, safeName } from '../util/download';
import type { Block, Workout } from '../core/workout';
import { newId, useActiveProfile, useStore } from '../store';

const blank = (): Workout => ({ id: `c-${newId()}`, name: 'New workout', description: '', tags: [], blocks: [] });

const pct = (v: number) => Math.round(v * 100);
const fromPct = (v: string) => (Number(v) || 0) / 100;
const mins = (s: number) => Math.round((s / 60) * 10) / 10;
const toSec = (v: string) => Math.round((Number(v) || 0) * 60);

export function Builder() {
  const { editing, saveWorkout, setView } = useStore();
  const profile = useActiveProfile();
  const [w, setW] = useState<Workout>(() => editing ?? blank());
  const [saved, setSaved] = useState(false);
  const m = computeMetrics(w.blocks);

  const setBlocks = (blocks: Block[]) => { setSaved(false); setW({ ...w, blocks }); };
  const patch = (i: number, p: Partial<Block>) =>
    setBlocks(w.blocks.map((b, j) => (j === i ? ({ ...b, ...p } as Block) : b)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= w.blocks.length) return;
    const next = [...w.blocks];
    [next[i], next[j]] = [next[j], next[i]];
    setBlocks(next);
  };

  return (
    <div className="page">
      <div className="row">
        <input className="title-input grow" value={w.name} aria-label="Workout name"
          onChange={(e) => { setSaved(false); setW({ ...w, name: e.target.value }); }} />
        <button className="primary" disabled={!w.name.trim() || w.blocks.length === 0}
          onClick={() => { saveWorkout(w); setSaved(true); }}>
          {saved ? 'Saved' : 'Save'}
        </button>
        <button disabled={w.blocks.length === 0} onClick={() => downloadFile(`${safeName(w.name)}.zwo`, toZwo(w), 'application/xml')}>Export .zwo</button>
        <button onClick={() => setView('library')}>Library</button>
      </div>
      <textarea className="desc" placeholder="Description" value={w.description}
        onChange={(e) => { setSaved(false); setW({ ...w, description: e.target.value }); }} />
      <PowerChart blocks={w.blocks} ftp={profile.ftp} height={180} />
      <p className="muted">
        {formatDuration(m.durationSec)} · TSS {Math.round(m.tss)} · IF {m.intensityFactor.toFixed(2)} at {profile.ftp} W FTP
      </p>

      <ol className="blocks">
        {w.blocks.map((b, i) => (
          <li key={i} className="card block">
            <div className="row">
              <strong className="grow">{{ steady: 'Steady', ramp: 'Ramp', intervals: 'Intervals' }[b.kind]}</strong>
              <button onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button className="danger" onClick={() => setBlocks(w.blocks.filter((_, j) => j !== i))} aria-label="Remove block">✕</button>
            </div>
            <div className="fields">
              {b.kind === 'steady' && (<>
                <label>Minutes<input type="number" min={0.5} step={0.5} value={mins(b.durationSec)} onChange={(e) => patch(i, { durationSec: toSec(e.target.value) })} /></label>
                <label>% FTP<input type="number" min={20} max={250} value={pct(b.power)} onChange={(e) => patch(i, { power: fromPct(e.target.value) })} /></label>
              </>)}
              {b.kind === 'ramp' && (<>
                <label>Minutes<input type="number" min={0.5} step={0.5} value={mins(b.durationSec)} onChange={(e) => patch(i, { durationSec: toSec(e.target.value) })} /></label>
                <label>From % FTP<input type="number" value={pct(b.from)} onChange={(e) => patch(i, { from: fromPct(e.target.value) })} /></label>
                <label>To % FTP<input type="number" value={pct(b.to)} onChange={(e) => patch(i, { to: fromPct(e.target.value) })} /></label>
              </>)}
              {b.kind === 'intervals' && (<>
                <label>Reps<input type="number" min={1} value={b.reps} onChange={(e) => patch(i, { reps: Math.max(1, Number(e.target.value) || 1) })} /></label>
                <label>On min<input type="number" min={0.5} step={0.5} value={mins(b.onSec)} onChange={(e) => patch(i, { onSec: toSec(e.target.value) })} /></label>
                <label>On % FTP<input type="number" value={pct(b.onPower)} onChange={(e) => patch(i, { onPower: fromPct(e.target.value) })} /></label>
                <label>Off min<input type="number" min={0} step={0.5} value={mins(b.offSec)} onChange={(e) => patch(i, { offSec: toSec(e.target.value) })} /></label>
                <label>Off % FTP<input type="number" value={pct(b.offPower)} onChange={(e) => patch(i, { offPower: fromPct(e.target.value) })} /></label>
              </>)}
            </div>
          </li>
        ))}
      </ol>
      <div className="row">
        <button onClick={() => setBlocks([...w.blocks, { kind: 'steady', durationSec: 600, power: 0.65 }])}>+ Steady</button>
        <button onClick={() => setBlocks([...w.blocks, { kind: 'ramp', durationSec: 600, from: 0.5, to: 0.75 }])}>+ Ramp</button>
        <button onClick={() => setBlocks([...w.blocks, { kind: 'intervals', reps: 4, onSec: 300, onPower: 1.0, offSec: 180, offPower: 0.5 }])}>+ Intervals</button>
      </div>
    </div>
  );
}
