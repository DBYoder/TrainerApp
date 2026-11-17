CADENCE TEST PACKAGE
====================

What this is: a self-contained test build of Cadence (workout scheduling, trainer control for a
KICKR Core 2, virtual shifting from a Zwift Ride). Nothing is installed system-wide. Delete the
folder to remove everything.

Needs: Windows 10 or 11 with Bluetooth, and Python 3.10 or newer
(https://www.python.org/downloads/windows/ , tick "Add python.exe to PATH").

BEFORE YOU START
  If you downloaded this as a zip: right-click the zip > Properties > tick "Unblock" > OK,
  THEN extract it. (Otherwise Windows may block the files.)
  Windows SmartScreen may say "Windows protected your PC" the first time Cadence.exe runs:
  click "More info" then "Run anyway". The app is not code-signed.

STEPS, IN ORDER (double-click each file)
  1-setup.bat                     one time, needs internet, ~1 minute
  2-selfcheck.bat                 10-second check, no hardware needed
  3-hardware-test.bat             the KICKR + Zwift Ride test, ~3 minutes. THE MOST USEFUL ONE.
  4-start-cadence-simulated.bat   the full app with a pretend trainer (no hardware needed)
  5-start-cadence-hardware.bat    the full app with the real KICKR and Zwift Ride

TEST-CHECKLIST.md lists what to try in the app and what to send back.

WHAT TO SEND BACK
  - Everything in the "results" folder
  - The file  data\cadence.log  (created once you start the app)
  - Screenshots of anything that looks wrong, and a line on what you were doing

FOLDERS
  app\      the Cadence desktop app
  device\   the Bluetooth/trainer service (Python) and test scripts
  data\     your riders, rides and logs (created on first run)
  results\  test output files
  source\   the full source code (cadence-source.zip)

If Zwift, the Zwift Companion app or the Wahoo app is connected to the KICKR or the Ride, Cadence
cannot connect. Close them first, and make sure nothing else on your PC or phone is connected.
