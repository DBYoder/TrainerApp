@echo off
cd /d "%~dp0"
if not exist device\.venv\Scripts\python.exe (
  echo Run 1-setup.bat first.
  pause
  exit /b 1
)
if not exist results mkdir results
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmm"') do set STAMP=%%i
echo ============================================
echo  Cadence hardware test
echo ============================================
echo Before you start:
echo   1. Close Zwift, the Zwift Companion app and the Wahoo app.
echo   2. Wake the KICKR by spinning the pedals.
echo   3. Wake the Zwift Ride by pressing a button.
echo   4. Bluetooth must be on.
echo.
pause
cd device
echo.
echo --- Part 1: scan for devices, about 20 seconds ---
.venv\Scripts\python.exe spike.py --scan-only --log ..\results\scan-%STAMP%.jsonl
echo.
echo --- Part 2: full test, about 2 minutes ---
echo You need to pedal steadily at an easy pace once it says "control granted".
echo The trainer will step 150 W, 200 W, 150 W, then you press the shift buttons.
echo If you do not want to ride, stop here and send the scan file only.
pause
.venv\Scripts\python.exe spike.py --log ..\results\spike-%STAMP%.jsonl
echo.
echo Done. Please send me everything in the results folder, it is about to open.
explorer ..\results
pause
