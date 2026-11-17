import { useEffect, useMemo, useState } from 'react';
import { FitnessChart } from '../components/FitnessChart';
import { RideChart } from '../components/RideChart';
import { encodeFit } from '../core/fit';
import { loadSeries } from '../core/load';
import { addDays } from '../core/plan';
import type { Ride } from '../core/ride';
import { metricsOf } from '../core/workout';
import { estimateFtp } from '../core/zones';
import { useActiveProfile, useStore, useWorkouts } from '../store';
import { isoDate, todayIso } from '../util/dates';
import { downloadFile, safeName } from '../util/download';
import { RideStats } from './Ride';

const fmt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function History() {
  const { rides, activeId, fetchRide, deleteRide, schedule, updateProfile } = useStore();
  const profile = useActiveProfile();
  const workouts = useWorkouts();
  const list = rides[activeId] ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const [full, setFull] = useState<Ride | null>(null);
  const current = list.find((r) => r.id === selected) ?? list[0];

  const load = useMemo(() => {
    const today = todayIso();
    const actual: Record<string, number> = {};
    for (const r of list) {
      const day = isoDate(new Date(r.startedAt));
      actual[day] = (actual[day] ?? 0) + r.tss;
    }
    const byId = new Map(workouts.map((w) => [w.id, w]));
    const planned: Record<string, number> = {};
    for (const [date, items] of Object.entries(schedule[activeId] ?? {})) {
      if (date <= today) continue;
      for (const it of items) {
        const w = byId.get(it.workoutId);
        if (w) planned[date] = (planned[date] ?? 0) + metricsOf(w).tss;
      }
    }
    const first = Object.keys(actual).sort()[0];
    if (!first) return [];
    const futureDates = Object.keys(planned).sort();
    const end = futureDates.length ? (futureDates.at(-1)! < addDays(today, 42) ? futureDates.at(-1)! : addDays(today, 42)) : today;
    const from = first < addDays(today, -180) ? addDays(today, -180) : first;
    // Start the walk at the first ride so early history is not truncated mid-build.
    const all = loadSeries(actual, planned, first, end, today);
    return all.filter((p) => p.date >= from);
  }, [list, schedule, activeId, workouts]);
  const now = load.find((p) => !p.projected && p.date === todayIso()) ?? load.filter((p) => !p.projected).at(-1);
  const ftpEstimates = useMemo(() => (full ? estimateFtp(full.data.power) : []), [full]);

  useEffect(() => {
    let live = true;
    setFull(null);
    if (current) void fetchRide(current.id).then((r) => live && setFull(r));
    return () => { live = false; };
  }, [current?.id, fetchRide]);

  return (
    <div className="page split">
      <div>
        <h1>Ride history</h1>
        {list.length > 0 && (
          <>
            <FitnessChart points={load} />
            {now && (
              <p className="muted">
                Today: fitness {now.ctl.toFixed(0)}, fatigue {now.atl.toFixed(0)}, form {now.tsb >= 0 ? '+' : ''}{now.tsb.toFixed(0)}
              </p>
            )}
          </>
        )}
        {list.length === 0 && <p className="muted">No rides yet. Finish a ride and save it to see it here.</p>}
        <ul className="list">
          {list.map((r) => (
            <li key={r.id}>
              <button className={`list-item ${current?.id === r.id ? 'active' : ''}`} onClick={() => setSelected(r.id)}>
                <strong>{r.workoutName}</strong>
                <span className="muted">{fmt(r.startedAt)} · TSS {Math.round(r.tss)} · {r.avgPower} W avg</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {current && (
        <div className="detail sticky">
          <h2>{current.workoutName}</h2>
          <p className="muted">{fmt(current.startedAt)} · FTP {current.ftp} W</p>
          <RideStats r={current} />
          {full ? <RideChart data={full.data} /> : <p className="muted">Loading…</p>}
          {ftpEstimates.length > 0 && (
            <div className="card">
              <strong>FTP estimate</strong>
              <span className="muted">Only meaningful if this was an all-out test. Current FTP: {profile.ftp} W.</span>
              {ftpEstimates.map((e) => (
                <div className="row" key={e.method}>
                  <span className="grow">{e.method}: <strong>{e.watts} W</strong> <span className="muted">({e.basis})</span></span>
                  <button onClick={() => confirm(`Set ${profile.name}'s FTP to ${e.watts} W?`) && updateProfile(profile.id, { ftp: e.watts })}>Set FTP</button>
                </div>
              ))}
            </div>
          )}
          <div className="row">
            <button disabled={!full} onClick={() => full && downloadFile(`${safeName(full.workoutName)}.fit`, encodeFit(full))}>Export .fit</button>
            <button className="danger" onClick={() => confirm('Delete this ride?') && deleteRide(current.id)}>Delete</button>
          </div>
        </div>
      )}
    </div>
  );
}
