import { useState } from 'react';
import { downloadFile } from '../util/download';
import { ZONES, zoneWatts } from '../core/zones';
import { useStore } from '../store';

export function Profiles() {
  const { profiles, activeId, setActive, addProfile, updateProfile, removeProfile, exportBackup, restoreFromBackup } = useStore();
  const [backupMsg, setBackupMsg] = useState('');
  const [name, setName] = useState('');
  const [ftp, setFtp] = useState(200);
  const [weight, setWeight] = useState(75);

  return (
    <div className="page">
      <h1>Riders</h1>
      <p className="muted">Each rider has their own FTP, schedule and custom workouts.</p>
      <div className="cards">
        {profiles.map((p) => (
          <div key={p.id} className={`card ${p.id === activeId ? 'active' : ''}`}>
            <div className="row">
              <input
                className="title-input"
                value={p.name}
                aria-label="Rider name"
                onChange={(e) => updateProfile(p.id, { name: e.target.value })}
              />
              {p.id === activeId ? <span className="badge">Active</span> : (
                <button onClick={() => setActive(p.id)}>Switch</button>
              )}
            </div>
            <label>
              FTP (W)
              <input type="number" min={50} max={600} value={p.ftp}
                onChange={(e) => updateProfile(p.id, { ftp: Number(e.target.value) || 0 })} />
            </label>
            <label>
              Weight (kg)
              <input type="number" min={30} max={200} value={p.weightKg}
                onChange={(e) => updateProfile(p.id, { weightKg: Number(e.target.value) || 0 })} />
            </label>
            <label>
              Shift step (% FTP per click)
              <input type="number" min={0.5} max={10} step={0.5} value={Math.round((p.shiftStep ?? 0.02) * 1000) / 10}
                onChange={(e) => { const v = Number(e.target.value); if (v >= 0.5 && v <= 10) updateProfile(p.id, { shiftStep: v / 100 }); }} />
            </label>
            <p className="muted">{p.weightKg > 0 ? (p.ftp / p.weightKg).toFixed(2) : '–'} W/kg</p>
            <details>
              <summary>Power zones</summary>
              <table className="plan-table">
                <tbody>
                  {ZONES.map((z) => {
                    const w = zoneWatts(z, p.ftp);
                    return (
                      <tr key={z.n}>
                        <td>Z{z.n}</td><td>{z.name}</td>
                        <td>{w.high === null ? `${w.low}+ W` : `${w.low}–${w.high} W`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </details>
            {profiles.length > 1 && (
              <button className="danger" onClick={() => confirm(`Delete ${p.name} and their schedule?`) && removeProfile(p.id)}>
                Delete rider
              </button>
            )}
          </div>
        ))}
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            addProfile(name.trim(), ftp, weight);
            setName('');
          }}
        >
          <h2>Add rider</h2>
          <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" /></label>
          <label>FTP (W)<input type="number" value={ftp} onChange={(e) => setFtp(Number(e.target.value))} /></label>
          <label>Weight (kg)<input type="number" value={weight} onChange={(e) => setWeight(Number(e.target.value))} /></label>
          <button type="submit" className="primary">Add</button>
        </form>
      </div>
      <h2 className="spaced">Backup</h2>
      <p className="muted">Everything: riders, schedules, plans, custom workouts and rides. Restoring replaces all current data.</p>
      <div className="row">
        <button onClick={async () => {
          const b = await exportBackup();
          downloadFile(`cadence-backup-${b.exportedAt.slice(0, 10)}.json`, JSON.stringify(b), 'application/json');
          setBackupMsg('Backup saved to your downloads.');
        }}>Export backup</button>
        <label className="file-btn">
          Restore from backup…
          <input type="file" accept=".json,application/json" hidden onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (!confirm('Replace ALL current data with this backup?')) return;
            try {
              await restoreFromBackup(await file.text());
              setBackupMsg('Backup restored.');
            } catch (err) {
              setBackupMsg(err instanceof Error ? err.message : String(err));
            }
          }} />
        </label>
        {backupMsg && <span className="muted" role="status">{backupMsg}</span>}
      </div>
    </div>
  );
}
