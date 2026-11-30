// native-tracker.js — Android integration.
//
// In the Android app (Capacitor), a run is owned by a native foreground service
// (RunTrackerService.kt) that keeps GPS, the clock and voice cues going with the
// screen locked. This page becomes a viewer: it starts/pauses/stops the service,
// mirrors its state into script.js's globals so the existing UI keeps working,
// and saves the finished run to IndexedDB. In a normal browser NativeTracker
// is unavailable and script.js uses its own web tracking.

const NativeTracker = (() => {
    const cap = window.Capacitor;
    const available = !!(cap && cap.isNativePlatform && cap.isNativePlatform() &&
        (cap.PluginHeaders || []).some(p => p.name === "RunTracker"));
    const call = (method, options = {}) => cap.nativePromise("RunTracker", method, options);
    return {
        available,
        start: (config) => call("start", config),
        pause: () => call("pause"),
        resume: () => call("resume"),
        stop: () => call("stop").then(r => r.run || null),
        getState: () => call("getState").then(r => r.run || null),
        clear: () => call("clear"),
        speak: (text) => call("speak", { text }),
        // Carries on with a run the app lost; resolves with its snapshot, paused
        continueRun: () => call("resumeInterrupted").then(r => r.run),
        // Backups and updates (sync.js): a file written a piece at a time, as
        // the whole history wouldn't fit in one message. Finish resolves with where it went.
        fileStart: (name) => call("fileStart", { name }),
        fileAppend: (text) => call("fileAppend", { text }),
        fileFinish: () => call("fileFinish").then(r => r.location),
        fileCancel: () => call("fileCancel"),
        openUrl: (url) => call("openUrl", { url }),
        appInfo: () => call("appInfo"),
        // Watch data through Health Connect (enrich.js)
        healthStatus: () => call("healthStatus"),
        healthRequest: () => call("healthRequest"),
        healthHeartRate: (start, end) => call("healthHeartRate", { start, end }).then(r => r.hr || []),
        healthDaily: (start, end) => call("healthDaily", { start, end }),
        isIgnoringBatteryOptimizations: () => call("isIgnoringBatteryOptimizations").then(r => r.value),
        requestBatteryExemption: () => call("requestBatteryExemption"),
        onUpdate: (cb) => cap.addListener("RunTracker", "update", cb),
        // Gym voice (strength.js): cues are [{ inMs, text }], replacing any still to come
        workoutStart: (title) => call("workoutStart", { title }),
        workoutCues: (cues, label) => call("workoutCues", { cues, label }),
        workoutStop: () => call("workoutStop"),
        // The Monday notification (weekly-report-ui.js)
        reportReminder: (at) => call("reportReminder", { at }),
        reportReminderOff: () => call("reportReminderOff"),
        // The plan-day reminder (today-ui.js)
        planReminder: (at, title, text) => call("planReminder", { at, title, text }),
        planReminderOff: () => call("planReminderOff"),
        // AR ghost view (ar-ghost.js)
        startOrientation: () => call("startOrientation"),
        stopOrientation: () => call("stopOrientation"),
        onOrientation: (cb) => cap.addListener("RunTracker", "orientation", cb),
        getArInfo: (options) => call("getArInfo", options),
    };
})();

// True while the current run is driven by the native service.
let nativeRun = false;
let nativeResyncing = false;
let nativeFinishedRunId = null;
let lastLocalPauseToggle = 0;
const CONTINUE_WITHIN_MS = 12 * 3600000;

function startNativeRun() {
    const meta = {
        activity: currentActivity,
        // Meta is in every snapshot the service writes to disk, so it carries the 100 m
        // splits only; attachNativeRun reloads the full track from IndexedDB.
        ghostRace: ghostRace ? Object.assign({}, ghostRace, { ghostTimeSeries: ghostRace.ghostSplits, ghostSplits: undefined, cue: undefined }) : null,
        guided: guidedRun ? {
            courseId: guidedRun.courseId, level: guidedRun.level, sessionIndex: guidedRun.sessionIndex,
            // A Tune-In run is planned on the spot, so it isn't in COURSES to look up again
            session: COURSES.some(c => c.id === guidedRun.courseId) ? undefined : guidedRun.session,
        } : null,
    };
    return NativeTracker.start({
        runId: currentRunId,
        previousTimeSeries: window.previousRunTimeSeries || null,
        ghost: ghostRace ? { targetM: ghostRace.targetM, timeSeries: ghostRace.ghostTimeSeries } : null,
        guided: guidedRun ? guidedRun.segments.map(s => ({
            type: s.type, durationSec: Math.round(s.duration * 60), intensity: s.intensity,
            label: s.label || null, say: s.say || null, role: s.role || null, pace: s.pace || null,
            game: s.game || null, chaser: s.chaser || null,
        })) : null,
        // Fun Runs: your earlier games, for the service's FunCoach to compare against
        fun: guidedRun && guidedRun.session.fun ? guidedRun.session.fun : null,
        tones: RunTones.enabled(),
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
            nativeRun = true;
            currentRunId = run.runId;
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
    nativeRun = true;
    currentRunId = run.runId;
    const meta = parseNativeMeta(run);
    currentActivity = meta.activity || null;
    if (meta.ghostRace) {
        ghostRace = meta.ghostRace;
        // Runs started before ghost specs existed carried targetKm
        if (ghostRace.targetM == null) ghostRace.targetM = (ghostRace.targetKm || 0) * 1000;
        if (!ghostRace.label) ghostRace.label = RunAnalysis.formatDistance(ghostRace.targetM) + " PB";
        ghostRace.ghostSplits = ghostRace.ghostTimeSeries;
        ghostRace.cue = {}; // the service speaks the ghost updates
        showGhostPanel(ghostRace.label, ghostRace.ghostPace);
        if (ghostRace.spec) {
            // Meta only carries the 100 m splits; rebuild the exact ghost
            const race = ghostRace;
            buildGhost(race.spec).then(g => { if (ghostRace === race) race.ghostTimeSeries = g.series; }).catch(() => {});
        }
    }
    if (meta.guided) {
        const course = COURSES.find(c => c.id === meta.guided.courseId);
        const sess = meta.guided.session || (course && course.levels[meta.guided.level].sessions[meta.guided.sessionIndex]);
        if (sess) {
            guidedRun = {
                courseId: meta.guided.courseId, level: meta.guided.level, sessionIndex: meta.guided.sessionIndex,
                session: sess, segments: sess.segments, currentSegmentIndex: -1
            };
            showGuidedPanel(sess);
        }
    }
    document.getElementById("start").disabled = true;
    document.getElementById("pause").disabled = false;
    document.getElementById("stop").disabled = false;
    document.getElementById("lock-screen").disabled = false;
    isPaused = false;
    setRunScreenState("running");
    openRunScreen();
    applyNativeSnapshot(run);
    redrawPath();
    // The timer writes these, but it doesn't tick for a run that comes back paused
    const elapsed = run.elapsedMs / 1000;
    document.getElementById("time").textContent = formatDuration(elapsed);
    if (totalDistance > 0) document.getElementById("pace").textContent = formatPace(elapsed / (totalDistance / 1000));
    updateTimer();
    startAutoSave();
    if (run.status === "paused") setPausedUI(true);
    applyNativeSummary(run);
}

function handleNativeUpdate(s) {
    if (!nativeRun || s.runId !== currentRunId) return;
    if (s.status === "finished") {
        NativeTracker.getState().then(handleNativeFinished);
        return;
    }
    applyNativeSummary(s);
}

// Mirrors a per-fix/per-second summary from the service into the UI.
function applyNativeSummary(s) {
    // A pause/resume tapped in the notification shows up here; ignore the echo of our own taps.
    if (Date.now() - lastLocalPauseToggle > 1500) {
        if (s.status === "paused" && !isPaused) setPausedUI(true);
        else if (s.status === "running" && isPaused) setPausedUI(false);
    }
    syncNativeClock(s);
    totalDistance = s.distance;
    estimatedDistance = s.estimatedDistance;
    if (s.motionAgeMs != null) lastGpsMotion = { speed: s.speed, bearing: s.bearing, at: Date.now() - s.motionAgeMs };
    currentSpeed = s.currentSpeedAgeMs != null ? { mps: s.currentSpeed, at: Date.now() - s.currentSpeedAgeMs } : null;
    updateGpsStatus(s.accuracy, !!s.gpsLost);
    document.getElementById("distance").textContent = (totalDistance / 1000).toFixed(2);

    const localPoints = pathSegments.reduce((n, seg) => n + seg.length, 0) + currentSegment.length;
    const sameShape = s.segmentCount === pathSegments.length + 1 && s.gapCount === gapCoords.length;
    if (sameShape && s.pointCount === localPoints + 1 && s.lastPoint) {
        currentSegment.push(s.lastPoint);
        pathLine.setLatLngs([...pathSegments, currentSegment]);
        userMarker.setLatLng(s.lastPoint);
        map.setView(s.lastPoint);
    } else if (!sameShape || s.pointCount !== localPoints) {
        resyncNativeRun();
    }

    if (guidedRun && s.guided) {
        guidedRun.chase = s.chase || null;
        guidedRun.coachState = s.coach || null;
        guidedRun.currentSegmentIndex = s.guided.index;
        if (s.guided.index >= 0 && s.guided.index < guidedRun.segments.length) {
            renderGuidedPanel(s.guided.remainingMs / 1000);
        }
    }
    if (ghostRace) updateGhostPanel();
    updateLockOverlay();
    renderRunBar();
}

function syncNativeClock(s) {
    if (s.status === "paused") {
        pausedTime = Date.now();
        startTime = pausedTime - s.elapsedMs;
    } else {
        startTime = Date.now() - s.elapsedMs;
    }
}

// Pulls the full path from the service (after missed updates, e.g. while hidden).
function resyncNativeRun() {
    if (nativeResyncing || !nativeRun) return;
    nativeResyncing = true;
    NativeTracker.getState().then(run => {
        nativeResyncing = false;
        if (!run || run.runId !== currentRunId || run.status === "orphaned") return;
        if (run.status === "finished") return handleNativeFinished(run);
        applyNativeSnapshot(run);
        redrawPath();
    }).catch(() => { nativeResyncing = false; });
}

function applyNativeSnapshot(run) {
    syncNativeClock(run);
    totalDistance = run.distance;
    estimatedDistance = run.estimatedDistance;
    timeSeriesData = run.timeSeries || [];
    trackData = run.track || [];
    rawData = run.raw || [];
    stepData = run.steps || [];
    pauseData = run.pauses || [];
    coachLog = run.coachLog || [];
    coachResults = run.coachResults || null;
    funResults = run.funResults || null;
    const segs = run.pathSegments && run.pathSegments.length ? run.pathSegments : [[]];
    pathSegments = segs.slice(0, -1);
    currentSegment = segs[segs.length - 1];
    gapCoords = run.gapCoords || [];
}

function redrawPath() {
    pathLine.setLatLngs([...pathSegments, currentSegment]);
    gapLine.setLatLngs(gapCoords);
    const last = currentSegment[currentSegment.length - 1];
    if (last) {
        userMarker.setLatLng(last);
        map.setView(last, Math.max(map.getZoom(), 15));
    }
    document.getElementById("distance").textContent = (totalDistance / 1000).toFixed(2);
}

function nativePauseToggle() {
    lastLocalPauseToggle = Date.now();
    if (!isPaused) {
        NativeTracker.pause();
        setPausedUI(true);
    } else {
        NativeTracker.resume();
        setPausedUI(false);
    }
}

function setPausedUI(paused) {
    if (paused) {
        clearInterval(timerInterval);
        pausedTime = Date.now();
        isPaused = true;
    } else {
        startTime += (Date.now() - pausedTime);
        updateTimer();
        isPaused = false;
    }
    renderPauseButton(paused);
    renderRunBar();
}

function nativeStop() {
    document.getElementById("stop").disabled = true;
    NativeTracker.stop()
        .then(handleNativeFinished)
        .catch(err => {
            console.error("Could not stop native run:", err);
            document.getElementById("stop").disabled = false;
        });
}

// Saves a finished native run (stop button, notification, or guided run completing).
function handleNativeFinished(run) {
    if (!run || run.runId !== currentRunId || nativeFinishedRunId === run.runId) return;
    nativeFinishedRunId = run.runId;
    applyNativeSnapshot(run);
    const meta = parseNativeMeta(run);
    // Finished while the page was gone: attachNativeRun never ran to set this
    currentActivity = meta.activity || null;
    const guidedDone = run.guided && run.guided.completed && meta.guided
        ? markGuidedSessionComplete(meta.guided.courseId, meta.guided.level, meta.guided.sessionIndex)
        : Promise.resolve();
    return guidedDone.then(() => {
        isPaused = false;
        startTime = run.endTime - run.elapsedMs;
        nativeRun = false;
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
    })));
}
