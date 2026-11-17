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
- The Zwift Ride controller is a **separate BLE device** with a Zwift-proprietary protocol. We already have a working decoder: [DBYoder/RideController](https://github.com/DBYoder/RideController) (MIT, Python + `bleak`, 169 tests). It connects directly to the controller (unencrypted `RideOn` handshake, protobuf button snapshots), so we do not depend on the KICKR's bridging firmware.
- **Remaining risk:** the Ride is two BLE devices (left/right halves), each accepting one host. Cadence must be the only app holding them (close Zwift/Companion). RideController's docs say the button-bit mapping is inferred; confirm with `ridecontroller monitor --raw` on your hardware that the shift buttons are `shift_up_*` / `shift_down_*`.
- One controller per trainer: Zwift/Wahoo apps must be closed while Cadence runs.
- Reported: ERG can be slow to re-engage after coasting on some KICKR firmware. Test early.

## Virtual shifting design
ERG mode fixes power, so shifts have no physical meaning there. Two modes, per workout step:
1. **ERG (default for workouts):** shift up/down = +/- intensity offset (e.g. 2% per click), shown on screen and reset per interval. Optional "gear feel" mode where a virtual gear changes cadence-to-target feedback only.
2. **Simulation (free ride / terrain-style):** virtual drivetrain (chainrings x cassette from the profile) converts cadence and gear ratio into speed, and we send grade/resistance via FTMS simulation parameters. Shifts change gear and thus effort.
Gear ratios, shift step, and button mapping are stored per profile.

## Architecture (revised again: RideController as the hardware layer)
Two processes, one installer:
- **UI + app logic:** Electron + TypeScript + React (Vite). Workout builder, calendar, profiles, ride player, library. No Bluetooth in the UI process.
- **Device service (Python sidecar):** `bleak` over WinRT, built with PyInstaller like RideController's own exe. It owns *all* BLE: the Zwift Ride halves (reusing RideController) and the KICKR Core 2 (new FTMS client). It talks to the UI over a localhost WebSocket (JSON messages), started and supervised by Electron.
- This replaces the earlier Web Bluetooth plan. One BLE stack handles the controller and the trainer at once, and it is already proven on Windows in RideController.

### What we reuse from RideController
| Reuse as-is | Module |
|---|---|
| Protobuf wire reader | `protobuf.py` |
| Message decoding, button/paddle snapshots | `protocol.py`, `constants.py` |
| Scan + `RideConnection` (handshake, reconnect with backoff, both halves) | `ble.py` |
| Merging left/right halves | `InputMerger` in `bridge.py` |
| Fake-BLE test approach | `tests/test_connection.py` |

| Drop | Why |
|---|---|
| `outputs/xbox360.py`, ViGEmBus, `vgamepad`, `mapping.py` | We do not emulate a gamepad. No kernel driver needed. |
| `gui.py` (Tkinter), `cli.py` | Replaced by the Electron UI. Keep `scan`/`monitor` for debugging. |

### Changes needed in RideController (small)
1. Make it consumable as a library: depend on it as a git/PyPI dependency rather than copying, with `bleak` and `vgamepad` split so `vgamepad` is an optional extra (`pip install ridecontroller` currently pulls it on Windows).
2. Add **edge detection**: the controller sends full snapshots, so we need a `ButtonEvents` helper that turns snapshot diffs into press/release events (with optional auto-repeat when a shift is held).
3. Expose a clean `scan` that can run alongside a trainer scan, and a per-device-type address filter so profiles can pin their own controller.

### New code in Cadence's device service
- `trainer/ftms.py`: FTMS client (Request Control, Set Target Power, Set Indoor Bike Simulation Parameters, Indoor Bike Data notifications), with a mock for tests.
- A message API: `scan`, `connect`, `set_target_power`, `set_sim_grade`, `on_power`, `on_cadence`, `on_shift(up|down)`, `on_button(name)`, `status`.
- A single `Device` registry so each profile remembers its trainer and controller addresses.

### Other decisions (unchanged)
- **Storage:** SQLite (`better-sqlite3`) in `%APPDATA%/Cadence`, keyed by `profile_id` (FTP, weight, zones, gearing, paired devices, schedule, rides, custom workouts). Library and plans are shared and read-only.
- Modules: `core/workout` (schema, TSS/IF/NP/zones), `io/zwo`, `io/fit`, `ui/*`, `profiles`.
- Workout schema: `{id, name, description, tags, blocks:[{type, durationSec, powerStart, powerEnd, repeat?, children?}]}`, power as FTP fraction.
- No backend, no accounts in v1.
- Installer: NSIS via electron-builder, bundling the PyInstaller sidecar. Expect an unsigned-exe SmartScreen warning until we decide on code signing.

## Milestones
0. **Hardware spike (first, small):** a Python script using RideController's `scan`/`RideConnection` plus a bare FTMS client: connect to the Ride halves and the KICKR Core 2 simultaneously on Windows, print shift presses, and step ERG target power 150 -> 200 -> 150 W. Go/no-go on virtual shifting. Needs your PC; I can write the script.
1. **Scaffold + core**: Electron app, schema, ZWO parser, TSS/IF/zones, unit tests.
2. **Profiles**: SQLite schema, profile create/switch, per-profile FTP, gearing, devices.
3. **Library import**: script converts Domestique `.zwo` to JSON; filter by duration, TSS, zone.
4. **Builder UI**: interval editor with live power-profile chart.
5. **Calendar + plans**: schedule per profile, apply plan template.
6. **Ride player**: timeline, ERG steps, shift handling, pause, recording.
7. **FIT export**, history, Windows installer (electron-builder), code signing decision.

## Open questions
- A Windows PC with Bluetooth LE runs the rides (assumed). Does it have one adapter, and can it hold the KICKR plus two Ride halves? Most can; USB adapters help if not.
- Do rider profiles need passwords, or are they simple pickers?
- Confirm the Domestique license before bundling its workouts.
- Is shift-as-intensity-offset acceptable in ERG, or do you want gears to feel like Zwift in all modes?

## Status (2026-11-17)
Everything below runs and is tested without hardware unless noted.

- `device/`: FTMS client, button edge detection, `spike.py` (milestone 0), and the **device service**: a local WebSocket server (`python -m cadence_device.service --token T --backend sim|ble`) with a simulated backend (tested) and a BLE backend (**written from the spike code, untested on hardware**). 13 pytest tests.
- `app/`: Electron + React + TypeScript, 41 vitest tests plus two end-to-end scripts (`app/e2e/`: browser, and real Electron with the simulated device service).
  - Riders with FTP, weight, **shift step** (% FTP per click) and a power-zones table.
  - Library (3,695 Domestique workouts; search, filter, sort; `.zwo` import and export), builder, calendar (schedule, **move to another day**, completion marks).
  - 4 fixed training plans, applied by start Monday or **finish-by event date**; removable as a unit.
  - Ride screen: recording (1 Hz, wall-clock timing), **interval countdown and next-interval preview**, shift offset, device panel (scan, pick trainer and controller halves, connect).
  - History: ride list, summary stats, **fitness / fatigue / form chart** (projects forward from your schedule), **FTP estimates** from test rides with a one-click "Set FTP", `.fit` export.
  - **Backup and restore** of all data as one JSON file.
  - SQLite storage (schema v3, upgrade path tested from v2).
- Verified in real Electron under a virtual display: persistence across restarts, per-rider separation, device service spawn/scan/connect/ERG/shift, service cleanup on quit, packaged Linux build.
- Windows installer: `npm run dist:win` (electron-builder, NSIS) bundles the PyInstaller `cadence-device.exe`; `.github/workflows/ci.yml` builds both on `windows-latest`. **Never built on Windows.**
- Run: `cd app && npm install && npm run dev` (browser, simulated trainer) or `npm run electron` (desktop; starts the device service in simulated mode). `CADENCE_DEVICE_BACKEND=ble` uses real hardware once milestone 0 passes.
- E2E: `npm run build && npm run build:electron`, then `NODE_PATH=$(npm root -g) node e2e/browser.cjs` and `xvfb-run -a node e2e/electron.cjs` (Playwright with Chromium on the path).

## Remaining
1. Run milestone 0 on your Windows PC (`device/README.md`) and fix whatever it shows.
2. Ride on the real backend: ERG hold, shift latency, reconnection, what happens if the trainer drops mid-ride.
3. First Windows installer build and install test (SmartScreen warning expected; decide on code signing).
4. Optional: Strava upload (needs your Strava API app credentials), simulation (grade) mode with virtual gears, auto-update, running the e2e scripts in CI.
