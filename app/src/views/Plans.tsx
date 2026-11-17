import { useMemo, useState } from 'react';
import plansData from '../data/plans.json';
import { dowOf, expandPlan, nextMonday, planEnd, startForFinish } from '../core/plan';
import type { Plan } from '../core/plan';
import { formatDuration } from '../core/workout';
import { useActiveProfile, useStore, useWorkouts } from '../store';
import { todayIso } from '../util/dates';

export const PLANS = plansData as unknown as Plan[];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function Plans() {
  const profile = useActiveProfile();
  const workouts = useWorkouts();
  const { plans, activeId, schedule, applyPlan, removePlanInstance, setView } = useStore();
  const byId = useMemo(() => new Map(workouts.map((w) => [w.id, w])), [workouts]);
  const [selectedId, setSelectedId] = useState(PLANS[0].id);
  const [mode, setMode] = useState<'start' | 'finish'>('start');
  const [startInput, setStartInput] = useState(nextMonday(todayIso()));
  const [eventDate, setEventDate] = useState('');
  const plan = PLANS.find((p) => p.id === selectedId) ?? PLANS[0];
  const instances = plans[activeId] ?? [];
  const mine = schedule[activeId] ?? {};

  const start = mode === 'finish' ? (eventDate ? startForFinish(plan, eventDate) : '') : startInput;
  const setStart = setStartInput;
  const monday = !!start && dowOf(start) === 0;
  const clashes = monday
    ? expandPlan(plan, start).filter((e) => (mine[e.date] ?? []).length > 0).length
    : 0;
  const peakTss = Math.max(...plan.weeks.map((w) => w.tss));

  return (
    <div className="page split">
      <div>
        <h1>Training plans</h1>
        <p className="muted">Fixed plans. They never change based on how you ride.</p>
        <ul className="list">
          {PLANS.map((p) => (
            <li key={p.id}>
              <button className={`list-item ${p.id === plan.id ? 'active' : ''}`} onClick={() => setSelectedId(p.id)}>
                <strong>{p.name}</strong>
                <span className="muted">
                  {p.weeks.length} weeks · {p.daysPerWeek} rides/week · {p.level} · {p.focus}
                </span>
              </button>
            </li>
          ))}
        </ul>

        <h2 className="spaced">Your active plans ({profile.name})</h2>
        {instances.length === 0 && <p className="muted">None yet.</p>}
        <ul className="list">
          {instances.map((inst) => {
            const p = PLANS.find((x) => x.id === inst.planId);
            return (
              <li key={inst.id} className="card">
                <strong>{p?.name ?? inst.planId}</strong>
                <span className="muted">
                  {fmtDate(inst.startDate)} to {p ? fmtDate(planEnd(p, inst.startDate)) : '?'}
                </span>
                <div className="row">
                  <button onClick={() => setView('calendar')}>View calendar</button>
                  <button className="danger"
                    onClick={() => confirm('Remove this plan and all its scheduled workouts?') && removePlanInstance(inst.id)}>
                    Remove plan
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="detail">
        <h2>{plan.name}</h2>
        <p>{plan.description}</p>
        <div className="weekbars" role="img" aria-label="Weekly training stress">
          {plan.weeks.map((w, i) => (
            <div key={i} className="weekbar" title={`Week ${i + 1}: TSS ${w.tss}, ${formatDuration(w.seconds)}`}>
              <div className="bar" style={{ height: `${(w.tss / peakTss) * 100}%` }} />
              <span className="muted">W{i + 1}</span>
              <span className="muted">{w.tss}</span>
            </div>
          ))}
        </div>
        <p className="muted">Weekly TSS (training stress score), at any FTP.</p>

        <div className="row">
          <select value={mode} onChange={(e) => setMode(e.target.value as 'start' | 'finish')} aria-label="Scheduling mode">
            <option value="start">Start on a Monday</option>
            <option value="finish">Finish by an event date</option>
          </select>
          {mode === 'start' ? (
            <>
              <input type="date" value={startInput} onChange={(e) => setStart(e.target.value)} aria-label="Start date" />
              {!monday && startInput && <button onClick={() => setStart(nextMonday(startInput))}>Use {fmtDate(nextMonday(startInput))}</button>}
            </>
          ) : (
            <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} aria-label="Event date" />
          )}
        </div>
        {mode === 'finish' && start && start < todayIso() && (
          <p className="muted err">That date is too soon for a {plan.weeks.length}-week plan: it would have started {fmtDate(start)}.</p>
        )}
        {monday && (
          <p className="muted">
            Runs {fmtDate(start)} to {fmtDate(planEnd(plan, start))}.
            {clashes > 0 && ` ${clashes} day${clashes > 1 ? 's' : ''} already have workouts; plan rides will be added alongside.`}
          </p>
        )}
        <button className="primary" disabled={!monday || start < todayIso()}
          onClick={() => { applyPlan(plan, start); setView('calendar'); }}>
          Add to {profile.name}'s calendar
        </button>

        <h3>Week by week</h3>
        <div className="table-wrap">
          <table className="plan-table">
            <thead>
              <tr><th>Week</th>{DAYS.map((d) => <th key={d}>{d}</th>)}<th>TSS</th></tr>
            </thead>
            <tbody>
              {plan.weeks.map((w, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  {DAYS.map((_, dow) => {
                    const day = w.days.find((d) => d.dow === dow);
                    const wo = day && byId.get(day.workoutId);
                    return <td key={dow}>{day ? (wo ? wo.name.replace(/\s*\(\d+min\)/, '') : '…') : ''}</td>;
                  })}
                  <td>{w.tss}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
