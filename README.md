# Cadence

A workout building and scheduling tool for indoor cycling, in the spirit of TrainerRoad but with **no adaptive training**: plans are fixed, you pick workouts, put them on a calendar, and ride them. The app controls a smart trainer (target: Wahoo KICKR with Zwift Ride handlebars) in ERG mode.

Status: planning. Windows desktop app (Electron UI + Python BLE device service), multiple profiles, KICKR Core 2 ERG control plus Zwift Ride virtual shifting, reusing [RideController](https://github.com/DBYoder/RideController). See [docs/PLAN.md](docs/PLAN.md) and [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).
