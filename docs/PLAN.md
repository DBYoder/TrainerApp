# Build plan

## Goals
- Workout builder (blocks: warmup, steady, intervals, ramp, cooldown; power as % FTP).
- Library of prebuilt workouts and fixed multi-week plans.
- Calendar scheduling (drag workouts onto days; apply a plan to a start or event date).
- Ride player that controls the trainer in ERG mode and records the ride (.fit export).
- Non-goals: adaptive training, auto FTP progression, social/racing, virtual worlds.

## Hardware reality
- Zwift Ride is a handlebar/controller set, not a trainer. The KICKR is the controllable device.
- KICKR exposes **FTMS** over BLE (Wahoo also has a proprietary service). ERG = FTMS "Set Target Power" after Request Control. Also read Indoor Bike Data (power, cadence, speed).
- Trainers usually accept one control connection. If Zwift or the Wahoo app is connected, our app cannot control it. Close those first.
- Zwift Ride buttons are only needed if we want shift or +/- inputs. Optional later; the sources found (SwiftControl, Auuki) show it is possible but not officially documented.
- Reported: after coasting, ERG can be slow to re-engage on some KICKR firmware. Test early.

## Architecture (proposed)
- **Web app / PWA**, TypeScript, Vite, React. Web Bluetooth works in Chrome/Edge/Android and desktop; not iOS Safari. A native wrapper (Capacitor) is a later option if iOS is needed.
- Local-first storage (IndexedDB). No backend in v1; optional sync later.
- Modules: `core/workout` (schema, math: TSS, IF, NP, zones), `io/zwo` (import/export), `io/fit` (export), `trainer/ftms` (BLE client), `ui/builder`, `ui/calendar`, `ui/player`.
- Workout schema: `{id, name, description, tags, blocks:[{type, durationSec, powerStart, powerEnd, repeat?, children?}]}` with power as FTP fraction.
- Trainer layer is an interface with a mock implementation, so everything but BLE is testable without hardware.

## Milestones
1. **Scaffold + core**: schema, ZWO parser, TSS/IF/zones, unit tests.
2. **Library import**: script converts Domestique `.zwo` into JSON; search/filter by duration, TSS, zone.
3. **Builder UI**: interval editor with live power-profile chart.
4. **Calendar + plans**: schedule, apply plan template, FTP setting.
5. **Trainer connection**: FTMS connect, read power/cadence, ERG target; spike this *early*, in parallel with 1.
6. **Ride player**: timeline, ERG steps, +/- intensity, pause, recorded data.
7. **FIT export** and history view.
8. Optional: Zwift Ride button input, Strava upload, iOS wrapper.

## Open questions
- Web/PWA vs native (iOS needed?).
- Which device runs the ride (laptop, Android tablet, phone)?
- Confirm Domestique license before bundling its workouts.
