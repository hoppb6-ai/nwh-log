# NWH Log

Boiler operator log that runs as a Home Screen app on iPhone. Free, no account, works offline. All data stays on the phone.

**Install:** open the site in Safari → Share → **Add to Home Screen**.

**Moving from the old NWH Boiler Log:** in the old app, save a backup file. In this app, go to More → **Restore from file…** and pick it. Old water-test values, AOCs and PM tasks are kept inside your backups but are not shown.

## What it does
- **Plant** (home screen): flow map of the boiler house — sander, silo, day bin, both boilers, main gas and ring gas, scrubber cleanings, kilns, walnut steamer, condensate pH and makeup water — each with one number and a green/yellow/red status. Tap a box to open its section.
- **Today:** the daily checklist with a time and a note on each item, and meter readings. **Enter readings** first asks *Right now* (stamped with the current time) or *Earlier readings* (someone else's or from paper: pick the day and time once for the whole session; those readings show **Entered later** with when they were typed in). There is also a step-by-step guided round.
- **Saving a reading:** Save stores it straight away. The line under the number box shows Used/Ran since the last reading and any warning while you type.
- **Chem:** Boiler 1 and 2 sulfite and conductivity, and condensate pH, with targets (default sulfite 20–50 ppm, conductivity ≤ 5000 µS/cm, pH 8–8.5, editable in More). Each result says what to adjust (oxygen scavenger, Vola-mene or blowdown). Log adjustments next to the tests; the chem report shows trend charts with target bands and the adjustments marked.
- **Meter checks:** flags readings that are lower than the previous one, hour meters that ran longer than the clock time between reads, read dates that are out of order or more than a day from the log day, and much more usage than normal (about 3× the meter's typical daily use, or a big jump in a few hours). Fix a flagged reading, or mark it as checked to hide the warning.
- **Equipment details** (Plant → "Equipment details & history", no longer its own tab): blow-off valve with the handwheel (Open/Closed and marked spoke position), pressure/temperature/feed/status per boiler with warning limits, and fan speed (full operating and ignition).
- **Procedures** (More → Reference): Boiler 1 and Scrubber startup and shutdown, plus the plant startup and shutdown sequences. Each step is time-stamped. Built-in checks: a yes/no question, waiting for 650° before wood feed, the blow-off must be closed, and a 10-minute shutdown timer that can be overridden (the override is logged). Steps are editable.
- **CI wish list** (More → Improvements): improvement ideas with the problem, the fix, next step, whose idea and status (Idea, Pitched to CI, Approved, Done, Shelved). **Share list** sends them as text.
- **Reference** (More): boiler terms glossary (valves, gauges & controls, components, definitions) with search, and a Michigan boiler rules summary with links.
- **History → Meters:** pick a meter or *All meters (totals)*, and a range (This week Mon–Sun, This month, All, Custom; resets each visit). Shows first, last and used for the range, with a List / Chart toggle (chart = use per day, so every-other-day reads compare fairly).
- **Fuel silo:** log the rope sounding (rings of dust, to the nearest quarter ring); shows % full and ft³. Kept simple on purpose: no day bin math and no status color until there's a better way to gauge the silo.
- **Meter PNG:** each reading on a day card has a numbered badge that matches the key at the bottom.
- **View PNG:** the meter image, chem image and build-your-own export each have a View button that shows the exact PNG that gets shared (Zoom in / Fit to screen, Share from there).
- **Screen stays on** while the app is open (screen wake lock); the phone releases it when you leave the app or lock the phone.
- **Export tab:** quick shares (meter and chem day-card images, CI list as text, daily report, chem report, spreadsheets) and a build-your-own export: tick what goes in (meter readings, meter totals, paper log numbers, checklist, boiler log, water chemistry, readings to check, procedure runs, CI list), pick the dates, then share as PNG, PDF or CSV.

## Keeping data safe
- Data is saved on the phone, and the app asks the phone to keep it (persistent storage).
- **Backup file:** More → Save backup file → Save to Files → iCloud Drive. Today shows a reminder when changes haven't been backed up. A backup only counts as saved after you confirm you saved the file.
- **Automatic snapshots** are taken on the phone about every 6 hours and before every restore. They protect against mistakes, but not against losing the phone.
- **PIN:** chosen in the app and stored only as a salted PBKDF2 hash, never in this repository. It locks the screen but does not encrypt the data.

## Code
Plain HTML, CSS and JavaScript modules with no build step and no dependencies. Each file handles one area:

| File | Purpose |
|---|---|
| `js/store.js` | state, saving, snapshots, backups, import of old v1 backups |
| `js/meters.js` | meter history, usage, and reading checks |
| `js/today.js` | checklist, meter entry, guided round |
| `js/history.js` | calendar, per-meter history, checks list |
| `js/boiler.js` | blow-off, boiler readings, fan |
| `js/procs.js` | procedures |
| `js/exports.js` | reports, Export tab, PDF/PNG/CSV |
| `js/settings.js` | More screen and settings |
| `js/plant.js` | plant map home screen |
| `js/ci.js` | CI wish list |
| `js/reference.js` | boiler terms glossary, Michigan rules |
| `js/pin.js` | PIN lock |
| `js/ui.js` | router and click handling |
| `sw.js` | offline cache |

**When you change a file:** bump `CACHE` in `sw.js` and `VERSION` in `js/store.js`.

**Test:** `node tests/smoke.js <backup.json> <screenshot-dir>` runs the whole app in an emulated iPhone. `node tests/features430.js [screenshot-dir]` checks the 4.30 features with made-up data (no backup needed). Both need Playwright.
