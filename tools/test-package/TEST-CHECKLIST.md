# Cadence test checklist

Work through it in order; stop wherever you run out of time. Note what happened beside each item
(works / odd / broken). Everything is optional except part B, which is the one I most need.

## A. No hardware (15 min)
- [ ] `1-setup.bat` finishes with "Setup finished"
- [ ] `2-selfcheck.bat` shows only PASS, except possibly "Bluetooth adapter works" if Bluetooth is off
- [ ] `4-start-cadence-simulated.bat` opens the app (SmartScreen: More info > Run anyway)
- [ ] **Riders**: rename Rider 1, set your real FTP, add a second rider, switch between them
- [ ] **Plans**: add "Sweet Spot Build" to the calendar, then remove it; add it again by "Finish by an event date"
- [ ] **Library**: search, filter by type and length, open a workout, "Schedule" it, "Duplicate & edit" it
- [ ] **Builder**: make a 30-minute workout (warm-up ramp, 3 intervals, cool-down), Save, Export .zwo, re-import it
- [ ] **Calendar**: move a workout to another day, remove one
- [ ] **Ride** (simulated trainer): Start, watch target vs power, use the **↑ / ↓ keys** as shifts (target moves by your shift step), Pause/Resume, End ride after 2+ minutes, **Save ride**
- [ ] **History**: the ride is listed with a chart; **Export .fit**, then upload the .fit to Strava or Garmin Connect to see whether it accepts it
- [ ] **Riders > Backup**: Export backup, change something, Restore from backup
- [ ] Close the app and reopen it: everything is still there

## B. Hardware test script (about 3 min), please do this one
- [ ] Close Zwift, Companion and the Wahoo app. Wake the KICKR and press a Ride button
- [ ] `3-hardware-test.bat`: Part 1 scan lists your KICKR and the Ride halves
- [ ] Part 2: pedal easy; the KICKR holds 150, then 200, then 150 W; then press shift up/down on **both** sides
- [ ] Send me the whole `results` folder, whatever the outcome (failures are useful too)

## C. App with real hardware (30 min)
- [ ] `5-start-cadence-hardware.bat`, go to Library, pick a short workout, **Ride**
- [ ] Change "Simulated trainer" to **Trainer and controller**, click **Scan**, then **Connect**
- [ ] Status shows Trainer: Connected and Controller: Connected
- [ ] Start: does the trainer hold the target watts in the warm-up ramp and in intervals?
- [ ] Shift buttons: does each click move the target by your shift step? Any missed or doubled clicks? Any delay?
- [ ] Stop pedalling for 10 seconds and restart: does ERG resume promptly?
- [ ] Turn the KICKR off mid-ride (or unplug): the ride should **pause with a message**. Turn it on and reconnect
- [ ] Finish the ride, Save, check History and the .fit export
- [ ] Anything about feel or layout that annoyed you

## Things I already know are untested
The real Bluetooth backend has never run on hardware. The Windows installer has never been built (this
package uses the unpacked app instead). The `.exe` is unsigned.
