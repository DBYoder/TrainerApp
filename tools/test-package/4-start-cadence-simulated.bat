@echo off
cd /d "%~dp0"
if not exist device\.venv\Scripts\python.exe (
  echo Run 1-setup.bat first - the app needs it for the device service.
  pause
  exit /b 1
)
set "CADENCE_DEVICE_PYTHON=%~dp0device\.venv\Scripts\python.exe"
set "CADENCE_DEVICE_DIR=%~dp0device"
set "CADENCE_DEVICE_BACKEND=sim"
start "" "%~dp0app\Cadence.exe" "--user-data-dir=%~dp0data"
