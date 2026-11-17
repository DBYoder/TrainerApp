import { useMemo, useState } from 'react';
import { PowerChart } from '../components/PowerChart';
import { formatDuration, metricsOf } from '../core/workout';
import { parseZwo, toZwo } from '../core/zwo';
import { downloadFile, safeName } from '../util/download';
import type { Workout } from '../core/workout';
import { useActiveProfile, useStore, useWorkouts } from '../store';
import { todayIso } from '../util/dates';

const PAGE = 60;
const DURATIONS: Array<[string, number, number]> = [
  ['Any length', 0, Infinity],
  ['Under 45 min', 0, 45],
  ['45–75 min', 45, 75],
  ['75–120 min', 75, 120],
  ['Over 2 h', 120, Infinity],
];
const SORTS = ['Name', 'Shortest', 'Longest', 'Lowest TSS', 'Highest TSS'] as const;

export function Library() {
  const workouts = useWorkouts();
  const profile = useActiveProfile();
  const { scheduleWorkout, editWorkout, startRide, custom, activeId, deleteWorkout } = useStore();
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('');
  const [dur, setDur] = useState(0);
  const [sort, setSort] = useState<(typeof SORTS)[number]>('Name');
  const [limit, setLimit] = useState(PAGE);
  const [date, setDate] = useState(todayIso());
  const [selected, setSelected] = useState<string | null>(null);
  const { saveWorkout } = useStore();
  const [importMsg, setImportMsg] = useState('');
  const mine = new Set((custom[activeId] ?? []).map((w) => w.id));

  const importFiles = async (files: FileList | null) => {
    if (!files) return;
    let ok = 0;
    for (const file of Array.from(files)) {
      const parsed = parseZwo(await file.text());
      if (!parsed) continue;
      saveWorkout({
        id: `c-${Math.random().toString(36).slice(2, 8)}`,
        name: parsed.name || file.name.replace(/\.zwo$/i, ''),
        description: parsed.description,
        tags: [],
        blocks: parsed.blocks,
      });
      ok++;
    }
    setImportMsg(`Imported ${ok} of ${files.length} file${files.length === 1 ? '' : 's'}${ok ? ' into My workouts' : ' (not valid .zwo workouts)'}.`);
    if (ok) setCat('__mine');
  };

  const categories = useMemo(() => [...new Set(workouts.flatMap((w) => w.tags))].sort(), [workouts]);
  const rows = useMemo(() => {
    const q = query.toLowerCase();
    const [, lo, hi] = DURATIONS[dur];
    const list = workouts
      .map((w) => ({ w, m: metricsOf(w) }))
      .filter(({ w, m }) => {
        const min = m.durationSec / 60;
        return (
          (!cat || (cat === '__mine' ? mine.has(w.id) : w.tags.includes(cat))) &&
          min >= lo && min < hi &&
          (!q || `${w.name} ${w.tags.join(' ')}`.toLowerCase().includes(q))
        );
      });
    const by: Record<(typeof SORTS)[number], (a: (typeof list)[0], b: (typeof list)[0]) => number> = {
      Name: (a, b) => a.w.name.localeCompare(b.w.name, undefined, { numeric: true }),
      Shortest: (a, b) => a.m.durationSec - b.m.durationSec,
      Longest: (a, b) => b.m.durationSec - a.m.durationSec,
      'Lowest TSS': (a, b) => a.m.tss - b.m.tss,
      'Highest TSS': (a, b) => b.m.tss - a.m.tss,
    };
    return list.sort(by[sort]);
  }, [workouts, query, cat, dur, sort]);
  const current = rows.find((r) => r.w.id === selected) ?? rows[0];
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setLimit(PAGE); };

  const copyOf = (w: Workout): Workout =>
    mine.has(w.id) ? w : { ...w, id: `c-${Math.random().toString(36).slice(2, 8)}`, name: `${w.name} (copy)`, metrics: undefined, source: undefined };

  return (
    <div className="page split">
      <div>
        <h1>Workout library</h1>
        <input className="search" placeholder="Search name or tag" value={query} onChange={(e) => reset(setQuery)(e.target.value)} />
        <div className="row">
          <select value={cat} onChange={(e) => reset(setCat)(e.target.value)} aria-label="Category">
            <option value="">All types</option>
            <option value="__mine">My workouts</option>
            {categories.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select value={dur} onChange={(e) => reset(setDur)(Number(e.target.value))} aria-label="Duration">
            {DURATIONS.map(([label], i) => <option key={label} value={i}>{label}</option>)}
          </select>
          <select value={sort} onChange={(e) => reset(setSort)(e.target.value as (typeof SORTS)[number])} aria-label="Sort">
            {SORTS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div className="row">
          <label className="file-btn">
            Import .zwo…
            <input type="file" accept=".zwo,.xml" multiple hidden onChange={(e) => { void importFiles(e.target.files); e.target.value = ''; }} />
          </label>
          {importMsg && <span className="muted">{importMsg}</span>}
        </div>
        <p className="muted">{rows.length.toLocaleString()} workouts{workouts.length < 100 ? ' (loading library…)' : ''}</p>
        <ul className="list">
          {rows.slice(0, limit).map(({ w, m }) => (
            <li key={w.id}>
              <button className={`list-item ${current?.w.id === w.id ? 'active' : ''}`} onClick={() => setSelected(w.id)}>
                <strong>{w.name}</strong>
                <span className="muted">
                  {formatDuration(m.durationSec)} · TSS {Math.round(m.tss)} · IF {m.intensityFactor.toFixed(2)}
                </span>
              </button>
            </li>
          ))}
          {rows.length === 0 && <li className="muted">No workouts match.</li>}
        </ul>
        {rows.length > limit && <button onClick={() => setLimit(limit + PAGE)}>Show more</button>}
      </div>
      {current && (
        <div className="detail sticky">
          <h2>{current.w.name}</h2>
          <p>{current.w.description}</p>
          <p className="muted">{current.w.tags.join(' · ')}</p>
          <PowerChart blocks={current.w.blocks} ftp={profile.ftp} height={180} />
          <p className="muted">
            {formatDuration(current.m.durationSec)} · TSS {Math.round(current.m.tss)} · IF {current.m.intensityFactor.toFixed(2)} at {profile.ftp} W FTP
          </p>
          <div className="row">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Schedule date" />
            <button className="primary" onClick={() => date && scheduleWorkout(date, current.w.id)}>Schedule</button>
            <button onClick={() => startRide(current.w.id)}>Ride now</button>
            <button onClick={() => downloadFile(`${safeName(current.w.name)}.zwo`, toZwo(current.w), 'application/xml')}>Export .zwo</button>
            <button onClick={() => editWorkout(copyOf(current.w))}>{mine.has(current.w.id) ? 'Edit' : 'Duplicate & edit'}</button>
            {mine.has(current.w.id) && <button className="danger" onClick={() => deleteWorkout(current.w.id)}>Delete</button>}
          </div>
          {current.w.source && <p className="muted">Source: {current.w.source}</p>}
        </div>
      )}
    </div>
  );
}
