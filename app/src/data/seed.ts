import type { Workout } from '../core/workout';

// Placeholder starter library. Replaced by the imported Domestique workouts later.
const warm = { kind: 'ramp', durationSec: 600, from: 0.45, to: 0.7, label: 'Warm-up' } as const;
const cool = { kind: 'ramp', durationSec: 420, from: 0.6, to: 0.4, label: 'Cool-down' } as const;

export const SEED_WORKOUTS: Workout[] = [
  {
    id: 'endurance-60',
    name: 'Endurance 60',
    description: 'Steady aerobic ride in zone 2.',
    tags: ['endurance', 'z2'],
    blocks: [warm, { kind: 'steady', durationSec: 2400, power: 0.65, label: 'Endurance' }, cool],
  },
  {
    id: 'sweet-spot-3x10',
    name: 'Sweet Spot 3x10',
    description: 'Three ten minute efforts at 90% FTP.',
    tags: ['sweet spot', 'threshold'],
    blocks: [
      warm,
      { kind: 'intervals', reps: 3, onSec: 600, onPower: 0.9, offSec: 300, offPower: 0.55, label: 'Sweet spot' },
      cool,
    ],
  },
  {
    id: 'threshold-2x20',
    name: 'Threshold 2x20',
    description: 'Two twenty minute efforts at 100% FTP.',
    tags: ['threshold'],
    blocks: [
      warm,
      { kind: 'intervals', reps: 2, onSec: 1200, onPower: 1.0, offSec: 300, offPower: 0.5, label: 'Threshold' },
      cool,
    ],
  },
  {
    id: 'vo2-5x3',
    name: 'VO2 Max 5x3',
    description: 'Five three minute efforts at 120% FTP.',
    tags: ['vo2max'],
    blocks: [
      warm,
      { kind: 'intervals', reps: 5, onSec: 180, onPower: 1.2, offSec: 180, offPower: 0.5, label: 'VO2' },
      cool,
    ],
  },
  {
    id: 'over-unders',
    name: 'Over-Unders',
    description: 'Alternating 2 minutes at 95% and 105% FTP.',
    tags: ['threshold', 'over-under'],
    blocks: [
      warm,
      { kind: 'intervals', reps: 6, onSec: 120, onPower: 1.05, offSec: 120, offPower: 0.95, label: 'Over-under' },
      { kind: 'steady', durationSec: 300, power: 0.5, label: 'Recover' },
      { kind: 'intervals', reps: 6, onSec: 120, onPower: 1.05, offSec: 120, offPower: 0.95, label: 'Over-under' },
      cool,
    ],
  },
  {
    id: 'recovery-30',
    name: 'Recovery 30',
    description: 'Easy spin to flush the legs.',
    tags: ['recovery'],
    blocks: [{ kind: 'steady', durationSec: 1800, power: 0.5 }],
  },
];
