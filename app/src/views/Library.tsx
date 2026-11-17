import { useMemo, useState } from 'react';
import { PowerChart } from '../components/PowerChart';
import { computeMetrics, formatDuration } from '../core/workout';
import { useActiveProfile, useStore, useWorkouts } from '../store';
import { todayIso } from '../util/dates';

export function Library() {
  const workouts = useWorkouts();
  const profile = useActiveProfile();
  const { scheduleWorkout, editWorkout, startRide, custom, activeId, deleteWorkout } = useStore();
  const [query, setQuery] = useState('');
  const [date, setDate] = useState(todayIso());
  const [selected, setSelected] = useState<string | null>(null);
  const mine = new Set((custom[activeId] ?? []).map((w) => w.id));

  const rows = useMemo(
    () =>
      workouts
        .filter((w) => `${w.name} ${w.tags.join(' ')}`.toLowerCase().includes(query.toLowerCase()))
        .map((w) => ({ w, m: computeMetrics(w.blocks) })),
    [workouts, query],
  );
  const current = rows.find((r) => r.w.id === selected) ?? rows[0];

  return (
    <div className="page split">
      <div>
        <h1>Workout library</h1>
        <input className="search" placeholder="Search name or tag" value={query} onChange={(e) => setQuery(e.target.value)} />
        <ul className="list">
          {rows.map(({ w, m }) => (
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
      </div>
      {current && (
        <div className="detail">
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
            <button onClick={() => editWorkout({ ...current.w, id: mine.has(current.w.id) ? current.w.id : `c-${Math.random().toString(36).slice(2, 8)}`, name: mine.has(current.w.id) ? current.w.name : `${current.w.name} (copy)` })}>
              {mine.has(current.w.id) ? 'Edit' : 'Duplicate & edit'}
            </button>
            {mine.has(current.w.id) && (
              <button className="danger" onClick={() => deleteWorkout(current.w.id)}>Delete</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
