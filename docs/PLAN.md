# Build plan

## Goals
- Workout builder (blocks: warmup, steady, intervals, ramp, cooldown; power as % FTP).
- Library of prebuilt workouts and fixed multi-week plans.
- Calendar scheduling (drag workouts onto days; apply a plan to a start or event date).
- Ride player that controls the trainer in ERG mode and records the ride (.fit export).
- Non-goals: adaptive training, auto FTP progression, social/racing, virtual worlds.

## Requirements (confirmed)
- **Windows installer** (NSIS `.exe` via electron-builder), auto-update later.
- **Multiple profiles** on one install (e.g. household riders), switchable without restart.
- **Trainer control:** ERG via the KICKR Core 2, plus **virtual shifting** from the Zwift Ride controller, both at once.

## Hardware reality
- Zwift Ride is a handlebar/controller set, not a trainer. The KICKR Core 2 is what we control.
- KICKR Core 2 speaks **FTMS** over BLE (Request Control, Set Target Power, Set Indoor Bike Simulation Parameters; reads Indoor Bike Data for power/cadence/speed).
- The Zwift Ride controller is a **separate BLE device** with a Zwift-proprietary protocol (not FTMS, not documented by Zwift). It must be reverse-engineered or ported from open projects. [SwiftControl](https://github.com/jonasbark/swiftcontrol) supports Zwift Ride on Windows, but its README doesn't describe the protocol, and its trainer-emulation/virtual-shifting code is in a private package, so we can't lean on it. Auuki and Flux are other references.
- **Biggest risk:** Wahoo's Core 2 firmware can bridge the Ride controller to Zwift through the trainer. If the controller only talks to the KICKR, or only accepts one connection, a third-party app may not see button presses. Must be verified on your hardware in the first spike, before UI work.
- One controller per trainer: Zwift/Wahoo apps must be closed while Cadence runs.
- Reported: ERG can be slow to re-engage after coasting on some KICKR firmware. Test early.

## Virtual shifting design
ERG mode fixes power, so shifts have no physical meaning there. Two modes, per workout step:
1. **ERG (default for workouts):** shift up/down = +/- intensity offset (e.g. 2% per click), shown on screen and reset per interval. Optional "gear feel" mode where a virtual gear changes cadence-to-target feedback only.
2. **Simulation (free ride / terrain-style):** virtual drivetrain (chainrings x cassette from the profile) converts cadence and gear ratio into speed, and we send grade/resistance via FTMS simulation parameters. Shifts change gear and thus effort.
Gear ratios, shift step, and button mapping are stored per profile.

## Architecture (revised)
- **Electron + TypeScript + React (Vite)**. Chromium gives us Web Bluetooth with a Windows WinRT BLE backend, and we handle the device chooser ourselves (`select-bluetooth-device`). Chosen over Tauri because WebView2's Web Bluetooth support is unreliable; if we outgrow that, the trainer layer can move to a native Rust (`btleplug`) sidecar.
- Trainer layer behind interfaces (`Trainer`, `Controller`) with mock implementations, so everything but BLE is testable without hardware.
- **Storage:** SQLite (`better-sqlite3`) in `%APPDATA%/Cadence`. Tables are keyed by `profile_id`: profiles (name, FTP, weight, zones, gearing, paired device IDs), schedule, completed rides, custom workouts. The workout library and plans are shared, read-only, and bundled.
- Modules: `core/workout` (schema, TSS/IF/NP/zones), `io/zwo`, `io/fit`, `trainer/ftms`, `controller/zwift-ride`, `profiles`, `ui/builder`, `ui/calendar`, `ui/player`.
- Workout schema: `{id, name, description, tags, blocks:[{type, durationSec, powerStart, powerEnd, repeat?, children?}]}`, power as FTP fraction.
- No backend in v1; no accounts. Profiles are local only (optional export/import later).

## Milestones
0. **Hardware spike (first):** scan, connect and log from the KICKR Core 2 (FTMS, ERG target) and the Zwift Ride controller (button events) simultaneously on Windows. Go/no-go on virtual shifting.
1. **Scaffold + core**: Electron app, schema, ZWO parser, TSS/IF/zones, unit tests.
2. **Profiles**: SQLite schema, profile create/switch, per-profile FTP, gearing, devices.
3. **Library import**: script converts Domestique `.zwo` to JSON; filter by duration, TSS, zone.
4. **Builder UI**: interval editor with live power-profile chart.
5. **Calendar + plans**: schedule per profile, apply plan template.
6. **Ride player**: timeline, ERG steps, shift handling, pause, recording.
7. **FIT export**, history, Windows installer (electron-builder), code signing decision.

## Open questions
- Which device runs the rides? A Windows laptop/PC with Bluetooth LE is now assumed.
- Do rider profiles need passwords, or are they simple pickers?
- Confirm the Domestique license before bundling its workouts.
- Is shift-as-intensity-offset acceptable in ERG, or do you want gears to feel like Zwift in all modes?
