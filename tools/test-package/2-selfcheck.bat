@echo off
cd /d "%~dp0"
if not exist device\.venv\Scripts\python.exe (
  echo Run 1-setup.bat first.
  pause
  exit /b 1
)
if not exist results mkdir results
cd device
echo Running checks, takes about 10 seconds...
..\device\.venv\Scripts\python.exe selfcheck.py > ..\results\selfcheck.txt 2>&1
type ..\results\selfcheck.txt
echo.
echo This output is also saved in the results folder.
pause
