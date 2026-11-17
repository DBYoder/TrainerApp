import { describe, expect, it } from 'vitest';
import { encodeFit, fitCrc } from './fit';
import { computeRideStats, normalizedPower } from './ride';
import type { Ride, RideData } from './ride';

const data = (power: number[]): RideData => ({
  startedAt: '2026-11-17T12:00:00.000Z',
  power,
  cadence: power.map((p) => (p > 0 ? 90 : 0)),
  speedKmh: power.map((p) => p * 0.12),
  target: power,
});

describe('ride stats', () => {
  it('a steady hour at FTP is IF 1, TSS 100', () => {
    const s = computeRideStats(data(Array(3600).fill(250)), 250);
    expect(s.avgPower).toBe(250);
    expect(s.normalizedPower).toBe(250);
    expect(s.intensityFactor).toBe(1);
    expect(s.tss).toBeCloseTo(100, 0);
    expect(s.avgCadence).toBe(90);
  });

  it('normalized power exceeds average for variable efforts', () => {
    const p = Array.from({ length: 1200 }, (_, i) => (Math.floor(i / 60) % 2 ? 100 : 300));
    expect(normalizedPower(p)).toBeGreaterThan(200);
  });

  it('handles empty and short rides', () => {
    expect(computeRideStats(data([]), 200).tss).toBe(0);
    expect(normalizedPower([100, 200])).toBe(150);
  });
});

describe('FIT encoding', () => {
  const d = data(Array.from({ length: 120 }, (_, i) => 150 + (i % 10)));
  const ride: Ride = { ...computeRideStats(d, 200), id: 'r', workoutId: 'w', workoutName: 'W', startedAt: d.startedAt, ftp: 200, data: d };

  it('produces a structurally valid file', () => {
    const f = encodeFit(ride);
    expect(f[0]).toBe(14);
    expect(String.fromCharCode(...f.slice(8, 12))).toBe('.FIT');
    const dataSize = f[4] | (f[5] << 8) | (f[6] << 16) | (f[7] << 24);
    expect(f.length).toBe(14 + dataSize + 2);
    expect(fitCrc(f, 0, 12)).toBe(f[12] | (f[13] << 8)); // header CRC
    expect(fitCrc(f)).toBe(0); // CRC over the whole file including its own CRC is 0
  });

  it('rejects empty rides and bad dates', () => {
    expect(() => encodeFit({ ...ride, data: data([]) })).toThrow();
    expect(() => encodeFit({ ...ride, data: { ...d, startedAt: 'nope' } })).toThrow();
  });
});
