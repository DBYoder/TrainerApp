import { useCallback, useEffect, useRef, useState } from 'react';
import { PowerChart } from '../components/PowerChart';
import { flatten, formatDuration, powerAt, segmentIndexAt, totalSeconds } from '../core/workout';
import { useActiveProfile, useStore, useWorkouts } from '../store';
import { MockTrainer } from '../trainer/mock';
import type { TrainerSample } from '../trainer/types';

/** Each shift click changes the target by this fraction (ERG intensity offset). */
const SHIFT_STEP = 0.02;

export function Ride() {
  const { rideWorkoutId, setView } = useStore();
  const profile = useActiveProfile();
  const workout = useWorkouts().find((w) => w.id === rideWorkoutId);
  const trainerRef = useRef<MockTrainer | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [offset, setOffset] = useState(0);
  const [sample, setSample] = useState<TrainerSample | null>(null);
  const [trace, setTrace] = useState<Array<[number, number]>>([]);
  const elapsedRef = useRef(0);

  const segs = workout ? flatten(workout.blocks) : [];
  const total = workout ? totalSeconds(workout.blocks) : 0;
  const basePower = powerAt(segs, elapsed);
  const targetW = basePower === null ? 0 : Math.round(profile.ftp * Math.max(0.1, basePower + offset));
  const idx = segmentIndexAt(segs, elapsed);
  const done = total > 0 && elapsed >= total;

  // Trainer connection
  useEffect(() => {
    const t = new MockTrainer();
    trainerRef.current = t;
    void t.connect();
    const offSample = t.onSample((s) => {
      setSample(s);
      setTrace((tr) => [...tr, [elapsedRef.current, s.powerW / profile.ftp] as [number, number]].slice(-3600));
    });
    const offShift = t.onShift((d) => setOffset((o) => Math.round((o + d * SHIFT_STEP) * 100) / 100));
    return () => { offSample(); offShift(); t.disconnect(); };
  }, [profile.ftp]);

  // Clock
  useEffect(() => {
    if (!running || done) return;
    const id = setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
    }, 1000);
    return () => clearInterval(id);
  }, [running, done]);

  // Send target to the trainer whenever it changes
  useEffect(() => {
    trainerRef.current?.setTargetPower(running && !done ? targetW : 0);
  }, [targetW, running, done]);

  const shiftKey = useCallback((e: KeyboardEvent) => {
    if (e.key === 'ArrowUp') trainerRef.current?.simulateShift?.(1);
    if (e.key === 'ArrowDown') trainerRef.current?.simulateShift?.(-1);
  }, []);
  useEffect(() => {
    window.addEventListener('keydown', shiftKey);
    return () => window.removeEventListener('keydown', shiftKey);
  }, [shiftKey]);

  if (!workout) {
    return (
      <div className="page">
        <h1>Ride</h1>
        <p className="muted">Pick a workout from the calendar or library to ride it.</p>
        <button onClick={() => setView('library')}>Open library</button>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">{workout.name}</h1>
        <span className="badge">{trainerRef.current?.name ?? 'No trainer'}</span>
      </div>
      <div className="stats">
        <Stat label="Target" value={`${targetW}`} unit="W" big />
        <Stat label="Power" value={sample ? `${sample.powerW}` : '–'} unit="W" big />
        <Stat label="Cadence" value={sample ? `${sample.cadenceRpm}` : '–'} unit="rpm" />
        <Stat label="Elapsed" value={formatDuration(elapsed)} unit={`/ ${formatDuration(total)}`} />
        <Stat label="Interval" value={idx >= 0 ? (segs[idx].label ?? 'Block') : 'Done'} unit="" />
        <Stat label="Shift offset" value={`${offset >= 0 ? '+' : ''}${Math.round(offset * 100)}`} unit="% FTP" />
      </div>
      <PowerChart blocks={workout.blocks} ftp={profile.ftp} cursor={elapsed} trace={trace} height={200} />
      <div className="row">
        <button className="primary" disabled={done} onClick={() => setRunning((r) => !r)}>
          {done ? 'Finished' : running ? 'Pause' : elapsed === 0 ? 'Start' : 'Resume'}
        </button>
        <button onClick={() => trainerRef.current?.simulateShift?.(-1)}>Shift − (↓)</button>
        <button onClick={() => trainerRef.current?.simulateShift?.(1)}>Shift + (↑)</button>
        <button onClick={() => setOffset(0)}>Reset offset</button>
        <button className="danger" onClick={() => setView('calendar')}>End ride</button>
      </div>
      <p className="muted">
        Simulated trainer. With hardware connected, the Zwift Ride shift buttons adjust the target by {SHIFT_STEP * 100}% FTP per click.
      </p>
    </div>
  );
}

function Stat({ label, value, unit, big }: { label: string; value: string; unit: string; big?: boolean }) {
  return (
    <div className={`stat ${big ? 'big' : ''}`}>
      <span className="muted">{label}</span>
      <span className="value">{value}</span>
      <span className="muted">{unit}</span>
    </div>
  );
}
