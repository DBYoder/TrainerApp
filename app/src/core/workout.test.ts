import { describe, expect, it } from 'vitest';
import { computeMetrics, flatten, powerAt, segmentInfoAt, totalSeconds, zoneOf } from './workout';
import type { Block } from './workout';

describe('workout math', () => {
  const blocks: Block[] = [
    { kind: 'steady', durationSec: 600, power: 0.5 },
    { kind: 'intervals', reps: 3, onSec: 300, onPower: 1.0, offSec: 120, offPower: 0.5 },
  ];

  it('flattens intervals without a trailing recovery', () => {
    const segs = flatten(blocks);
    expect(segs).toHaveLength(1 + 3 + 2);
    expect(totalSeconds(blocks)).toBe(600 + 3 * 300 + 2 * 120);
  });

  it('interpolates ramps', () => {
    const segs = flatten([{ kind: 'ramp', durationSec: 100, from: 0.5, to: 1.0 }]);
    expect(powerAt(segs, 50)).toBeCloseTo(0.75);
    expect(powerAt(segs, 100)).toBeNull();
  });

  it('a steady hour at FTP is 100 TSS, IF 1', () => {
    const m = computeMetrics([{ kind: 'steady', durationSec: 3600, power: 1 }]);
    expect(m.intensityFactor).toBeCloseTo(1, 2);
    expect(m.tss).toBeCloseTo(100, 0);
  });

  it('two hours at 50% FTP is about 50 TSS', () => {
    const m = computeMetrics([{ kind: 'steady', durationSec: 7200, power: 0.5 }]);
    expect(m.tss).toBeCloseTo(50, 0);
  });

  it('zones', () => {
    expect(zoneOf(0.5)).toBe(1);
    expect(zoneOf(0.95)).toBe(4);
    expect(zoneOf(1.3)).toBe(6);
  });

  it('reports time left in the current segment and what is next', () => {
    const segs = flatten(blocks);
    expect(segmentInfoAt(segs, 0)).toMatchObject({ index: 0, remainingSec: 600 });
    const info = segmentInfoAt(segs, 650)!;
    expect(info.index).toBe(1);
    expect(info.remainingSec).toBe(250);
    expect(info.next).toMatchObject({ durationSec: 120, from: 0.5 });
    expect(segmentInfoAt(segs, totalSeconds(blocks) - 1)!.next).toBeNull();
    expect(segmentInfoAt(segs, totalSeconds(blocks))).toBeNull();
  });
});
