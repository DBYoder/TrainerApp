import { describe, expect, it } from 'vitest';
import { parseZwo, toZwo } from './zwo';
import { flatten, totalSeconds } from './workout';
import type { Block } from './workout';

const xml = (body: string) => `<?xml version='1.0'?><workout_file><author>A</author><name>Test</name><description>Desc</description><workout>${body}</workout></workout_file>`;

describe('parseZwo', () => {
  it('parses the common elements', () => {
    const w = parseZwo(
      xml(`<Warmup Duration="600" PowerLow="0.5" PowerHigh="0.75"/>
           <IntervalsT Repeat="3" OnDuration="300" OffDuration="120" OnPower="1.0" OffPower="0.5"/>
           <SteadyState Duration="60" Power="0.6"/>
           <FreeRide Duration="120" FlatRoad="1"/>
           <textevent timeoffset="0" message="hi"/>
           <Cooldown Duration="300" PowerLow="0.6" PowerHigh="0.4"/>`),
    )!;
    expect(w.name).toBe('Test');
    expect(w.description).toBe('Desc');
    expect(w.blocks.map((b) => b.kind)).toEqual(['ramp', 'intervals', 'steady', 'steady', 'ramp']);
    expect(totalSeconds(w.blocks)).toBe(600 + 3 * 300 + 2 * 120 + 60 + 120 + 300);
  });

  it('collapses expanded repeats without changing the profile', () => {
    const raw = Array.from({ length: 4 }, () => `<SteadyState Duration="30" Power="1.25"/><SteadyState Duration="30" Power="0.55"/>`).join('');
    const w = parseZwo(xml(raw + `<SteadyState Duration="30" Power="1.25"/>`))!;
    expect(w.blocks).toHaveLength(1);
    const b = w.blocks[0];
    expect(b.kind).toBe('intervals');
    // 5 efforts, 4 recoveries == original 9 segments
    expect(flatten(w.blocks)).toHaveLength(9);
    expect(totalSeconds(w.blocks)).toBe(9 * 30);
  });

  it('returns null for non-workout files', () => {
    expect(parseZwo('<foo/>')).toBeNull();
    expect(parseZwo(xml(''))).toBeNull();
  });

  it('round-trips through toZwo, including escaping', () => {
    const blocks: Block[] = [
      { kind: 'ramp', durationSec: 600, from: 0.5, to: 0.75, label: 'Warm-up' },
      { kind: 'intervals', reps: 4, onSec: 300, onPower: 1.05, offSec: 120, offPower: 0.5 },
      { kind: 'steady', durationSec: 90, power: 0.6 },
      { kind: 'ramp', durationSec: 300, from: 0.6, to: 0.4, label: 'Cool-down' },
    ];
    const xmlOut = toZwo({ name: 'A & B <test>', description: 'say "hi"', blocks });
    const back = parseZwo(xmlOut)!;
    expect(back.name).toBe('A & B <test>');
    expect(back.description).toBe('say "hi"');
    expect(back.blocks).toEqual(blocks);
  });
});
