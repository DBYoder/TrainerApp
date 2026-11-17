import { Builder } from './views/Builder';
import { Calendar } from './views/Calendar';
import { History } from './views/History';
import { Library } from './views/Library';
import { Plans } from './views/Plans';
import { Profiles } from './views/Profiles';
import { Ride } from './views/Ride';
import { useEffect } from 'react';
import { useActiveProfile, useStore } from './store';
import type { View } from './store';

const NAV: Array<[View, string]> = [
  ['calendar', 'Calendar'],
  ['plans', 'Plans'],
  ['library', 'Library'],
  ['builder', 'Builder'],
  ['ride', 'Ride'],
  ['history', 'History'],
  ['profiles', 'Riders'],
];

export function App() {
  const { ready, error, hydrate, dismissError } = useStore();
  useEffect(() => { void hydrate(); }, [hydrate]);
  if (!ready) {
    return <div className="page">{error ? <p className="banner" role="alert">{error}</p> : <p className="muted">Loading…</p>}</div>;
  }
  return (
    <>
      {error && (
        <p className="banner" role="alert">
          {error} <button onClick={dismissError}>Dismiss</button>
        </p>
      )}
      <Shell />
    </>
  );
}

function Shell() {
  const { view, setView, profiles, activeId, setActive, editing } = useStore();
  const profile = useActiveProfile();
  return (
    <div className="app">
      <header className="top">
        <span className="brand">Cadence</span>
        <nav>
          {NAV.map(([v, label]) => (
            <button key={v} className={view === v ? 'tab active' : 'tab'} onClick={() => setView(v)}>{label}</button>
          ))}
        </nav>
        <div className="who">
          <select value={activeId} onChange={(e) => setActive(e.target.value)} aria-label="Active rider">
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <span className="muted">{profile.ftp} W</span>
        </div>
      </header>
      <main>
        {view === 'calendar' && <Calendar />}
        {view === 'plans' && <Plans />}
        {view === 'library' && <Library />}
        {/* key resets the builder when switching workouts or riders */}
        {view === 'builder' && <Builder key={`${activeId}-${editing?.id ?? 'new'}`} />}
        {view === 'ride' && <Ride key={activeId} />}
        {view === 'history' && <History />}
        {view === 'profiles' && <Profiles />}
      </main>
    </div>
  );
}
