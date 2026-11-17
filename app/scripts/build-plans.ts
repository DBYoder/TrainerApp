/**
 * Build src/data/plans.json: fixed training plans made from library workouts.
 *
 *   npx tsx scripts/build-plans.ts
 *
 * Plans are written as slot specs (day, workout type, target minutes, target
 * intensity) and each slot is resolved to the closest library workout. The
 * result is deterministic and committed, so plans never change under a rider.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Dow, Plan } from '../src/core/plan';
import type { Workout } from '../src/core/workout';

const root = resolve(import.meta.dirname, '..');
const library = JSON.parse(readFileSync(resolve(root, 'src/data/library.json'), 'utf8')) as Workout[];

interface Slot { dow: Dow; cat: string; min: number; ifTarget?: number }
const MON = 0, TUE = 1, WED = 2, THU = 3, FRI = 4, SAT = 5, SUN = 6;

/** Linear progression from a to b across the n build weeks. */
const lerp = (a: number, b: number, i: number, n: number) => a + ((b - a) * i) / Math.max(1, n - 1);
const round5 = (n: number) => Math.round(n / 5) * 5;

/**
 * Every 4th week is a recovery week: ~70% of the volume, a bit easier.
 * `build(i, n)` returns the slots for the i-th (0-based) build week out of n.
 */
function periodise(totalWeeks: number, build: (i: number, n: number) => Slot[]): Slot[][] {
  const weeks: Slot[][] = [];
  const buildWeeks = Array.from({ length: totalWeeks }, (_, w) => w).filter((w) => (w + 1) % 4 !== 0);
  let b = 0;
  for (let w = 0; w < totalWeeks; w++) {
    if ((w + 1) % 4 === 0) {
      // Easier week: ~70% volume, weekday sessions become easy endurance, and the
      // last (weekend) session keeps its type.
      const slots = build(Math.max(0, b - 1), buildWeeks.length);
      weeks.push(
        slots.map((s, idx) =>
          idx === slots.length - 1
            ? { ...s, min: round5(s.min * 0.7), ifTarget: s.ifTarget === undefined ? undefined : s.ifTarget - 0.03 }
            : { dow: s.dow, cat: 'endurance', min: round5(s.min * 0.7), ifTarget: 0.62 },
        ),
      );
    } else {
      weeks.push(build(b, buildWeeks.length));
      b++;
    }
  }
  return weeks;
}

interface Spec {
  id: string; name: string; description: string; level: Plan['level']; focus: string;
  weeks: Slot[][];
}

const N = 8;
const SPECS: Spec[] = [
  {
    id: 'base-8',
    name: 'Base Builder',
    description: 'Eight weeks of aerobic base for riders new to structured training. Three rides a week: two weekday sessions and a longer weekend ride, with an easier week every fourth week.',
    level: 'beginner',
    focus: 'Endurance base',
    weeks: periodise(N, (i, n) => [
      { dow: TUE, cat: 'endurance', min: round5(lerp(50, 65, i, n)), ifTarget: 0.66 },
      { dow: THU, cat: i < 3 ? 'tempo' : 'sweet spot', min: round5(lerp(50, 65, i, n)), ifTarget: i < 3 ? 0.74 : 0.78 },
      { dow: SAT, cat: 'endurance', min: round5(lerp(75, 120, i, n)), ifTarget: 0.64 },
    ]),
  },
  {
    id: 'sweet-spot-8',
    name: 'Sweet Spot Build',
    description: 'Eight weeks built around sweet spot work for time-crunched riders. Four rides a week. Sweet spot sessions get longer and a little harder, with an easier week every fourth week.',
    level: 'intermediate',
    focus: 'Sweet spot / FTP',
    weeks: periodise(N, (i, n) => [
      { dow: TUE, cat: 'sweet spot', min: round5(lerp(55, 70, i, n)), ifTarget: lerp(0.78, 0.84, i, n) },
      { dow: THU, cat: i < 2 ? 'tempo' : 'threshold', min: round5(lerp(55, 70, i, n)), ifTarget: lerp(0.78, 0.86, i, n) },
      { dow: SAT, cat: 'sweet spot', min: round5(lerp(60, 80, i, n)), ifTarget: lerp(0.8, 0.85, i, n) },
      { dow: SUN, cat: 'endurance', min: round5(lerp(75, 105, i, n)), ifTarget: 0.64 },
    ]),
  },
  {
    id: 'threshold-vo2-8',
    name: 'Threshold & VO2 Build',
    description: 'Eight weeks of harder intervals for riders with a solid base. Four rides a week: VO2max, threshold, over-unders and an endurance ride. Expect to be tired: easier week every fourth week.',
    level: 'advanced',
    focus: 'Threshold and VO2max',
    weeks: periodise(N, (i, n) => [
      { dow: TUE, cat: 'vo2max', min: round5(lerp(55, 65, i, n)), ifTarget: lerp(0.8, 0.88, i, n) },
      { dow: THU, cat: 'threshold', min: round5(lerp(60, 75, i, n)), ifTarget: lerp(0.82, 0.88, i, n) },
      { dow: SAT, cat: 'over-under', min: round5(lerp(60, 75, i, n)), ifTarget: lerp(0.8, 0.86, i, n) },
      { dow: SUN, cat: 'endurance', min: round5(lerp(90, 120, i, n)), ifTarget: 0.66 },
    ]),
  },
  {
    id: 'short-sharp-6',
    name: 'Short & Sharp',
    description: 'Six weeks of three rides under an hour for very busy weeks: tempo, VO2max and sweet spot. An easier fourth week.',
    level: 'intermediate',
    focus: 'Time-crunched fitness',
    weeks: periodise(6, (i, n) => [
      { dow: TUE, cat: 'vo2max', min: round5(lerp(40, 50, i, n)), ifTarget: lerp(0.78, 0.85, i, n) },
      { dow: THU, cat: 'sweet spot', min: round5(lerp(45, 55, i, n)), ifTarget: lerp(0.78, 0.84, i, n) },
      { dow: SUN, cat: 'tempo', min: round5(lerp(50, 60, i, n)), ifTarget: lerp(0.74, 0.8, i, n) },
    ]),
  },
];

const used = new Set<string>();

// Library files are categorised by filename prefix only, so some "threshold"
// or "sweet spot" files are really micro-interval or mixed sessions. Keep the
// steady, classic-structure ones for the aerobic and threshold-style slots.
const NEVER = /mixed|cycles/i;
const MICRO = /\d+s\/\d+s|\d+x\d+s|x1min|\d+s\/\d+min|\d+min\/\d+s/i;
const ALLOW_MICRO = new Set(['vo2max', 'over-under', 'anaerobic', 'sprint']);
// The name must also say what the category says (a "tempo_" file named
// "Endurance 55min" would be misleading in a plan).
const NAME_FOR: Record<string, RegExp> = {
  endurance: /endurance|z2/i, recovery: /recovery/i, tempo: /tempo/i, 'sweet spot': /sweet/i,
  threshold: /threshold|ftp/i, vo2max: /vo2/i, 'over-under': /over/i,
};
const suitable = (w: Workout, cat: string) =>
  !NEVER.test(w.name) && (NAME_FOR[cat]?.test(w.name) ?? true) && (ALLOW_MICRO.has(cat) || !MICRO.test(w.name));

function pick(slot: Slot): Workout {
  const matches = (tol: number) =>
    library.filter((w) => {
      const m = (w.metrics!.durationSec) / 60;
      // Skip tiny/odd files and anything that is not the requested type.
      return w.tags[0] === slot.cat && suitable(w, slot.cat) && m >= 20 && Math.abs(m - slot.min) <= slot.min * tol;
    });
  let pool = matches(0.1);
  if (pool.length < 3) pool = matches(0.25);
  if (pool.length === 0) throw new Error(`no ${slot.cat} workout near ${slot.min} min`);
  const score = (w: Workout) =>
    Math.abs(w.metrics!.durationSec / 60 - slot.min) / slot.min +
    (slot.ifTarget === undefined ? 0 : 3 * Math.abs(w.metrics!.intensityFactor - slot.ifTarget)) +
    (used.has(w.id) ? 0.5 : 0);
  pool.sort((a, b) => score(a) - score(b) || a.id.localeCompare(b.id));
  used.add(pool[0].id);
  return pool[0];
}

const byId = new Map(library.map((w) => [w.id, w]));
const plans: Plan[] = SPECS.map((spec) => {
  used.clear();
  const weeks = spec.weeks.map((slots) => {
    const days = slots.map((s) => ({ dow: s.dow, workoutId: pick(s).id }));
    const ws = days.map((d) => byId.get(d.workoutId)!.metrics!);
    return {
      days,
      tss: Math.round(ws.reduce((a, m) => a + m.tss, 0)),
      seconds: ws.reduce((a, m) => a + m.durationSec, 0),
    };
  });
  return { id: spec.id, name: spec.name, description: spec.description, level: spec.level, focus: spec.focus, daysPerWeek: spec.weeks[0].length, weeks };
});

writeFileSync(resolve(root, 'src/data/plans.json'), JSON.stringify(plans, null, 1));
for (const p of plans) {
  console.log(p.name.padEnd(24), p.weeks.length + 'w', p.weeks.map((w) => `${w.tss}/${(w.seconds / 3600).toFixed(1)}h`).join('  '));
}
