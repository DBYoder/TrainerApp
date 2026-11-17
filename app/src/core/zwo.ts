import { XMLParser } from 'fast-xml-parser';
import type { Block } from './workout';

export interface ParsedZwo {
  name: string;
  description: string;
  author: string;
  blocks: Block[];
}

type Node = Record<string, unknown>;

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** Power used for FreeRide segments, which carry no target in ZWO. */
export const FREE_RIDE_POWER = 0.55;

/**
 * Parse a Zwift `.zwo` workout. Handles Warmup, Cooldown, Ramp, SteadyState,
 * IntervalsT and FreeRide; other elements (textevent, tags) are ignored.
 * Returns null if the file has no usable blocks.
 */
export function parseZwo(xml: string): ParsedZwo | null {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    preserveOrder: true,
    trimValues: true,
  });
  const doc = parser.parse(xml) as Node[];
  const root = doc.find((n) => 'workout_file' in n)?.['workout_file'] as Node[] | undefined;
  if (!root) return null;

  const text = (tag: string): string => {
    const el = root.find((n) => tag in n)?.[tag] as Node[] | undefined;
    const t = el?.find((n) => '#text' in n)?.['#text'];
    return t === undefined ? '' : String(t);
  };
  const workout = root.find((n) => 'workout' in n)?.['workout'] as Node[] | undefined;
  if (!workout) return null;

  const blocks: Block[] = [];
  for (const el of workout) {
    const tag = Object.keys(el).find((k) => k !== ':@');
    const a = (el[':@'] ?? {}) as Record<string, string>;
    const dur = Math.round(num(a.Duration));
    switch (tag) {
      case 'Warmup':
      case 'Cooldown':
      case 'Ramp':
        if (dur > 0) {
          blocks.push({
            kind: 'ramp',
            durationSec: dur,
            from: num(a.PowerLow),
            to: num(a.PowerHigh),
            label: tag === 'Ramp' ? undefined : tag === 'Warmup' ? 'Warm-up' : 'Cool-down',
          });
        }
        break;
      case 'SteadyState':
        if (dur > 0) blocks.push({ kind: 'steady', durationSec: dur, power: num(a.Power) });
        break;
      case 'FreeRide':
        if (dur > 0) blocks.push({ kind: 'steady', durationSec: dur, power: FREE_RIDE_POWER, label: 'Free ride' });
        break;
      case 'IntervalsT': {
        const reps = Math.round(num(a.Repeat, 1));
        const onSec = Math.round(num(a.OnDuration));
        if (reps > 0 && onSec > 0) {
          blocks.push({
            kind: 'intervals',
            reps,
            onSec,
            onPower: num(a.OnPower),
            offSec: Math.round(num(a.OffDuration)),
            offPower: num(a.OffPower),
          });
        }
        break;
      }
      default:
        break;
    }
  }
  if (blocks.length === 0) return null;
  return { name: text('name'), description: text('description'), author: text('author'), blocks: compact(blocks) };
}

/**
 * Collapse runs of alternating steady blocks (A B A B A ...) into a single
 * intervals block. Generators often expand repeats into individual segments.
 * Runs need at least 3 "on" efforts to be collapsed. Total time and power
 * output are unchanged.
 */
export function compact(blocks: Block[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  const same = (a: Block, b: Block) =>
    a.kind === 'steady' && b.kind === 'steady' && a.durationSec === b.durationSec && a.power === b.power && !a.label && !b.label;
  while (i < blocks.length) {
    const a = blocks[i];
    const b = blocks[i + 1];
    if (a?.kind === 'steady' && b?.kind === 'steady' && !a.label && !b.label) {
      // Count how many (A, B) pairs repeat starting here.
      let reps = 1;
      let j = i + 2;
      while (j + 1 < blocks.length + 0 && same(blocks[j], a) && same(blocks[j + 1], b)) {
        reps++;
        j += 2;
      }
      // A trailing "on" with no recovery after it counts as one more rep.
      const trailing = j < blocks.length && same(blocks[j], a);
      const total = reps + (trailing ? 1 : 0);
      if (total >= 3) {
        out.push({ kind: 'intervals', reps: total, onSec: a.durationSec, onPower: a.power, offSec: b.durationSec, offPower: b.power });
        i = j + (trailing ? 1 : 0);
        continue;
      }
    }
    out.push(a);
    i++;
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (n: number) => String(Math.round(n * 1000) / 1000);

/** Serialise a workout as Zwift `.zwo` (readable by Zwift, TrainerRoad-style apps and parseZwo). */
export function toZwo(w: { name: string; description: string; blocks: Block[] }, author = 'Cadence'): string {
  const lines = w.blocks.map((b) => {
    if (b.kind === 'steady') return `    <SteadyState Duration="${b.durationSec}" Power="${f(b.power)}"/>`;
    if (b.kind === 'ramp') {
      const tag = b.label === 'Warm-up' ? 'Warmup' : b.label === 'Cool-down' ? 'Cooldown' : 'Ramp';
      return `    <${tag} Duration="${b.durationSec}" PowerLow="${f(b.from)}" PowerHigh="${f(b.to)}"/>`;
    }
    return `    <IntervalsT Repeat="${b.reps}" OnDuration="${b.onSec}" OffDuration="${b.offSec}" OnPower="${f(b.onPower)}" OffPower="${f(b.offPower)}"/>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<workout_file>
  <author>${esc(author)}</author>
  <name>${esc(w.name)}</name>
  <description>${esc(w.description)}</description>
  <sportType>bike</sportType>
  <workout>
${lines.join('\n')}
  </workout>
</workout_file>
`;
}
