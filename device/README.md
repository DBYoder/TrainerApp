# Cadence device service

BLE layer for Cadence: KICKR (FTMS) ERG control and Zwift Ride shifting.

## Milestone 0 hardware spike

Needs the Windows PC with Bluetooth LE. Python 3.10+.

```powershell
git clone <this repo> ; cd cadence\device
py -m venv .venv ; .\.venv\Scripts\Activate.ps1
py -m pip install -e .
py -m pip install --no-deps git+https://github.com/DBYoder/RideController.git
```

(`--no-deps` skips RideController's `vgamepad`/ViGEmBus; not needed here.)

Before running: close Zwift, the Zwift Companion and the Wahoo app, wake the KICKR (spin the pedals) and the Ride (press a button). The trainer can be on a stand with no rider for the ERG test, but pedal gently so power/cadence report.

```powershell
py spike.py --scan-only            # 1. what is visible?
py spike.py                        # 2. full test, ~2 minutes
```

During the full test: pedal at a steady cadence, the target steps 150 -> 200 -> 150 W (20 s each), then a 2% grade is requested, then press shift up/down on both sides of the controller for 30 s.

Send back `spike-log.jsonl` (and any console error). What I am checking:
- Both Ride halves and the trainer connect at the same time and stay connected.
- `button` lines show `shift_up_*` / `shift_down_*` with `shift=1` / `-1`.
- `ack_ms` for ERG commands, and whether `power` follows `target` within a few seconds.
- Whether ERG stays held when you stop pedaling and resume.
- Any `error` lines.

Variants: `--no-trainer`, `--no-controller`, `--trainer-address AA:BB:..`, `--base-watts 120`, `--debug`.

## Tests

```bash
pip install -e ".[dev]"
pytest
```
