import { useState } from 'react';
import { formatDuration, metricsOf } from '../core/workout';
import { useActiveProfile, useStore, useWorkouts } from '../store';
import { isoDate, monthGrid, todayIso } from '../util/dates';

export function Calendar() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selected, setSelected] = useState(todayIso());
  const { schedule, activeId, unscheduleWorkout, startRide, setView, rides, moveScheduled } = useStore();
  const doneItems = new Set((rides[activeId] ?? []).map((r) => r.scheduledItemId).filter(Boolean));
  const profile = useActiveProfile();
  const workouts = useWorkouts();
  const byId = new Map(workouts.map((w) => [w.id, w]));
  const mine = schedule[activeId] ?? {};
  const grid = monthGrid(year, month);

  const shift = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };
  const dayTss = (iso: string) =>
    (mine[iso] ?? []).reduce((sum, it) => {
      const w = byId.get(it.workoutId);
      return sum + (w ? metricsOf(w).tss : 0);
    }, 0);
  const selectedList = mine[selected] ?? [];

  return (
    <div className="page split">
      <div>
        <div className="row">
          <button onClick={() => shift(-1)} aria-label="Previous month">‹</button>
          <h1 className="grow">{new Date(year, month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h1>
          <button onClick={() => shift(1)} aria-label="Next month">›</button>
        </div>
        <div className="cal">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal-head">{d}</div>)}
          {grid.map((d) => {
            const iso = isoDate(d);
            const items = mine[iso] ?? [];
            return (
              <button
                key={iso}
                className={`cal-day ${d.getMonth() !== month ? 'other' : ''} ${iso === todayIso() ? 'today' : ''} ${iso === selected ? 'sel' : ''}`}
                onClick={() => setSelected(iso)}
              >
                <span className="num">{d.getDate()}</span>
                {items.slice(0, 2).map((it) => <span key={it.id} className="chip">{doneItems.has(it.id) && <span className="done-mark">✓ </span>}{byId.get(it.workoutId)?.name ?? '?'}</span>)}
                {items.length > 2 && <span className="chip more">+{items.length - 2}</span>}
                {items.length > 0 && <span className="tss">TSS {Math.round(dayTss(iso))}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="detail">
        <h2>{new Date(`${selected}T00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
        {selectedList.length === 0 && <p className="muted">Nothing scheduled for {profile.name}.</p>}
        <ul className="list">
          {selectedList.map((it) => {
            const id = it.workoutId;
            const w = byId.get(id);
            const m = w ? metricsOf(w) : null;
            return (
              <li key={it.id} className="card">
                <strong>{doneItems.has(it.id) && <span className="done-mark">✓ </span>}{w?.name ?? 'Missing workout'}</strong>
                {m && <span className="muted">{formatDuration(m.durationSec)} · TSS {Math.round(m.tss)}</span>}
                <div className="row">
                  {w && <button className="primary" onClick={() => startRide(id, it.id)}>{doneItems.has(it.id) ? 'Ride again' : 'Ride'}</button>}
                  <span className="muted">Move to</span><input type="date" aria-label="Move to date" value="" onChange={(e) => { if (e.target.value) { moveScheduled(it.id, e.target.value); setSelected(e.target.value); } }} title="Move to another day" />
                  <button className="danger" onClick={() => unscheduleWorkout(selected, it.id)}>Remove</button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="row">
          <button onClick={() => setView('library')}>Browse library to add…</button>
        </div>
      </div>
    </div>
  );
}
