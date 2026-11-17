/**
 * Minimal Garmin FIT activity encoder (indoor cycling): file_id, records at 1 Hz,
 * one lap, a session and an activity message. Enough for Strava, Garmin Connect
 * and TrainingPeaks to import. Little-endian, no developer fields, no compression.
 */
import type { Ride } from './ride';

const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0);

// Base types: [type id, size in bytes]
const ENUM = [0x00, 1], UINT8 = [0x02, 1], UINT16 = [0x84, 2], UINT32 = [0x86, 4], UINT32Z = [0x8c, 4];
type BaseType = number[];

interface Field {
  num: number;
  type: BaseType;
  value: number;
}

class Writer {
  bytes: number[] = [];
  u8(v: number) { this.bytes.push(v & 0xff); }
  u16(v: number) { this.u8(v); this.u8(v >> 8); }
  u32(v: number) { this.u16(v); this.u16(v >>> 16); }
}

function put(w: Writer, type: BaseType, value: number) {
  if (type[1] === 1) w.u8(value);
  else if (type[1] === 2) w.u16(value);
  else w.u32(value);
}

/** FIT CRC-16 (nibble table). */
export function fitCrc(bytes: ArrayLike<number>, start = 0, end = bytes.length): number {
  const table = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
  let crc = 0;
  for (let i = start; i < end; i++) {
    const b = bytes[i];
    let tmp = table[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ table[b & 0xf];
    tmp = table[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ table[(b >> 4) & 0xf];
  }
  return crc;
}

const fitTime = (ms: number) => Math.round((ms - FIT_EPOCH_MS) / 1000);

export function encodeFit(ride: Ride, serial = 1): Uint8Array<ArrayBuffer> {
  const d = ride.data;
  const startMs = Date.parse(d.startedAt);
  if (!Number.isFinite(startMs)) throw new Error('ride has no valid start time');
  const n = d.power.length;
  if (n === 0) throw new Error('ride has no samples');
  const body = new Writer();
  const defined = new Set<number>();

  /** Write a definition (once per local type) followed by a data message. */
  const message = (local: number, globalNum: number, fields: Field[]) => {
    if (!defined.has(local)) {
      defined.add(local);
      body.u8(0x40 | local);
      body.u8(0); // reserved
      body.u8(0); // little endian
      body.u16(globalNum);
      body.u8(fields.length);
      for (const f of fields) { body.u8(f.num); body.u8(f.type[1]); body.u8(f.type[0]); }
    }
    body.u8(local);
    for (const f of fields) put(body, f.type, f.value);
  };

  const start = fitTime(startMs);
  const end = start + n;
  const ms = (sec: number) => Math.round(sec * 1000);

  message(0, 0, [
    { num: 0, type: ENUM, value: 4 }, // type: activity
    { num: 1, type: UINT16, value: 255 }, // manufacturer: development
    { num: 2, type: UINT16, value: 1 }, // product
    { num: 3, type: UINT32Z, value: serial },
    { num: 4, type: UINT32, value: start },
  ]);

  let distanceM = 0;
  for (let i = 0; i < n; i++) {
    const mps = (d.speedKmh[i] ?? 0) / 3.6;
    distanceM += mps;
    message(1, 20, [
      { num: 253, type: UINT32, value: start + i },
      { num: 7, type: UINT16, value: Math.max(0, Math.round(d.power[i])) },
      { num: 4, type: UINT8, value: Math.min(254, Math.max(0, Math.round(d.cadence[i] ?? 0))) },
      { num: 6, type: UINT16, value: Math.min(65534, Math.round(mps * 1000)) },
      { num: 5, type: UINT32, value: Math.round(distanceM * 100) },
    ]);
  }

  message(2, 19, [
    { num: 253, type: UINT32, value: end },
    { num: 2, type: UINT32, value: start },
    { num: 7, type: UINT32, value: ms(n) },
    { num: 8, type: UINT32, value: ms(n) },
    { num: 0, type: ENUM, value: 9 }, // event: lap
    { num: 1, type: ENUM, value: 1 }, // event_type: stop
  ]);

  message(3, 18, [
    { num: 253, type: UINT32, value: end },
    { num: 2, type: UINT32, value: start },
    { num: 7, type: UINT32, value: ms(n) },
    { num: 8, type: UINT32, value: ms(n) },
    { num: 9, type: UINT32, value: Math.round(distanceM * 100) },
    { num: 0, type: ENUM, value: 8 }, // event: session
    { num: 1, type: ENUM, value: 1 },
    { num: 5, type: ENUM, value: 2 }, // sport: cycling
    { num: 6, type: ENUM, value: 6 }, // sub_sport: indoor cycling
    { num: 25, type: UINT16, value: 0 }, // first lap index
    { num: 26, type: UINT16, value: 1 }, // num laps
    { num: 20, type: UINT16, value: ride.avgPower },
    { num: 21, type: UINT16, value: ride.maxPower },
    { num: 34, type: UINT16, value: ride.normalizedPower },
    { num: 18, type: UINT8, value: Math.min(254, ride.avgCadence) },
  ]);

  message(4, 34, [
    { num: 253, type: UINT32, value: end },
    { num: 0, type: UINT32, value: ms(n) },
    { num: 1, type: UINT16, value: 1 },
    { num: 2, type: ENUM, value: 0 }, // type: manual
    { num: 3, type: ENUM, value: 26 }, // event: activity
    { num: 4, type: ENUM, value: 1 }, // event_type: stop
  ]);

  const header = new Writer();
  header.u8(14);
  header.u8(0x20); // protocol 2.0
  header.u16(2140); // profile version
  header.u32(body.bytes.length);
  for (const c of '.FIT') header.u8(c.charCodeAt(0));
  header.u16(fitCrc(header.bytes, 0, 12));

  const all = [...header.bytes, ...body.bytes];
  const crc = fitCrc(all);
  all.push(crc & 0xff, crc >> 8);
  return Uint8Array.from(all);
}
