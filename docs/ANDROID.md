# Android app

The Android app is the web UI wrapped with Capacitor, plus a native foreground
service that owns the run so it keeps going with the screen locked. Runs are
tracked only there: in a plain browser everything else works, and Start says
that runs need the app.

## How it fits together

| Piece | Where | Job |
|---|---|---|
| Web UI | `index.html` (loads every script; the build copies what it loads), `script.js` (start-up, tabs), `run-screen.js`, `history-ui.js`, `tunein-ui.js`, `courses-ui.js`, `stats-ui.js`, `settings-ui.js`, … | Screens, map, charts. `util.js` has the shared helpers. |
| Storage | `run-store.js` | IndexedDB: runs, and every other record (course progress, plan, profile, weekly reports) through `getRecord` / `saveRecord`. |
| The run | `run-tracker.js` | Starts/pauses/stops the service, mirrors what it reports into `currentRun` (the one place run state lives), saves finished runs. |
| Bridge | `native-tracker.js` | The `RunTracker` plugin's calls, as `NativeTracker`. |
| Plugin | `android/.../tracking/RunTrackerPlugin.kt` | Capacitor plugin `RunTracker` (start, pause, resume, stop, getState, clear, speak, rate). |
| Service | `android/.../tracking/RunTrackerService.kt` | Foreground service: GPS, wake lock, notification (Pause/Finish; during a Tune-In run, the pace to aim for and yours), TTS, snapshot to disk every 10 s. |
| GPS filter | `GpsFilter` in `RunEngine.kt` | Constant-velocity Kalman filter in metres, using the receiver's Doppler speed and bearing; keeps jitter out of distance. |
| Tune-In | `coach.js`, `PaceCoach.kt` | Plans a run from your recent runs (`TuneInPlanner`, web) and coaches its paces live (`PaceCoach.kt`). |
| Backup and updates | `sync.js` | Supabase sync, JSON export/import, update check against GitHub Releases. See [CLOUD_SYNC.md](CLOUD_SYNC.md). |
| AR sensors | `android/.../tracking/ArSensors.kt` | Rotation-vector stream, magnetic declination and rear-camera optics for the AR ghost view. |
| Engine | `android/.../tracking/RunEngine.kt` | Pure Kotlin tracking logic (filtering, gaps, splits, guided segments, ghost race, GPS warnings). The only copy; unit tested. |

If the app is killed mid-run, the snapshot on disk comes back as an interrupted
run on the next launch. A run that finished while the app was closed (a guided
run completing, or Finish in the notification) is saved on the next launch.

## Build

Needs only Docker:

    docker/build-apk.sh

This runs the JS tests and Kotlin unit tests, then writes
`android/app/build/outputs/apk/debug/app-debug.apk`. Install it with
`adb install -r app-debug.apk`, or copy it to the phone and open it.
The version is `1.<commit count>`, so a build of a later commit always
installs over an earlier one.

The browser tests (`tests/screens/`: taps, Back, moving between screens, with a stand-in
for the service) run on GitHub before every release. On a laptop: `docker/test-screens.sh`,
which caps what they may use.

## Releases (no cable)

Every push to `main` builds the APK on GitHub (`.github/workflows/release.yml`)
and publishes it as a release (`v1.<commit count>`). You can also run it from
the **Actions** tab on any branch. The app checks for a newer release when it
opens (at most every 6 hours) and offers **Download** under **History → Cloud
backup**. Open the downloaded APK to install. The first time, Android asks you
to allow installs from your browser.

The release must be signed with the same key as the app on your phone, or
Android refuses the update (and uninstalling wipes your runs). One-time setup:

    base64 -w0 .android-user/debug.keystore

Copy the output into a repo secret named `DEBUG_KEYSTORE_B64` (**GitHub →
Settings → Secrets and variables → Actions → New repository secret**).

After changing web files, rebuild; `npm run sync` copies them into the Android project.

## Adding features

- UI or logic that only runs while the app is open: write it in the web files.
- Anything that must work with the screen locked (new voice cues, sensors,
  heart-rate straps): add it to `RunEngine`/`RunTrackerService` and expose
  it through `RunTrackerPlugin`.

## AR ghost view

During a ghost race, "See your ghost (AR)" opens the rear camera with the ghost
drawn where it would be (`ar-ghost.js`, geometry in `ar-math.js`).

- **Position:** the race is on distance, so the ghost is placed on *your* route:
  on your own GPS trail when it's behind; on the PB run's recorded route when
  it's ahead and you're on the same route (shifted by your offset from that
  route); otherwise straight ahead along your direction of travel. The chip at
  the bottom says which.
- **Direction:** Android's fused rotation vector, corrected from magnetic to
  true north with `GeomagneticField`. If the compass is off, point the camera
  the way you're running and tap **Align**.
- **Scale:** projected with the real lens focal length and sensor size from
  Camera2, so a ghost 20 m away is drawn at the size a person would be.
- In a browser it falls back to `deviceorientationabsolute` and a 66° lens guess.

## Run data

Besides `timeSeries` (a point every 100 m and every minute), each run stores
`track`: one entry per accepted GPS fix,
`[movingMs, distanceM, lat, lng, speedMps|null, bearingDeg|null]`, rounded by
`RunJson.trackPoint` (~110 KB per hour). A ghost race against a run with a track replays its exact path and
pacing; older runs fall back to the 100 m splits. Speed and bearing come from
the GPS receiver itself and give the AR view an instant direction of travel.

On the phone a run is split in two (`run-store.js`): `raw`, `track` and
`pathSegments` live in the `runDetails` store and everything else in `runs`, so
lists and stats don't load every run's GPS data. `getAllRuns()` gives summaries;
`getRunById()` gives the whole run. Each finished run's summary has `derived`
(its route signature and best efforts, from the full track), which never leaves
the phone. Without the track, a summary's `seriesForRun` uses the 100 m
`timeSeries`, which is what Tune-In plans and route leaderboards read.

Runs also store what they were doing, for the run detail page:

- `ghost`: the ghost raced, as a small spec (`{ type: "run", runId, targetM }`
  to replay a run, or `{ type: "pace", targetM, timeMs }` for a target time).
  `buildGhost` in `ghost-race.js` turns a spec into the ghost's series.
- `guided`: the course session (title and segments) for the workout report.
- `ratings`: effort check-ins from the old Tune-In course, `[[movingMs, rating 1-5], ...]`.
- `updatedAt`: when the record last changed on this phone, for cloud sync.
- `routeName`: the name you gave a route, on the route's oldest run, so it's
  backed up with the run.

Recorded during the run (web and service alike):

- `track` points carry altitude as a 7th value: `[..., speed, bearing, altitude]`.
- `raw`: every fix as delivered, accepted or not, before filtering:
  `[movingMs, lat, lng, accuracy, altitude, speed, bearing]`. Lets a better
  filter re-process old runs.
- `steps`: `[movingMs, steps since start]` every 5 s from the step counter
  (Android, needs the "Physical activity" permission). Cadence for the run
  details, and the pace coach says "quicker, lighter steps" instead of
  "a little quicker" when you're slow at under 160 steps/min.
- `pauses`: `[movingMs at the pause, ms paused]`, to line watch data up with moving time.
- `coachLog`: `[movingMs, text]`, everything spoken.
- `guidedMarks`: when each guided part began, then when the last one ended (moving ms),
  for sessions with parts by distance.
- `coachResults`: `{ eases, parts: [[segment index, target s/km, your s/km | null]] }` for Tune-In runs.

Asked of you:

- `feel`: Tired / Normal / Fresh, picked on the Run tab or the Tune-In card.
- `readiness`: `{ sleepMin, restingHr, baseline, suggested }` from Health Connect at the start.
- `rpe` (1-10) and `note`: the question on the run summary and run details.

Filled in afterwards by `enrich.js` (old runs too, 25 per app start):

- `elevation`: `{ points: [[distance m, elevation m], ...] every 100 m, gain, loss }`
  from the Copernicus 90 m terrain model via Open-Meteo. `RunAnalysis.flatMetres`
  turns it into hill-adjusted distance (Minetti's cost of running on a slope).
- `weather`: `{ tempC, feelsC, humidity, dewPointC, windKmh, windDirDeg, precipMm }`
  at the start (Open-Meteo forecast API for recent runs, its archive for older ones).
- `hr`: `{ samples: [[ms since startTime, bpm]], avg, max }` from Health Connect,
  whatever the watch app wrote there (Zepp Life does). Retried for 3 days,
  as watches sync late; `partial` marks one that stops over 90 s before the end,
  which is asked for again.

Tune-In uses these: each past run counts as if flat and cool, today's target is
set for your typical route and today's heat, and a Tune-In you hit with heart
rate above 92% of your max counts as too hard. The minimum Android version is 8.0,
which Health Connect needs.

## Courses with scripted and coached segments

Guided segments can carry `label` and `say` (their own name and spoken words;
Fun Run games and bursts) and `role` plus `pace` (s/km; Tune-In). `RunEngine.tickGuided` honours them; for paced segments the coach
(`PaceCoach.kt`) speaks the announcement.

A segment with `distanceM` ends once you've covered that many metres; its duration is then
only how long that should take, used on screen and when GPS is gone (a rep then ends by the
clock). 5K Ready's 400 m and 1 km reps and the plan's intervals work this way. The moment
you pass the distance is read off between the fixes either side of it, and the report uses
those times (`guidedMarks`): rep times, and the last session with the same reps.

Course sessions get your own paces when they start (`fitSession`): your 5K pace for
today's heat times the ranges the workout report judges by, spoken and on the screen.
Easy parts get a limit ("no quicker than"), harder ones a pace to aim for. Warm-ups,
cool-downs, recoveries and walks are never judged too slow, because walking them is fine.

**Tune-In** is not a course: the card on the Courses tab plans a run each
time from your last 10 runs (it needs 5). The main set averages a few percent
quicker than your usual pace, reached with pushes, surges, floats and
recoveries, and capped by your speed curve. The step grows after a
Tune-In run you hit and shrinks after one you missed (`run.guided.tuneIn`
keeps the plan). During the run, pace is checked every 40 s over the last minute
of the part, and "quicker" or "ease back" is only said when the part as a whole is
on that side of its target too (the pace on screen is the last 20 s). "Save a bit"
is said once a push at most, and never on the last. Two missed
parts in a row make the rest 4% gentler. Paces are capped by your speed curve: your second-best stretch of 2-45
minutes across recent runs (as if flat and cool; `RunAnalysis.speedCurve`), so a part is never asked to
go quicker than you've run for that long; with under 3 GPS runs, by your
predicted 5K. Every fifth Faster run is Intervals: 4-minute reps at the pace the curve gives for all the reps back to back
with 3-minute jogs (2-5 reps, 6 when you lengthen it); `tuneIn.reps` holds the
rep windows, the result is judged on them alone, and the step ignores it. The
watch's suggested feel is only ever Tired or Normal: Fresh is yours to pick.

**Adjust today.** The card's "Adjust today" changes the warm-up (3-15 min), main
set (10-60 min) and cool-down (0-10 min) for that day only (saved with the date
in `localStorage`, so tomorrow plans afresh). A longer main set eases the target
by Riegel's exponent; the run keeps `tuneIn.planned`, and missing a set you made
longer never shrinks the step. The card warns when the whole run would go more
than 10% past your longest run of the last 30 days (Frandsen 2025).

**Further** is the card's other mode: your usual pace (nudged in 5 s steps; the
nudge is kept) for a little more distance each time. About 6% more after a run
held to the end (main-stretch pace within 3%, last third within 3% of the first,
heart-rate drift under 5% when there is heart rate), the same again after one
that faded, 10% less after two; never planned more than 10% past your longest
run of the last 30 days. The main stretch is timed pieces of about 5 minutes
(`cruise`, so `PaceCoach.kt` checks the pace) whose `say` counts the distance
down. `tuneIn.mode` is `"further"`, with `anchorPace`, `targetM` and `plannedM`;
Faster's learning ignores these runs. Neither mode is part of the training plan.

**Kilometres.** Each kilometre is announced with its time and, on runs, against
your usual for that kilometre: "6:52. 8 seconds quicker than usual." The usual is
the median over your last 6 runs that got that far (3 at least), each counted as
if in today's heat (`RunAnalysis.usualKmSplits`, sent as `usualSplits`). Walks and
runs where the coach sets the pace leave it out; a ghost race compares with the
ghost instead, up to its finish line. Finishing under 200 m asks whether to keep it (`endRun`).

**Keep going.** When a guided run's last part ends, or you cross a ghost's finish
line, the run ends there. With "Ask if I want to keep going" on in Settings (off by
default, `KeepGoing` in `run-tracker.js`, sent as `keepGoing`), the service asks
first: 15 s (`RunEngine.OFFER_MS`, moving time) to tap Keep going in the app or the
notification and run on uncoached in the same run. Tracking carries on meanwhile;
with no answer (or Finish) the run is cut back to the moment the workout ended.
That finished run is already on disk while it asks (`RunJson.ended`), so being
killed then loses nothing. Tune-In results and the workout report only look at the
workout's own time, so the extra doesn't change them.

**Tones.** Before a kilometre announcement and at each guided segment change, a short
tone plays and the voice waits for it: rising for a harder part, falling for a
recovery or walk, two level notes for steady running, a tick at each kilometre.
`Tones.kt` has the rules (played by `TonePlayer` in the service, after
`Speaker.pause` has ducked the music; `TonesTest.kt`). No vibration. "Tones before
voice cues" in Settings turns them off (`tones.js` keeps the setting and plays a
sample); the run config carries it as `tones`.

## Ghost races, routes and run details

| Piece | Where |
|---|---|
| Analysis (pure, tested in `tests/`): splits, stops, pace colours, route matching, guided-run report | `analysis.js` |
| Ghost Race tab: PBs, target time, past runs, route leaderboards | `ghost-race.js` |
| Run detail page: pace map, splits, stops, replay vs the ghost, workout report | `run-detail.js` |

- **Routes** are matched by shape: same start and finish (within 150 m), similar
  length (within 12%), and 85% of each route within 40 m of the other, in the
  same order. Ranking uses each run's time over the shortest run's distance.
- **Spoken ghost updates** (every 250 m, at most every 30 s, never next to a
  km announcement, and at once on an overtake) run in `RunEngine.ghostCue`, so
  they work with the screen locked.
- **Workout targets** are pace ranges scaled from your 5K that day
  (`RunAnalysis.fiveKOnDay`: flat and cool, slowed for that run's heat once);
  see `segmentTarget`. `guidedReport` measures each part from 4 s after its cue
  to 4 s after the next, since you change pace a few seconds after a cue.
- **The training plan's paces and the fitness age** start from your 5K as if
  flat and cool (`RunAnalysis.fiveKFlat`: from the speed curve, else your best
  whole run), so heat and hills don't count against your fitness; the plan adds
  the day's heat on the day, once. Plans from before stored the 5K as run
  (no `p5Basis`), and their first pace suggestion offers to count it again.

## Walks and gym sessions

Both are records in the `runs` store with an `activity`, so history, sync, backup
and delete work as they do for runs. Anything about running (PBs, Tune-In, routes,
ghosts, the pace chart, weekly volume) skips records with an `activity`.

- `activity: "walk"`: an ordinary tracked run, with its own stats line.
- `activity: "strength"`: distance 0, with
  `exercises: [{ id, name, variation, level, levels, unit, sets: [{ weight, reps, target }] }]`
  (`unit: "s"` for timed holds, whose `reps` and `target` are seconds).
  `strength-plan.js` suggests each set. It's built for no equipment: most exercises are
  a ladder of harder variations, and hitting the top of the rep range moves you up one.
  Backpack rows and towel rows (a towel looped round the handles of a shut door) cover
  pulling without a bar; bed dips, pike push-ups, step-ups, hamstring curls on a towel
  and Copenhagen planks use what's in the house. The starter plan is three full-body
  workouts (A, B, C), each with a push, a pull, legs, back of the hips and core, taken
  in turn: the picker marks the one after your last as "Up next". Workouts saved before
  it get the plan added once (`upgradeRoutines`); untouched old starters are replaced.
  A and B open with hops (reps are foot contacts). On a ladder's last step reps stop at
  the top of the range and it asks for a backpack or a slow lowering instead, since
  more reps would train endurance, not strength. Foot core and the monthly calf test
  are short extras saved with `light: true`: they don't move the A/B/C turn or count
  as a strength day.
  In your plan's easier weeks (`TrainingPlan.strengthWeek`: the fourth week of a block,
  and the last week before a race and race week) workouts are a set fewer and nothing
  steps up. They're saved with `deload: true` and left out of progression, so the
  week after picks up from the last normal workout. Without a plan there are no easier weeks.

## Fun Run games

Fun Run segments can carry a `game` ("burst", "finish", "chase", "steps", with a
`chaser` for chases). `FunCoach.kt` in the service times bursts and the photo finish
against your earlier Fun Runs (`fun` in the run config, from `funRef`), runs the
chase gap, counts quick-feet steps, and queues vibrations. Bursts and the finish are
timed from 4 s after the cue starts (`GO_DELAY_MS`): you only get going around
"Go!", and on real runs speed held about 4 s past the walk cue, so a burst's
window moves 4 s later and its pace is said 4 s into the walk.
What it measured is saved as `funResults` on the run. Every week's third session is an
Agent Runner episode; `adaptFunRun` changes a session for heat, rain and dark, and
"Surprise me" (`mysteryFunRun`, course id `fun-mystery`) hides what's next.

## Your plan (a course)

`training-plan.js` works out what each day is for from the `training-plan` record
(run days, strength days, goal, optional race date); `today-ui.js` shows it as
"Your plan" at the top of the Courses tab, with the week as a strip. The Run tab
stays about tracking. Easy runs by effort, one harder session a week
(two at four or more runs), and a long run capped at 10% past your longest in the last
30 days; four-week blocks with an easier fourth week; a two-week taper before a race.
Intervals are reps of one distance (`repM`, else what takes you up to 4 and a half
minutes at 5K pace), as many as make the same work at any pace.
**Race day** (`raceDay`): with a race goal and date, the day's run is the race, a kilometre
at a time. The target is your goal time, or what the speed curve says you can hold that long
in today's heat. A course (one of your runs, or a GPX file, whose hills come from the same
terrain model) moves each kilometre's pace for an even effort. There's no countdown;
each kilometre says how you stand against the whole target, the coach never eases the
race's paces, and at the distance the run goes on until you stop it, since GPS and the
race rarely measure the same.
Tired, unwell ("Not feeling 100%"), fatigue in the weekly report, or back from a break
make today easier. Paces come from the predicted 5K stored on the plan and change only
when you accept the suggestion. Plan runs are guided sessions (`courseId: "plan"`)
whose segments carry their own spoken `say`, which `PaceCoach` reads instead of its
Tune-In phrases. One reminder alarm (`planReminder`, in `WeeklyReportReceiver`) always
points at the next planned session not yet done; the page resets it on every change.
Shoes (`shoes` record) give each run a `shoe`; run details can change it or export a GPX.
  Exercises with weights use kilos for rungs. Your workouts sync as the
  `strength-routines` record in the course progress store. `WorkoutService.kt` speaks
  rest timers and holds, so they carry on with the screen locked.

## When GPS drops or the app is killed

During a run the service says "GPS signal lost" after 30 s with no fix good
enough to count (60 s at the start), repeats it every 5 minutes, and says "GPS
is back" when it returns. Switching location off is announced at once. The run
screen and the notification show it too. (`gpsCue` in `RunEngine.kt`.)

If Android kills the app mid-run, the service's last snapshot (every 10 s, with
`engine` state) and the run's config (`active_run_config.json`) are still on
disk. Opening the app within 12 hours offers to carry on: `RunJson.restore`
rebuilds the engine, paused from the moment of the last save. The time away
counts as a pause, no distance is invented for it, and guided runs and ghost
races pick up where they were. Tap Resume when you're ready. Decline, and you
get the usual prompt to save or discard what was recorded.

## Weekly report

Every Monday at about 8:00 the app says last week's report is ready; a card on the
Run tab says the same, and past reports are listed under Stats. It's built when you
open it, because Health Connect only lets an app read while it's on screen, so the
notification itself carries no numbers. `weekly-report.js` has the rules and
`reports/Weekly running performance report.md` the research behind them. The alarm
is inexact, so Android may deliver it a little late. It's set again on every launch
and after it fires. A phone restart wipes alarms, so `WeeklyReportReceiver` keeps this one
and the plan reminder in preferences and sets them again at boot; one that came due while
the phone was off rings then if it still matters (`Reminders.kt`).
