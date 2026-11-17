import { useState } from 'react';
import { useStore } from '../store';

export function Profiles() {
  const { profiles, activeId, setActive, addProfile, updateProfile, removeProfile } = useStore();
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
            <p className="muted">{p.weightKg > 0 ? (p.ftp / p.weightKg).toFixed(2) : '–'} W/kg</p>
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
    </div>
  );
}
