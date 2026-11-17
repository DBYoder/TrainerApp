import { useCallback, useEffect, useRef, useState } from 'react';
import { PowerChart } from '../components/PowerChart';
import { RideChart } from '../components/RideChart';
import { encodeFit } from '../core/fit';
import { computeRideStats } from '../core/ride';
import type { Ride as RideRecord, RideData } from '../core/ride';
import { flatten, formatDuration, powerAt, segmentInfoAt, totalSeconds } from '../core/workout';
import { newId, useActiveProfile, useStore, useWorkouts } from '../store';
import { DevicePanel } from '../components/DevicePanel';
import { MockTrainer } from '../trainer/mock';
import type { ShiftDirection, TrainerClient, TrainerSample } from '../trainer/types';
import { DeviceClient } from '../trainer/ws';
import { downloadFile, safeName } from '../util/download';

/** Rides shorter than this are not worth keeping. */
const MIN_SAVE_SEC = 60;

type Phase = 'idle' | 'running' | 'paused' | 'summary';

export function Ride() {
  const { rideWorkoutId, rideScheduledItemId, setView, saveRide } = useStore();
  const profile = useActiveProfile();
  const workout = useWorkouts().find((w) => w.id === rideWorkoutId);
  const trainerRef = useRef<TrainerClient | null>(null);
  const [source, setSource] = useState<'sim' | 'device'>('sim');
  const [deviceClient, setDeviceClient] = useState<DeviceClient | null>(null);
  const [deviceError, setDeviceError] = useState('');
  const hasDeviceService = !!window.cadence?.device;
  /** Each shift click changes the ERG target by this fraction of FTP (per-rider setting). */
  const shiftStep = profile.shiftStep ?? 0.02;
  const shiftStepRef = useRef(shiftStep);
  shiftStepRef.current = shiftStep;
  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;
  const [notice, setNotice] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [offset, setOffset] = useState(0);
  const [sample, setSample] = useState<TrainerSample | null>(null);
  const [saved, setSaved] = useState(false);
  const [record, setRecord] = useState<RideRecord | null>(null);

  // Timing: wall clock, so throttled timers cannot make the ride run slow.
  const clock = useRef({ startedAtMs: 0, accumulatedMs: 0, resumedAt: 0 });
  const lastSample = useRef<TrainerSample | null>(null);
  const data = useRef<RideData>({ startedAt: '', power: [], cadence: [], speedKmh: [], target: [] });
  const offsetRef = useRef(0);
  offsetRef.current = offset;

  const segs = workout ? flatten(workout.blocks) : [];
  const total = workout ? totalSeconds(workout.blocks) : 0;
  const basePower = powerAt(segs, elapsed);
  const targetW = basePower === null ? 0 : Math.round(profile.ftp * Math.max(0.1, basePower + offset));
  const targetRef = useRef(0);
  targetRef.current = targetW;
  const info = segmentInfoAt(segs, elapsed);
  const idx = info?.index ?? -1;
  const done = total > 0 && elapsed >= total;

  /** Pause the clock (no-op unless running). Used by the button and by connection loss. */
  const pause = useCallback(() => {
    if (phaseRef.current !== 'running') return;
    phaseRef.current = 'paused';
    clock.current.accumulatedMs += performance.now() - clock.current.resumedAt;
    setPhase('paused');
  }, []);

  // Pick the trainer: a simulation, or the Python device service (real hardware).
  useEffect(() => {
    let cancelled = false;
    let t: TrainerClient | null = null;
    const offs: Array<() => void> = [];
    setSample(null);
    setDeviceClient(null);
    setDeviceError('');
    const attach = (c: TrainerClient) => {
      t = c;
      trainerRef.current = c;
      offs.push(c.onSample((x) => { lastSample.current = x; setSample(x); }));
      offs.push(c.onShift((d: ShiftDirection) => setOffset((o) => Math.round((o + d * shiftStepRef.current) * 1000) / 1000)));
    };
    if (source === 'sim') {
      const m = new MockTrainer();
      attach(m);
      void m.connect();
    } else {
      void (async () => {
        const ep = await window.cadence!.device!.endpoint();
        if (cancelled) return;
        if ('error' in ep) { setDeviceError(ep.error); return; }
        const c = new DeviceClient(ep.url);
        try {
          await c.connect();
        } catch (e) {
          if (!cancelled) setDeviceError(String(e));
          return;
        }
        if (cancelled) { c.disconnect(); return; }
        attach(c);
        // Losing the trainer mid-ride must not let the clock run on unnoticed.
        offs.push(c.onStatus((st) => {
          if (st.trainer.state !== 'connected' && phaseRef.current === 'running') {
            pause();
            setNotice('Trainer disconnected, so the ride is paused. Reconnect below, then press Resume.');
          }
        }));
        offs.push(c.onLink((up) => {
          if (!up && phaseRef.current === 'running') {
            pause();
            setNotice('Lost the link to the device service, so the ride is paused. It is reconnecting; press Resume once the trainer shows Connected.');
          }
        }));
        setDeviceClient(c);
      })();
    }
    return () => { cancelled = true; offs.forEach((off) => off()); t?.disconnect(); if (trainerRef.current === t) trainerRef.current = null; };
  }, [source, pause]);

  const finish = useCallback(() => {
    const d = data.current;
    setPhase('summary');
    if (d.power.length < MIN_SAVE_SEC || !workout) return;
    const stats = computeRideStats(d, profile.ftp);
    setRecord({
      ...stats,
      id: newId(),
      workoutId: workout.id,
      workoutName: workout.name,
      startedAt: d.startedAt,
      ftp: profile.ftp,
      scheduledItemId: rideScheduledItemId ?? undefined,
      data: { ...d },
    });
  }, [profile.ftp, rideScheduledItemId, workout]);

  // Clock + 1 Hz recorder
  useEffect(() => {
    if (phase !== 'running') return;
    const id = setInterval(() => {
      const c = clock.current;
      const ms = c.accumulatedMs + (performance.now() - c.resumedAt);
      const sec = Math.floor(ms / 1000);
      const d = data.current;
      // Record every second that has passed (several, if the timer was throttled).
      while (d.power.length < sec && d.power.length < total) {
        const s = lastSample.current;
        d.power.push(s?.powerW ?? 0);
        d.cadence.push(s?.cadenceRpm ?? 0);
        d.speedKmh.push(s?.speedKmh ?? 0);
        d.target.push(targetRef.current);
      }
      setElapsed(Math.min(sec, total));
      if (sec >= total) finish();
    }, 250);
    return () => clearInterval(id);
  }, [phase, total, finish]);

  useEffect(() => {
    trainerRef.current?.setTargetPower(phase === 'running' && !done ? targetW : 0);
  }, [targetW, phase, done]);

  const toggle = () => {
    setNotice('');
    const c = clock.current;
    if (phase === 'running') {
      pause();
    } else {
      if (phase === 'idle') data.current.startedAt = new Date().toISOString();
      c.resumedAt = performance.now();
      setPhase('running');
    }
  };

  const endRide = () => {
    if (phase === 'running') clock.current.accumulatedMs += performance.now() - clock.current.resumedAt;
    if (data.current.power.length >= MIN_SAVE_SEC) finish();
    else setView('calendar');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp') trainerRef.current?.simulateShift?.(1);
      if (e.key === 'ArrowDown') trainerRef.current?.simulateShift?.(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!workout) {
    return (
      <div className="page">
        <h1>Ride</h1>
        <p className="muted">Pick a workout from the calendar or library to ride it.</p>
        <button onClick={() => setView('library')}>Open library</button>
      </div>
    );
  }

  if (phase === 'summary') {
    return (
      <div className="page">
        <h1>{record ? 'Ride complete' : 'Ride too short to save'}</h1>
        {record ? (
          <>
            <p className="muted">{workout.name}</p>
            <RideStats r={record} />
            <RideChart data={record.data} />
            <div className="row">
              <button className="primary" disabled={saved} onClick={() => { saveRide(record); setSaved(true); }}>
                {saved ? 'Saved' : 'Save ride'}
              </button>
              <button onClick={() => downloadFile(`${safeName(record.workoutName)}.fit`, encodeFit(record))}>Export .fit</button>
              <button onClick={() => setView('history')}>History</button>
              <button className="danger" onClick={() => setView('calendar')}>{saved ? 'Close' : 'Discard'}</button>
            </div>
          </>
        ) : (
          <button onClick={() => setView('calendar')}>Back to calendar</button>
        )}
      </div>
    );
  }

  return (
    <div className="page">
      <div className="row">
        <h1 className="grow">{workout.name}</h1>
        {hasDeviceService && phase === 'idle' && elapsed === 0 && (
          <select value={source} onChange={(e) => setSource(e.target.value as 'sim' | 'device')} aria-label="Trainer source">
            <option value="sim">Simulated trainer</option>
            <option value="device">Trainer and controller</option>
          </select>
        )}
        <span className="badge">{source === 'sim' ? 'Simulated trainer' : (deviceClient ? deviceClient.name : 'No device link')}</span>
      </div>
      {source === 'device' && deviceClient && <DevicePanel client={deviceClient} />}
      {source === 'device' && deviceError && <p role="alert" className="banner">{deviceError}</p>}
      {notice && <p role="alert" className="banner">{notice}</p>}
      <div className="stats">
        <Stat label="Target" value={`${targetW}`} unit="W" big />
        <Stat label="Power" value={sample ? `${sample.powerW}` : '–'} unit="W" big />
        <Stat label="Cadence" value={sample ? `${sample.cadenceRpm}` : '–'} unit="rpm" />
        <Stat label="Elapsed" value={formatDuration(elapsed)} unit={`/ ${formatDuration(total)}`} />
        <Stat label="Interval" value={idx >= 0 ? (segs[idx].label ?? 'Block') : 'Done'} unit={info ? `${formatDuration(info.remainingSec)} left` : ''} />
        <Stat
          label="Next"
          value={info?.next ? `${Math.round(profile.ftp * Math.max(0.1, (info.next.from + info.next.to) / 2 + offset))} W` : '–'}
          unit={info?.next ? `${info.next.label ?? 'Block'} · ${formatDuration(info.next.durationSec)}` : ''}
        />
        <Stat label="Shift offset" value={`${offset >= 0 ? '+' : ''}${Math.round(offset * 1000) / 10}`} unit="% FTP" />
      </div>
      <PowerChart
        blocks={workout.blocks}
        ftp={profile.ftp}
        cursor={elapsed}
        trace={data.current.power.map((p, i) => [i, p / profile.ftp] as [number, number])}
        height={200}
      />
      <div className="row">
        <button className="primary" onClick={toggle}>
          {phase === 'running' ? 'Pause' : elapsed === 0 ? 'Start' : 'Resume'}
        </button>
        <button onClick={() => trainerRef.current?.simulateShift?.(-1)}>Shift − (↓)</button>
        <button onClick={() => trainerRef.current?.simulateShift?.(1)}>Shift + (↑)</button>
        <button onClick={() => setOffset(0)}>Reset offset</button>
        <button className="danger" onClick={endRide}>End ride</button>
      </div>
      <p className="muted">
        {source === 'sim' ? 'Simulated trainer. ' : ''}Each shift click changes the target by {Math.round(shiftStep * 1000) / 10}% FTP.
      </p>
    </div>
  );
}

export function RideStats({ r }: { r: Pick<RideRecord, 'durationSec' | 'avgPower' | 'normalizedPower' | 'maxPower' | 'intensityFactor' | 'tss' | 'avgCadence' | 'distanceKm'> }) {
  return (
    <div className="stats">
      <Stat label="Time" value={formatDuration(r.durationSec)} unit="" />
      <Stat label="Avg power" value={`${r.avgPower}`} unit="W" />
      <Stat label="Norm. power" value={`${r.normalizedPower}`} unit="W" />
      <Stat label="Max power" value={`${r.maxPower}`} unit="W" />
      <Stat label="IF" value={r.intensityFactor.toFixed(2)} unit="" />
      <Stat label="TSS" value={`${Math.round(r.tss)}`} unit="" />
      <Stat label="Avg cadence" value={`${r.avgCadence}`} unit="rpm" />
      <Stat label="Distance" value={r.distanceKm.toFixed(1)} unit="km" />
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
