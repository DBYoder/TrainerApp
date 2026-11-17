import { useEffect, useState } from 'react';
import { RideChart } from '../components/RideChart';
import { encodeFit } from '../core/fit';
import type { Ride } from '../core/ride';
import { useStore } from '../store';
import { downloadFile, safeName } from '../util/download';
import { RideStats } from './Ride';

const fmt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function History() {
  const { rides, activeId, fetchRide, deleteRide } = useStore();
  const list = rides[activeId] ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const [full, setFull] = useState<Ride | null>(null);
  const current = list.find((r) => r.id === selected) ?? list[0];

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
          <div className="row">
            <button disabled={!full} onClick={() => full && downloadFile(`${safeName(full.workoutName)}.fit`, encodeFit(full))}>Export .fit</button>
            <button className="danger" onClick={() => confirm('Delete this ride?') && deleteRide(current.id)}>Delete</button>
          </div>
        </div>
      )}
    </div>
  );
}
