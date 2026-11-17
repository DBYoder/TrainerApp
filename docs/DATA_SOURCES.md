# Workout and plan sources

Findings from a web search (2026-11-17). Licenses must be re-verified in each repo before importing anything.

| Source | What it has | Notes |
|---|---|---|
| [platypus45/domestique](https://github.com/platypus45/domestique) | ~4,200 `.zwo` workouts in `workouts/`, 622 CRS courses, plan generator (`training_planner.py`: Base/Build/Peak/Taper) | Best fit. Most workouts are procedurally generated; 24 are third-party community files listed in `workouts/.github_imports_manifest.json`. **License conflict:** the repo page says Apache-2.0, a search snippet said MIT. Check `LICENSE`/`NOTICE`. Announced [here](https://forum.intervals.icu/t/domestique-a-free-open-source-science-based-cycling-training-app/130388). |
| [robiningelbrecht/zwift-workouts](https://github.com/robiningelbrecht/zwift-workouts) | Personal Zwift workout collection | Listed as MIT; format and size unchecked. |
| [mherb/workout-converter](https://github.com/mherb/workout-converter) | Converter between ZWO / Wahoo / other formats | Useful reference for parsers. |
| [tare/zwog](https://github.com/tare/zwog) | Text grammar to ZWO generator (BSD-3) | Reference for a compact workout text syntax. |
| [helderlopes/MRC_creator](https://github.com/helderlopes/MRC_creator) | Text to MRC/ZWO/FIT | Reference only. |

Not open source, so do not copy: TrainingPeaks, TrainerRoad, TrainerDay plan catalogs.

**Plan:** import Domestique's `.zwo` files at build time into our own JSON schema, keep attribution, and pull plans from its generator logic or hand-author fixed plans. Zwift `.zwo` is XML with FTP-fraction power, which maps cleanly to our model.
