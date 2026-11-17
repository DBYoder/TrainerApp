@echo off
cd /d "%~dp0"
echo ============================================
echo  Cadence test package - step 1: setup
echo ============================================
set "PY="
py -3 --version >nul 2>&1 && set "PY=py -3"
if not defined PY python --version >nul 2>&1 && set "PY=python"
if not defined PY goto nopython
%PY% -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)"
if errorlevel 1 goto oldpython
if not exist device\.venv\Scripts\python.exe (
  echo Creating the Python environment...
  %PY% -m venv device\.venv
  if errorlevel 1 goto failed
)
echo Installing the Bluetooth and WebSocket packages - needs internet, about a minute...
device\.venv\Scripts\python.exe -m pip install --upgrade pip
device\.venv\Scripts\python.exe -m pip install -r device\requirements.txt
if errorlevel 1 goto failed
echo.
echo Setup finished. Next: double-click 2-selfcheck.bat
pause
exit /b 0

:nopython
echo.
echo Python 3.10 or newer was not found.
echo Install it from https://www.python.org/downloads/windows/
echo On the first installer screen tick "Add python.exe to PATH", then run this file again.
pause
exit /b 1

:oldpython
echo.
echo Your Python is older than 3.10. Install a newer one from https://www.python.org/downloads/windows/
pause
exit /b 1

:failed
echo.
echo Setup failed. Take a screenshot of this window and send it to me.
pause
exit /b 1
