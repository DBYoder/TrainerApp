@echo off
cd /d "%~dp0"
if not exist device\.venv\Scripts\python.exe (
  echo Run 1-setup.bat first.
  pause
  exit /b 1
)
echo Close Zwift, the Zwift Companion app and the Wahoo app first, then wake the KICKR and the Ride.
pause
set "CADENCE_DEVICE_PYTHON=%~dp0device\.venv\Scripts\python.exe"
set "CADENCE_DEVICE_DIR=%~dp0device"
set "CADENCE_DEVICE_BACKEND=ble"
start "" "%~dp0app\Cadence.exe" "--user-data-dir=%~dp0data"
