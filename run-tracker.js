// run-tracker.js — The run in progress.
//
// The Android service (RunTrackerService.kt) owns a run: it tracks GPS, keeps the
// clock and speaks every cue, with the screen locked too. This page starts,
// pauses and stops it, mirrors what it reports into `currentRun` for the run
// screen (run-screen.js), and saves the finished run to IndexedDB. In a plain
// browser there's no service, so runs aren't tracked there (Start says so);
// everything else in the app still works.
//
// Only this file changes `currentRun`. Others read it.

const currentRun = {
    id: null,               // runId of the run in progress
    activity: null,         // null for a run, "walk" for a walk
    native: false,          // true while the service is driving it
    // Clock: moving time is (paused ? pausedAt : now) - startTime, kept in step with the service
    startTime: 0,
    pausedAt: 0,
    paused: false,
    distance: 0,            // metres
    estimatedDistance: 0,   // metres bridged in straight lines across GPS gaps
    speed: null,            // smoothed speed for "pace now": { mps, at }
    gpsMotion: null,        // the receiver's own speed and bearing, for the AR ghost: { speed, bearing, at }
    pathSegments: [],       // finished stretches of the route, [[lat, lng], …] each
    currentSegment: [],     // the stretch being drawn
    gapCoords: [],          // straight lines across GPS gaps
    // Saved with the run (see docs/ANDROID.md, "Run data")
    timeSeries: [], track: [], raw: [], steps: [], pauses: [], coachLog: [],
    coachResults: null,     // how each Tune-In part went
    funResults: null,       // how the Fun Run games went
    guidedMarks: null,      // when each part began, in sessions by distance
    offerMs: null,          // ms left to answer "Keep going?" once the workout or race is over
    guided: null,           // the course session / Tune-In / plan run being followed
    ghost: null,            // the ghost being raced
    usualSplits: null, // your usual time for each km, for "8 seconds quicker than usual"
};

// Set just before Start: a walk instead of a run, and "Just run" (no pace or distance on screen)
const nextStart = { activity: null, justRun: false };

const CONTINUE_WITHIN_MS = 12 * 3600000;

let autoSaveInterval = null;
let nativeResyncing = false;
let nativeFinishedRunId = null;
let lastLocalPauseToggle = 0;
// A guided run or race is being set up (weather, paces, the ghost): another tap mustn't start a second one
let settingUp = false;

// A fresh run: everything but what it follows (guided, ghost), which is set up before Start
function resetRun(activity) {
    Object.assign(currentRun, {
        activity, startTime: Date.now(), pausedAt: 0, paused: false,
        distance: 0, estimatedDistance: 0, speed: null, gpsMotion: null,
        pathSegments: [], currentSegment: [], gapCoords: [],
        timeSeries: [], track: [], raw: [], steps: [], pauses: [], coachLog: [],
        coachResults: null, funResults: null, guidedMarks: null, offerMs: null,
    });
}

function runElapsedMs() {
    return (currentRun.paused ? currentRun.pausedAt : Date.now()) - currentRun.startTime;
}

function isRunLive() {
    return document.getElementById("start").disabled;
}

// A workout's voice and a run's would talk over each other
function workoutInTheWay() {
    if (!Gym.active()) return false;
    alert("Finish your workout first. The Gym button takes you back to it.");
    return true;
}

// Runs need the Android app's service
function canTrack() {
    if (NativeTracker.available) return true;
    alert("Runs are tracked by the Android app. In a browser you can still look through your runs, stats and plans.");
    return false;
}

// Says something out loud: through the service on Android (it ducks music), else the browser
function speakText(text) {
    if (NativeTracker.available) { NativeTracker.speak(text); return; }
    if (!window.speechSynthesis) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    speechSynthesis.speak(utterance);
}

// ─── Start, pause, finish ────────────────────────────────────────────────────

function startRun() {
    const { activity, justRun } = nextStart;
    nextStart.activity = null;
    if (settingUp) return; // `justRun` is for the run being set up
    nextStart.justRun = false;
    if (isRunLive() || workoutInTheWay() || !canTrack()) return;
    document.getElementById("start").disabled = true;
    if (window.speechSynthesis) speechSynthesis.cancel();
    resetRun(activity);
    showNewRunScreen(justRun);

    // Your usual kilometres in today's heat (no waiting long for the weather)
    const weather = Promise.race([Enrich.todayWeather(), new Promise(res => setTimeout(() => res(null), 1500))]).catch(() => null);
    Promise.all([activity ? null : getAllRuns(), weather])
        .then(([runs, today]) => {
            currentRun.usualSplits = runs ? RunAnalysis.usualKmSplits(runs, Date.now(), today) : null;
            currentRun.id = Date.now();
            const { guided, ghost } = currentRun;
            return saveRun({
                runId: currentRun.id,
                activity: activity || undefined,
                startTime: currentRun.startTime,
                endTime: null,
                distance: 0,
                time: 0,
                pace: 0,
                timeSeries: [],
                // What this run was racing / following, for the run detail page
                ghost: ghost ? Object.assign({ label: ghost.label }, ghost.spec) : null,
                guided: guided ? {
                    courseId: guided.courseId, level: guided.level, sessionIndex: guided.sessionIndex,
                    title: guided.session.title, segments: guided.segments,
                    tuneIn: guided.session.tuneIn || undefined,
                    plan: guided.session.plan || undefined,
                    race: guided.session.race || undefined,
                } : null,
                // Which shoes, for their mileage (today-ui.js)
                shoe: Today.shoeFor(activity) || undefined,
                // How you felt going in, and what your watch said about last night (enrich.js)
                feel: todayFeel().feel || undefined,
                readiness: Enrich.readinessNow() || undefined,
            });
        })
        .then(() => {
            startClock();
            setRunButtons(true);
            currentRun.native = true;
            return startNativeRun();
        })
        .then(() => startAutoSave())
        .catch(error => {
            console.error("Error starting run:", error);
            if (currentRun.native) {
                alert(error && error.code === "PERMISSION_DENIED"
                    ? "Location permission denied. Please enable location access to track your run."
                    : "Could not start the run: " + (error && error.message || error));
                currentRun.native = false;
                forgetRun(currentRun.id);
                currentRun.id = null;
                endRun(Date.now());
                return;
            }
            document.getElementById("start").disabled = false;
            dropSetup();
            closeRunScreen();
            alert("Could not start the run: " + (error && error.message || error));
        });
}

// Whether something is in the way of a guided run or race (and says what)
function cannotSetUp(what) {
    if (settingUp) return true;
    if (isRunLive()) alert(`Stop your current run before starting ${what}.`);
    else if (!workoutInTheWay() && canTrack()) return false;
    nextStart.justRun = false;
    return true;
}

// Nothing to follow after all: the next plain run mustn't inherit it
function dropSetup() {
    settingUp = false;
    nextStart.justRun = false;
    currentRun.guided = null;
    currentRun.ghost = null;
}

function togglePause() {
    if (!currentRun.native) return;
    lastLocalPauseToggle = Date.now();
    if (!currentRun.paused) NativeTracker.pause(); else NativeTracker.resume();
    setPaused(!currentRun.paused);
}

// ─── Keep going after the workout or race ────────────────────────────────────

// The "Ask to keep going" setting (Settings), off unless you turn it on. Read at
// the start of each run; the service does the asking and the 15 s countdown.
const KeepGoing = {
    enabled() {
        try { return localStorage.getItem("keepGoing") === "on"; } catch (e) { return false; }
    },
    setEnabled(on) {
        try { localStorage.setItem("keepGoing", on ? "on" : "off"); } catch (e) { /* storage unavailable */ }
    },
};

function keepGoing() {
    if (!currentRun.native || currentRun.offerMs == null) return;
    NativeTracker.keepGoing().catch(err => console.error("Could not keep going:", err));
}

function setPaused(paused) {
    if (paused) {
        currentRun.pausedAt = Date.now();
        currentRun.paused = true;
        stopClock();
    } else {
        currentRun.startTime += Date.now() - currentRun.pausedAt;
        currentRun.paused = false;
        startClock();
    }
    renderPauseButton(paused);
    renderRunBar();
}

function stopRun() {
    if (!currentRun.native) { endRun(Date.now()); return; }
    document.getElementById("stop").disabled = true;
    NativeTracker.stop()
        .then(run => {
            if (run || !isRunLive()) return handleNativeFinished(run);
            // The service has nothing left of it: keep what's on the screen
            currentRun.native = false;
            return endRun(Date.now());
        })
        .catch(err => {
            console.error("Could not stop native run:", err);
            document.getElementById("stop").disabled = false;
        });
}

// Shorter than this when you finish, and the app asks whether to keep it
const SHORT_RUN_M = 200;

// Resets the run UI and saves the finished run (or throws away a false start you
// don't want). Resolves with false if it couldn't be saved.
function endRun(endTime) {
    stopClock();
    stopAutoSave();
    currentRun.paused = false;
    currentRun.speed = null;
    currentRun.offerMs = null;
    resetRunControls();
    currentRun.ghost = null;
    currentRun.guided = null;

    const distance = currentRun.distance;
    const runTime = (endTime - currentRun.startTime) / 1000;
    const pace = distance > 0 ? (runTime / (distance / 1000)) : 0;

    if (!currentRun.id) { closeRunScreen(); return Promise.resolve(); }
    // Under 200 m is nearly always a false start: ask before keeping it
    if (distance < SHORT_RUN_M) {
        const what = currentRun.activity === "walk" ? "walk" : "run";
        if (!confirm(`Only ${Math.round(distance)} m. Keep this ${what}? Cancel throws it away.`)) {
            return deleteRun(currentRun.id)
                .then(() => CloudSync.soon(), err => console.error("Couldn't discard the run:", err))
                .then(() => closeRunScreen());
        }
    }
    return getRunById(currentRun.id)
        .then(runData => {
            runData = runData || { runId: currentRun.id, startTime: currentRun.startTime, activity: currentRun.activity || undefined };
            runData.endTime = endTime;
            runData.distance = distance;
            runData.time = runTime;
            runData.pace = pace;
            runData.timeSeries = currentRun.timeSeries;
            runData.track = currentRun.track;
            runData.pathSegments = [...currentRun.pathSegments, currentRun.currentSegment];
            runData.estimatedDistance = currentRun.estimatedDistance;
            Object.assign(runData, extraRunData());
            return updateRun(runData).then(() => runData);
        })
        .then(runData => {
            displayRunSummary(runData);
            CloudSync.soon();
            Enrich.afterRun();
        }, error => {
            console.error("Error updating run:", error);
            alert(`Couldn't save this run: ${error && error.message || error}. It will be offered again next time you open the app.`);
            closeRunScreen();
            return false;
        })
        .catch(error => console.error("Error showing run:", error));
}

// The data for learning beyond distance and time (see docs/ANDROID.md, "Run data")
function extraRunData() {
    const r = currentRun;
    const out = { raw: r.raw, pauses: r.pauses, coachLog: r.coachLog };
    if (r.steps.length) out.steps = r.steps;
    if (r.coachResults) out.coachResults = r.coachResults;
    if (r.funResults) out.funResults = r.funResults;
    if (r.guidedMarks) out.guidedMarks = r.guidedMarks;
    return out;
}

// ─── Saving as it goes, and runs the app lost ────────────────────────────────

function startAutoSave() {
    stopAutoSave();
    autoSaveInterval = setInterval(() => {
        if (currentRun.id && !currentRun.paused) autoSaveRun();
    }, 30000);
}

function stopAutoSave() {
    if (autoSaveInterval) { clearInterval(autoSaveInterval); autoSaveInterval = null; }
}

function autoSaveRun() {
    if (!currentRun.id || !db) return;
    const r = currentRun;
    const elapsed = runElapsedMs() / 1000;
    saveLiveRun(r.id, Object.assign({
        distance: r.distance,
        time: elapsed,
        pace: r.distance > 0 ? (elapsed / (r.distance / 1000)) : 0,
        timeSeries: r.timeSeries,
        track: r.track,
        pathSegments: [...r.pathSegments, r.currentSegment],
        estimatedDistance: r.estimatedDistance,
    }, extraRunData())).catch(err => console.error("Autosave failed:", err));
}

function checkForInterruptedRun() {
    getAllRuns().then(runs => {
        const unfinished = runs.filter(r => r.endTime === null && r.runId !== currentRun.id);
        unfinished.filter(r => !(r.distance > 50)).forEach(r => forgetRun(r.runId));
        const found = unfinished.find(r => r.distance > 50);
        if (!found) return;
        const dist = (found.distance / 1000).toFixed(2);
        const time = formatDuration(found.time || 0);
        if (!confirm(`Found an interrupted ${found.activity === "walk" ? "walk" : "run"} (${dist} km, ${time}). Save it?`)) return forgetRun(found.runId);
        return getRunById(found.runId).then(run => {
            run.endTime = run.startTime + RunAnalysis.wallOffset(run, (run.time || 0) * 1000);
            if (run.distance > 0 && run.time > 0) run.pace = run.time / (run.distance / 1000);
            return updateRun(run).then(() => {
                displayRunSummary(run);
                CloudSync.soon();
            });
        });
    }).catch(err => {
        console.error("Interrupted run not saved:", err);
        alert(`Couldn't save the interrupted run: ${err && err.message || err}. It will be offered again next time you open the app.`);
    });
}

document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    // The service kept tracking while hidden; pull anything we missed
    if (currentRun.native) resyncNativeRun();
    if (map) setTimeout(() => map.invalidateSize(), 200);
});

// ─── Ghost races and guided runs ─────────────────────────────────────────────

// Starts a run against a ghost. `spec` says which ghost (see buildGhost in
// ghost-race.js): a past run, or an even pace to a target time.
function startGhostRaceMode(spec) {
    if (cannotSetUp("a ghost race")) return;
    settingUp = true;
    buildGhost(spec).then(ghost => {
        currentRun.ghost = {
            spec,
            label: ghost.label,
            targetM: ghost.targetM,
            // Dense when the ghost's run has a per-fix track: exact path and pacing
            ghostTimeSeries: ghost.series,
            ghostSplits: ghost.splits,
            ghostPace: ghost.pace,
            finished: false,
        };
        showGhostPanel(ghost.label, ghost.pace);
        settingUp = false;
        startRun();
    }).catch(err => {
        dropSetup();
        alert("Couldn't set up that ghost: " + (err && err.message || err));
    });
}

// A Fun Run's games compare against your earlier Fun Runs: { easyPace, bestBurst, lastBurst, bestFinish, bestSteps }
function funRef(runs, now = Date.now()) {
    const fun = runs.filter(r => r.endTime && r.funResults).sort((a, b) => a.startTime - b.startTime);
    const month = fun.filter(r => r.startTime >= now - 30 * 86400000);
    const bursts = (list) => list.flatMap(r => (r.funResults.bursts || []).map(b => b[1]));
    const last = fun.length ? bursts([fun[fun.length - 1]]) : [];
    const finishes = fun.map(r => r.funResults.finish).filter(x => x > 0);
    const steps = fun.flatMap(r => (r.funResults.steps || []).map(x => x[1]));
    const easy = runs.filter(r => r.endTime && !r.activity && !r.guided && r.distance >= 1500 && r.pace > 0)
        .sort((a, b) => b.startTime - a.startTime).slice(0, 10).map(r => r.pace).sort((a, b) => a - b);
    const min = (xs) => xs.length ? Math.min(...xs) : null;
    return {
        easyPace: easy.length ? easy[easy.length >> 1] : null,
        bestBurst: min(bursts(month)), lastBurst: last.length ? last[last.length - 1] : null,
        bestFinish: min(finishes), bestSteps: steps.length ? Math.max(...steps) : null,
    };
}

// A course session, a Tune-In run (courseId "tune-in") or a plan run ("plan"):
// the last two are planned on the spot, with no course to enroll in
function startGuidedSession(sess, courseId, levelKey, sessionIndex) {
    if (cannotSetUp("a guided run")) return;
    settingUp = true;
    fitForToday(sess, courseId).then(ready => {
        currentRun.guided = {
            courseId, level: levelKey, sessionIndex, session: ready,
            segments: ready.segments,
            // From the service: where you are, the Tune-In coach and the Fun Run chase
            currentSegmentIndex: -1, coachState: null, chase: null,
        };
        return enrolIfNew(courseId, levelKey).then(() => {
            showGuidedPanel(ready);
            settingUp = false;
            // The service counts down and runs the segments
            startRun();
        });
    }).catch(err => {
        dropSetup();
        alert("Couldn't start that session: " + (err && err.message || err));
    });
}

// Courses: at your own paces for today's heat. Fun Runs also suit the weather and
// hour, with your earlier games to beat. Tune-In and plan runs come ready made.
function fitForToday(sess, courseId) {
    const fun = isFunRun(sess.segments);
    if (!fun && !COURSES.some(c => c.id === courseId)) return Promise.resolve(sess);
    const weather = Promise.race([Enrich.todayWeather(), new Promise(r => setTimeout(() => r(null), 1500))]);
    return Promise.all([weather, getAllRuns()]).then(([w, runs]) => {
        const adapted = fun ? adaptFunRun(sess, w, new Date().getHours()) : { session: sess, notes: [] };
        const p5 = RunAnalysis.fiveKOnDay(runs, { startTime: Date.now(), weather: w });
        const ready = Object.assign({}, fitSession(adapted.session, p5), fun ? { fun: funRef(runs) } : {});
        if (adapted.notes.length) showToast(adapted.notes.join(" · "), 4000);
        return ready;
    }).catch(() => Object.assign({}, sess, fun ? { fun: {} } : {}));
}

// Auto-enroll if not on this course. A session from another level than the
// one you're enrolled at is a one-off: a second enrolment would never get ticked.
function enrolIfNew(courseId, levelKey) {
    if (!COURSES.some(c => c.id === courseId)) return Promise.resolve();
    return getCourseProgress(courseId).then(progress => {
        if (progress && progress.status === "active") return;
        return saveRecord({
            progressId: `${courseId}-${levelKey}-${Date.now()}`,
            courseId, level: levelKey,
            startDate: Date.now(),
            completedSessions: [],
            status: "active"
        });
    });
}

// ─── The Android service ─────────────────────────────────────────────────────

function startNativeRun() {
    const { guided, ghost } = currentRun;
    const meta = {
        activity: currentRun.activity,
        // Meta is in every snapshot the service writes to disk, so it carries the 100 m
        // splits only; attachNativeRun rebuilds the exact ghost.
        ghostRace: ghost ? Object.assign({}, ghost, { ghostTimeSeries: ghost.ghostSplits, ghostSplits: undefined }) : null,
        guided: guided ? {
            courseId: guided.courseId, level: guided.level, sessionIndex: guided.sessionIndex,
            // As it was made for today (paces, heat, plans), which COURSES can't give back
            session: guided.session,
        } : null,
    };
    return NativeTracker.start({
        runId: currentRun.id,
        usualSplits: currentRun.usualSplits && currentRun.usualSplits.length ? currentRun.usualSplits : null,
        ghost: ghost ? { targetM: ghost.targetM, timeSeries: ghost.ghostTimeSeries } : null,
        guided: guided ? guided.segments.map(s => ({
            type: s.type, durationSec: Math.round(s.duration * 60), intensity: s.intensity,
            label: s.label || null, say: s.say || null, role: s.role || null, pace: s.pace || null,
            game: s.game || null, chaser: s.chaser || null,
            distanceM: s.distanceM || null,
        })) : null,
        // Fun Runs: your earlier games, for the service's FunCoach to compare against
        fun: guided && guided.session.fun ? guided.session.fun : null,
        tones: RunTones.enabled(),
        keepGoing: !!(guided || ghost) && KeepGoing.enabled(),
        meta: JSON.stringify(meta),
    });
}

function parseNativeMeta(run) {
    try { return JSON.parse(run.meta || "{}") || {}; } catch (e) { return {}; }
}

// Called once at startup in the Android app, before checkForInterruptedRun().
function resumeNativeSession() {
    NativeTracker.onUpdate(handleNativeUpdate);
    askForBatteryExemptionOnce();
    return NativeTracker.getState().then(run => {
        if (!run) return;
        if (run.status === "running" || run.status === "paused") {
            attachNativeRun(run);
        } else if (run.status === "finished") {
            // Finished while the page was gone (guided run completed, or "Finish" in the notification)
            currentRun.native = true;
            currentRun.id = run.runId;
            return handleNativeFinished(run);
        } else if (run.status === "orphaned") {
            // The app was killed mid-run: carry on from where it stopped, or
            // store what we have so checkForInterruptedRun offers to keep it
            const keep = () => saveNativeSnapshot(run).then(() => NativeTracker.clear());
            if (!canContinue(run)) return keep();
            const km = (run.distance / 1000).toFixed(2);
            if (!confirm(`Your run was cut off at ${km} km. Carry on with it? It stays paused until you tap Resume. Cancel to finish or discard it instead.`)) return keep();
            return NativeTracker.continueRun().then(attachNativeRun).catch(err => {
                alert("Couldn't carry on with that run: " + (err && err.message || err));
                return keep();
            });
        }
    }).catch(err => console.error("Could not restore native run:", err));
}

// A snapshot from an older version can't be carried on, nor one left from long ago
function canContinue(run) {
    return !!(run.engine && run.savedAt) && Date.now() - run.savedAt < CONTINUE_WITHIN_MS;
}

function askForBatteryExemptionOnce() {
    let asked = false;
    try { asked = localStorage.getItem("batteryExemptionAsked") === "1"; } catch (e) { /* storage unavailable */ }
    if (asked) return;
    NativeTracker.isIgnoringBatteryOptimizations().then(ignoring => {
        try { localStorage.setItem("batteryExemptionAsked", "1"); } catch (e) { /* storage unavailable */ }
        if (ignoring) return;
        if (confirm("To keep tracking reliably with the screen locked, allow Run Tracker to run without battery restrictions on the next screen.")) {
            NativeTracker.requestBatteryExemption();
        }
    });
}

// Re-attach the UI to a run that is still in progress (app reopened, page reloaded).
function attachNativeRun(run) {
    currentRun.native = true;
    currentRun.id = run.runId;
    const meta = parseNativeMeta(run);
    currentRun.activity = meta.activity || null;
    if (meta.ghostRace) {
        const ghost = meta.ghostRace;
        // Runs started before ghost specs existed carried targetKm
        if (ghost.targetM == null) ghost.targetM = (ghost.targetKm || 0) * 1000;
        if (!ghost.label) ghost.label = RunAnalysis.formatDistance(ghost.targetM) + " PB";
        ghost.ghostSplits = ghost.ghostTimeSeries;
        currentRun.ghost = ghost;
        showGhostPanel(ghost.label, ghost.ghostPace);
        if (ghost.spec) {
            // Meta only carries the 100 m splits; rebuild the exact ghost
            buildGhost(ghost.spec).then(g => { if (currentRun.ghost === ghost) ghost.ghostTimeSeries = g.series; }).catch(() => {});
        }
    }
    if (meta.guided) {
        const course = COURSES.find(c => c.id === meta.guided.courseId);
        const sess = meta.guided.session || (course && course.levels[meta.guided.level].sessions[meta.guided.sessionIndex]);
        if (sess) {
            currentRun.guided = {
                courseId: meta.guided.courseId, level: meta.guided.level, sessionIndex: meta.guided.sessionIndex,
                session: sess, segments: sess.segments, currentSegmentIndex: -1, coachState: null, chase: null,
            };
            showGuidedPanel(sess);
        }
    }
    document.getElementById("start").disabled = true;
    setRunButtons(true);
    currentRun.paused = false;
    setRunScreenState("running");
    openRunScreen();
    applyNativeSnapshot(run);
    redrawPath();
    // The clock writes these, but it doesn't tick for a run that comes back paused
    const elapsed = run.elapsedMs / 1000;
    document.getElementById("time").textContent = formatDuration(elapsed);
    if (currentRun.distance > 0) document.getElementById("pace").textContent = formatPace(elapsed / (currentRun.distance / 1000));
    startClock();
    startAutoSave();
    if (run.status === "paused") setPaused(true);
    applyNativeSummary(run);
}

function handleNativeUpdate(s) {
    if (!currentRun.native || s.runId !== currentRun.id) return;
    if (s.status === "finished") {
        NativeTracker.getState().then(handleNativeFinished);
        return;
    }
    applyNativeSummary(s);
}

// Mirrors a per-fix/per-second summary from the service into the UI.
function applyNativeSummary(s) {
    const r = currentRun;
    // A pause/resume tapped in the notification shows up here; ignore the echo of our own taps.
    if (Date.now() - lastLocalPauseToggle > 1500) {
        if (s.status === "paused" && !r.paused) setPaused(true);
        else if (s.status === "running" && r.paused) setPaused(false);
    }
    syncNativeClock(s);
    r.distance = s.distance;
    r.estimatedDistance = s.estimatedDistance;
    if (s.motionAgeMs != null) r.gpsMotion = { speed: s.speed, bearing: s.bearing, at: Date.now() - s.motionAgeMs };
    r.speed = s.currentSpeedAgeMs != null ? { mps: s.currentSpeed, at: Date.now() - s.currentSpeedAgeMs } : null;
    updateGpsStatus(s.accuracy, !!s.gpsLost);
    document.getElementById("distance").textContent = (r.distance / 1000).toFixed(2);

    const localPoints = r.pathSegments.reduce((n, seg) => n + seg.length, 0) + r.currentSegment.length;
    const sameShape = s.segmentCount === r.pathSegments.length + 1 && s.gapCount === r.gapCoords.length;
    if (sameShape && s.pointCount === localPoints + 1 && s.lastPoint) {
        r.currentSegment.push(s.lastPoint);
        drawNewPoint(s.lastPoint);
    } else if (!sameShape || s.pointCount !== localPoints) {
        resyncNativeRun();
    }

    if (r.guided && s.guided) {
        r.guided.chase = s.chase || null;
        r.guided.coachState = s.coach || null;
        r.guided.currentSegmentIndex = s.guided.index;
        if (s.guided.index >= 0 && s.guided.index < r.guided.segments.length) {
            renderGuidedPanel(s.guided.remainingMs / 1000, s.guided.remainingM);
        }
        if (s.guided.completed) {
            // Running on (or being asked to): there's no workout left to show
            r.guided.currentSegmentIndex = -1;
            hideGuidedPanel();
        }
    }
    if (r.ghost) {
        r.ghost.won = s.ghostWon;
        updateGhostPanel();
    }
    r.offerMs = s.offerMs == null ? null : s.offerMs;
    renderKeepGoing();
    updateLockOverlay();
    renderRunBar();
}

function syncNativeClock(s) {
    if (s.status === "paused") {
        currentRun.pausedAt = Date.now();
        currentRun.startTime = currentRun.pausedAt - s.elapsedMs;
    } else {
        currentRun.startTime = Date.now() - s.elapsedMs;
    }
}

// Pulls the full path from the service (after missed updates, e.g. while hidden).
function resyncNativeRun() {
    if (nativeResyncing || !currentRun.native) return;
    nativeResyncing = true;
    NativeTracker.getState().then(run => {
        nativeResyncing = false;
        if (!run || run.runId !== currentRun.id || run.status === "orphaned") return;
        if (run.status === "finished") return handleNativeFinished(run);
        applyNativeSnapshot(run);
        redrawPath();
    }).catch(() => { nativeResyncing = false; });
}

function applyNativeSnapshot(run) {
    syncNativeClock(run);
    const segs = run.pathSegments && run.pathSegments.length ? run.pathSegments : [[]];
    Object.assign(currentRun, {
        distance: run.distance,
        estimatedDistance: run.estimatedDistance,
        timeSeries: run.timeSeries || [],
        track: run.track || [],
        raw: run.raw || [],
        steps: run.steps || [],
        pauses: run.pauses || [],
        coachLog: run.coachLog || [],
        coachResults: run.coachResults || null,
        funResults: run.funResults || null,
        guidedMarks: run.guidedMarks || null,
        pathSegments: segs.slice(0, -1),
        currentSegment: segs[segs.length - 1],
        gapCoords: run.gapCoords || [],
    });
}

// Saves a finished native run (stop button, notification, or guided run completing).
function handleNativeFinished(run) {
    if (!run || run.runId !== currentRun.id || nativeFinishedRunId === run.runId) return;
    nativeFinishedRunId = run.runId;
    applyNativeSnapshot(run);
    const meta = parseNativeMeta(run);
    // Finished while the page was gone: attachNativeRun never ran to set this
    currentRun.activity = meta.activity || null;
    const guidedDone = run.guided && run.guided.completed && meta.guided
        ? completeCourseSession(meta.guided.courseId, meta.guided.level, meta.guided.sessionIndex)
            .catch(err => console.error("Course session not ticked:", err)) // never at the cost of the run
        : Promise.resolve();
    return guidedDone.then(() => {
        currentRun.paused = false;
        currentRun.startTime = run.endTime - run.elapsedMs;
        currentRun.native = false;
        return endRun(run.endTime);
    }).then(saved => {
        // Not saved: the service's copy is all there is, for the next launch to try again
        if (saved !== false) return NativeTracker.clear();
    });
}

// Writes an unfinished snapshot into IndexedDB (endTime stays null).
function saveNativeSnapshot(run) {
    const time = run.elapsedMs / 1000;
    return getRunById(run.runId).then(existing => updateRun(Object.assign(existing || { runId: run.runId, startTime: run.startTime, activity: parseNativeMeta(run).activity || undefined }, {
        endTime: null,
        distance: run.distance,
        time: time,
        pace: run.distance > 0 ? time / (run.distance / 1000) : 0,
        timeSeries: run.timeSeries || [],
        track: run.track || [],
        pathSegments: run.pathSegments || [],
        estimatedDistance: run.estimatedDistance,
        raw: run.raw || [],
        steps: run.steps || undefined,
        pauses: run.pauses || [],
        coachLog: run.coachLog || [],
        coachResults: run.coachResults || undefined,
        funResults: run.funResults || undefined,
        guidedMarks: run.guidedMarks || undefined,
    })));
}
