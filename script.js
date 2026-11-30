let map, userMarker, pathLine;
let watchId;
let totalDistance = 0;
let prevPosition = null;
let nextMilestone = 1000;
let startTime, lastMilestoneTime;
let pathSegments = [];
let currentSegment = [];
let gapCoords = [];
let timerInterval;
let elapsedTime = 0;
let isPaused = false;
let pausedTime = 0;

let gpsFilter = null;
let gpsWatch = null;
// Smoothed speed from the GPS filter, for the live pace readout: { mps, at }
let currentSpeed = null;
let lastFixTime = null;

let currentRunId = null;
let timeSeriesData = [];
let lastTimeSeriesDistance = 0;
let timeSeriesInterval = 100;
let guidedRun = null;
let ghostRace = null;

let wakeLockSentinel = null;
let bgAudioCtx = null;
let gapLine = null;
let autoSaveInterval = null;
let ghostMarker = null;
let lastTimeSeriesTime = 0;
let lastRawFixTime = null;
let estimatedDistance = 0;
let hiddenDuringRunMs = 0;
// One entry per accepted GPS fix: [moving ms, metres, lat, lng, speed m/s|null, bearing °|null]
let trackData = [];
// Latest speed/bearing reported by the GPS receiver itself (Doppler), for the AR ghost view
let lastGpsMotion = null;
// Every fix as delivered, accepted or not: [moving ms, lat, lng, accuracy, altitude, speed, bearing]
let rawData = [];
let lastAltitude = null;
// Step counter samples [moving ms, steps since start] (Android only), and pauses [moving ms at pause, ms paused]
let stepData = [];
let pauseData = [];
// Everything said during the run, [moving ms, text], and how each Tune-In part went
let coachLog = [];
let coachResults = null;
// How the Fun Run games went (FunCoach), saved with the run
let funResults = null;
// Set just before Start to make this a "walk": same tracking, kept out of your running numbers
let nextActivity = null;
// What the one in progress is: null for a run
let currentActivity = null;
// Set just before Start to hide pace and distance on the run screen ("Just run")
let nextJustRun = false;

// ─── Course Progress DB ────────────────────────────────────────────────────────

function saveCourseProgress(data) {
    data.updatedAt = Date.now();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(["courseProgress"], "readwrite");
        const store = tx.objectStore("courseProgress");
        const req = store.put(data);
        req.onsuccess = () => resolve(req.result);
        req.onerror = (e) => reject(e.target.error);
    });
}

function getActiveCourses() {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(["courseProgress"], "readonly");
        const store = tx.objectStore("courseProgress");
        const index = store.index("status");
        const req = index.getAll("active");
        req.onsuccess = () => resolve(req.result.filter(p => COURSES.some(c => c.id === p.courseId)));
        req.onerror = (e) => reject(e.target.error);
    });
}

function getCourseProgress(courseId) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(["courseProgress"], "readonly");
        const store = tx.objectStore("courseProgress");
        const index = store.index("courseId");
        const req = index.getAll(courseId);
        req.onsuccess = () => {
            // The enrolment that's going, else the last one you finished, so a
            // finished course still shows its ticks instead of looking unstarted
            const active = req.result.find(p => p.status === "active");
            const finished = req.result.filter(p => p.status === "completed").sort((a, b) => b.startDate - a.startDate)[0];
            resolve(active || finished || null);
        };
        req.onerror = (e) => reject(e.target.error);
    });
}

// Turns the run screen into the finished run's summary.
function displayRunSummary(run) {
    runScreen().classList.remove("just-run");
    document.getElementById("distance").textContent = (run.distance / 1000).toFixed(2);
    document.getElementById("time").textContent = formatDuration(run.time);
    document.getElementById("pace").textContent = run.distance > 0 ? formatPace(run.pace) : "--:--";
    const summaryElement = document.getElementById("rs-summary");
    summaryElement.innerHTML = `
        <div class="rs-summary-title">${run.activity === "walk" ? "Walk" : "Run"} complete · ${formatRunDate(run.startTime)}</div>
        ${run.estimatedDistance > 50 ? `<p class="summary-note">${(run.estimatedDistance / 1000).toFixed(2)} km was estimated in straight lines across GPS gaps (screen off or app in background), so the real distance is probably a little higher.</p>` : ""}
        <p class="summary-extra"></p>
        ${RunDetail.rpeHtml(run)}`;
    RunDetail.bindRpe(summaryElement);
    summaryRunId = run.runId;
    setRunScreenState("finished");
    openRunScreen();
    // Show the whole route
    const points = (run.pathSegments || []).flat().filter(p => p && p.length === 2);
    if (points.length > 1) {
        pathLine.setLatLngs(run.pathSegments.filter(seg => seg.length));
        setTimeout(() => map.fitBounds(L.latLngBounds(points), { padding: [24, 24], maxZoom: 17 }), 100);
    }
    renderHomeRecent();

    // Route ranking and workout result, once the other runs are loaded
    getAllRuns().then(all => {
        const runs = all.filter(r => r.endTime);
        const lines = [];
        // Coming back after a break is the hard part (Milkman 2021): say so
        if (TrainingPlan.comeback(runs, run.startTime)) lines.push("👋 Welcome back. That's the hardest one done.");
        const shoe = Today.shoeNote(run, runs);
        if (shoe) lines.push(escapeHtml(shoe));
        const r = routeFor(findRoutes(runs), run.runId);
        if (r) {
            const n = r.route.ranked.entries.length;
            lines.push(r.rank === 1
                ? `🥇 Fastest of ${n} runs on ${escapeHtml(r.route.name)}!`
                : `${ordinal(r.rank)} of ${n} on ${escapeHtml(r.route.name)} (best ${formatTime(Math.round(r.route.ranked.entries[0].timeMs / 1000))})`);
        }
        if (run.guided) {
            const rep = RunAnalysis.guidedReport(run, run.guided, RunAnalysis.fiveKPace(runs, run.startTime));
            if (rep && rep.judged) lines.push(`Workout: ${rep.onTarget} of ${rep.judged} segments on target.`);
        }
        const tune = TuneInPlanner.result(run);
        if (tune && tune.pace) {
            const verdict = tune.ratio <= 1.01 ? "nailed it 🎯" : tune.ratio <= 1.04 ? "close" : "a tough one; next time adjusts";
            lines.push(`Tune-In main set: ${formatPace(tune.pace)} /km vs target ${formatPace(tune.target)} · ${verdict}${tune.finished ? "" : " (ended early)"}.`);
        }
        summaryElement.querySelector(".summary-extra").innerHTML = lines.join("<br>");
        Today.render();
    }).catch(() => {});
}

// ─── Init ──────────────────────────────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", () => {
    initDB()
        .then(() => {
            initMap();
            initTabs();
            renderCourseGrid();
            renderTuneInCard();
            return NativeTracker.available ? resumeNativeSession() : null;
        })
        .then(() => {
            checkForInterruptedRun();
            migrateRouteNames().catch(err => console.warn("Route names not moved:", err));
            if (!isRunLive()) Gym.init();
            WeekReport.init();
            Today.init();
            renderHomeRecent();
            renderFeelPicker();
            updateHomeGpsWatch();
        })
        .catch(error => {
            console.error("Failed to initialize database:", error);
            // Otherwise this looks like a phone with no runs on it
            if (!db) alert("Couldn't open your run history. Nothing has been deleted. Close the app and open it again.");
        });
});

function initMap() {
    map = L.map("map").setView([0, 0], 2);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
    }).addTo(map);
    userMarker = L.marker([0, 0]).addTo(map);
    pathLine = L.polyline([], { color: "red", weight: 4 }).addTo(map);
    gapLine = L.polyline([], { color: "#999", weight: 2, dashArray: "8,8", opacity: 0.5 }).addTo(map);
    setTimeout(() => map.invalidateSize(), 500);
    // The map moves between the Run tab and the run screen, which size it differently
    if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize()).observe(document.getElementById("map"));
    navigator.geolocation.getCurrentPosition(
        (position) => {
            const { latitude, longitude } = position.coords;
            map.setView([latitude, longitude], 15);
            userMarker.setLatLng([latitude, longitude]);
        },
        (error) => console.warn("Could not get initial position:", error.message),
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

// ─── Tab Switching ─────────────────────────────────────────────────────────────

function initTabs() {
    document.querySelectorAll(".tab").forEach(tab => {
        tab.addEventListener("click", () => {
            document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
            document.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
            tab.classList.add("active");
            document.getElementById("tab-" + tab.dataset.tab).classList.add("active");

            if (tab.dataset.tab === "stats" && typeof renderStats === "function") {
                renderStats();
            }
            if (tab.dataset.tab === "ghost" && typeof renderGhostRaceTab === "function") {
                renderGhostRaceTab();
            }
            if (tab.dataset.tab === "courses") {
                refreshActiveBanner();
                renderTuneInCard();
                Today.render();
            }
            if (tab.dataset.tab === "history") {
                renderHistory();
            }
            if (tab.dataset.tab === "track") {
                setTimeout(() => map.invalidateSize(), 100);
                renderHomeRecent();
                renderFeelPicker();
                WeekReport.renderCards();
            }
            updateHomeGpsWatch();
        });
    });
}

function showTab(name) {
    const tab = document.querySelector(`.tab[data-tab="${name}"]`);
    if (tab && !tab.classList.contains("active")) tab.click();
}

// ─── Run Tracking (start/pause/stop) ──────────────────────────────────────────

// A workout's voice and a run's would talk over each other
function workoutInTheWay() {
    if (!Gym.active()) return false;
    alert("Finish your workout first. The Gym button takes you back to it.");
    return true;
}

document.getElementById("start").addEventListener("click", () => {
    const activity = nextActivity;
    nextActivity = null;
    const justRun = nextJustRun;
    nextJustRun = false;
    if (workoutInTheWay()) return;
    runScreen().classList.toggle("just-run", justRun);
    document.getElementById("start").disabled = true;
    currentActivity = activity;
    if (window.speechSynthesis) speechSynthesis.cancel();
    totalDistance = 0;
    estimatedDistance = 0;
    hiddenDuringRunMs = 0;
    prevPosition = null;
    nextMilestone = 1000;
    startTime = Date.now();
    lastMilestoneTime = startTime;
    pathSegments = [];
    currentSegment = [];
    gapCoords = [];
    elapsedTime = 0;
    timeSeriesData = [];
    trackData = [];
    rawData = [];
    lastAltitude = null;
    stepData = [];
    pauseData = [];
    coachLog = [];
    coachResults = null;
    funResults = null;
    lastGpsMotion = null;
    currentSpeed = null;
    lastTimeSeriesDistance = 0;
    lastTimeSeriesTime = 0;

    document.getElementById("distance").textContent = "0.00";
    document.getElementById("time").textContent = "0:00";
    document.getElementById("pace").textContent = "--:--";
    renderCurrentPace();
    document.getElementById("rs-summary").innerHTML = "";
    setRunScreenState("running");
    openRunScreen();
    updateHomeGpsWatch();

    if (pathLine) pathLine.setLatLngs([]);
    if (gapLine) gapLine.setLatLngs([]);
    if (ghostMarker) { map.removeLayer(ghostMarker); ghostMarker = null; }

    getLatestRun()
        .then(previousRun => {
            window.previousRunTimeSeries = previousRun && !activity ? previousRun.timeSeries : null;
            currentRunId = Date.now();
            return saveRun({
                runId: currentRunId,
                activity: activity || undefined,
                startTime: startTime,
                endTime: null,
                distance: 0,
                time: 0,
                pace: 0,
                timeSeries: [],
                // What this run was racing / following, for the run detail page
                ghost: ghostRace ? Object.assign({ label: ghostRace.label }, ghostRace.spec) : null,
                guided: guidedRun ? {
                    courseId: guidedRun.courseId, level: guidedRun.level, sessionIndex: guidedRun.sessionIndex,
                    title: guidedRun.session.title, segments: guidedRun.segments,
                    tuneIn: guidedRun.session.tuneIn || undefined,
                    plan: guidedRun.session.plan || undefined,
                } : null,
                // Which shoes, for their mileage (today-ui.js)
                shoe: Today.shoeFor(activity) || undefined,
                // How you felt going in, and what your watch said about last night (enrich.js)
                feel: todayFeel().feel || undefined,
                readiness: Enrich.readinessNow() || undefined,
            });
        })
        .then(() => {
            clearInterval(timerInterval);
            updateTimer();
            isPaused = false;
            pausedTime = 0;
            gpsFilter = null;
            lastFixTime = null;
            document.getElementById("pause").disabled = false;
            document.getElementById("start").disabled = true;
            document.getElementById("stop").disabled = false;
            document.getElementById("lock-screen").disabled = false;
            if (NativeTracker.available) {
                // The Android service tracks GPS and speaks cues even with the screen locked
                nativeRun = true;
                return startNativeRun();
            }
            requestWakeLock();
            startBackgroundAudio();
            gpsWatch = new GpsWatch(Date.now());
            watchId = startTracking();
        })
        .then(() => startAutoSave())
        .catch(error => {
            console.error("Error starting run:", error);
            if (nativeRun) {
                alert(error && error.code === "PERMISSION_DENIED"
                    ? "Location permission denied. Please enable location access to track your run."
                    : "Could not start the run: " + (error && error.message || error));
                nativeRun = false;
                forgetRun(currentRunId);
                currentRunId = null;
                endRun(Date.now());
                return;
            }
            document.getElementById("start").disabled = false;
            closeRunScreen();
        });
});

document.getElementById("pause").addEventListener("click", () => {
    if (nativeRun) return nativePauseToggle();
    if (!isPaused) {
        navigator.geolocation.clearWatch(watchId);
        clearInterval(timerInterval);
        pausedTime = Date.now();
        isPaused = true;
        renderPauseButton(true);
        renderRunBar();
        if (guidedRun) pauseGuidedRun();
    } else {
        pauseData.push([pausedTime - startTime, Date.now() - pausedTime]);
        startTime += (Date.now() - pausedTime);
        lastMilestoneTime += (Date.now() - pausedTime);
        prevPosition = null;
        gpsFilter = null;
        if (gpsWatch) gpsWatch.reset(Date.now());
        updateTimer();
        watchId = startTracking();
        isPaused = false;
        renderPauseButton(false);
        if (guidedRun) resumeGuidedRun();
    }
});

function stopRun() {
    if (nativeRun) return nativeStop();
    navigator.geolocation.clearWatch(watchId);
    endRun(Date.now());
}

// Finishing needs a 1 s hold, so a stray tap (or a pocket) can't end the run.
(function initHoldToFinish() {
    const btn = document.getElementById("stop");
    const label = btn.querySelector(".btn-label");
    let timer = null;
    const cancel = () => {
        clearTimeout(timer);
        timer = null;
        btn.classList.remove("holding");
        label.textContent = "Hold to finish";
    };
    btn.addEventListener("pointerdown", e => {
        if (btn.disabled) return;
        e.preventDefault();
        btn.classList.add("holding");
        label.textContent = "Keep holding…";
        timer = setTimeout(() => { cancel(); stopRun(); }, 1000);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(ev => btn.addEventListener(ev, cancel));
    btn.addEventListener("contextmenu", e => e.preventDefault());
    btn.addEventListener("click", () => { if (!timer) showToast("Hold the button to finish.", 2500); });
})();

// Resets the run UI and saves the finished run. Resolves with false if it couldn't be saved.
function endRun(endTime) {
    clearInterval(timerInterval);
    gpsWatch = null;
    stopAutoSave();
    releaseWakeLock();
    stopBackgroundAudio();
    hideLockOverlay();
    updateGpsStatus(null);
    currentSpeed = null;
    renderCurrentPace();
    watchId = null;
    if (ghostMarker) { map.removeLayer(ghostMarker); ghostMarker = null; }
    document.getElementById("lock-screen").disabled = true;
    document.getElementById("start").disabled = false;
    document.getElementById("stop").disabled = true;
    document.getElementById("pause").disabled = true;
    renderPauseButton(false);

    if (isPaused) {
        if (!nativeRun) pauseData.push([pausedTime - startTime, endTime - pausedTime]);
        startTime += (endTime - pausedTime);
    }
    isPaused = false;
    finishCoach(endTime - startTime);

    if (ghostRace) {
        document.getElementById("ghost-panel").style.display = "none";
        ghostRace = null;
    }

    if (guidedRun) {
        clearInterval(guidedRun.segmentInterval);
        document.getElementById("guided-run-panel").style.display = "none";
        guidedRun = null;
    }

    const runTime = (endTime - startTime) / 1000;
    const pace = totalDistance > 0 ? (runTime / (totalDistance / 1000)) : 0;

    if (!currentRunId) { closeRunScreen(); return Promise.resolve(); }
    return getRunById(currentRunId)
        .then(runData => {
            runData = runData || { runId: currentRunId, startTime: startTime, activity: currentActivity || undefined };
            runData.endTime = endTime;
            runData.distance = totalDistance;
            runData.time = runTime;
            runData.pace = pace;
            runData.timeSeries = timeSeriesData;
            runData.track = trackData;
            runData.pathSegments = [...pathSegments, currentSegment];
            runData.estimatedDistance = estimatedDistance;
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

// The last Tune-In part counts too, even if you stopped early (web runs; the service does its own)
function finishCoach(movingMs) {
    if (guidedRun && guidedRun.funCoach) {
        guidedRun.funCoach.finish(movingMs, totalDistance, webSteps()).forEach(speakText);
        funResults = guidedRun.funCoach.results;
    }
    if (!guidedRun || !guidedRun.coach) return;
    guidedRun.coach.finish(movingMs, totalDistance);
    coachResults = { eases: guidedRun.coach.eases, parts: guidedRun.coach.results };
}

// The data for learning beyond distance and time (see docs/ANDROID.md, "Run data")
function extraRunData() {
    const out = { raw: rawData, pauses: pauseData, coachLog };
    if (stepData.length) out.steps = stepData;
    if (coachResults) out.coachResults = coachResults;
    if (funResults) out.funResults = funResults;
    return out;
}

// Web runs have no step counter
function webSteps() {
    return stepData.length ? stepData[stepData.length - 1][1] : null;
}

// Fun Run cues you can feel (where the browser can vibrate)
function funBuzz() {
    if (!guidedRun || !guidedRun.funCoach) return;
    const patterns = { start: [150, 100, 150], close: [80, 60, 80, 60, 80], end: [400] };
    guidedRun.funCoach.buzz.splice(0).forEach(k => { if (navigator.vibrate) navigator.vibrate(patterns[k] || [400]); });
}

// ─── Utility ───────────────────────────────────────────────────────────────────

// Web runs: the tones (tones.js), then what they announce once they've played
function afterTone(kinds, say) {
    const wait = RunTones.play(kinds);
    if (wait) setTimeout(say, wait); else say();
}

function speakText(text) {
    // Web runs keep their own coach log; the Android service logs what it says
    if (!nativeRun && currentRunId && isRunLive()) coachLog.push([Math.round(runElapsedMs()), text]);
    if (NativeTracker.available) { NativeTracker.speak(text); return; }
    if (!window.speechSynthesis) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    speechSynthesis.speak(utterance);
}

async function requestWakeLock() {
    try {
        if ('wakeLock' in navigator) {
            wakeLockSentinel = await navigator.wakeLock.request('screen');
            wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
        }
    } catch (e) {
        console.warn('Wake Lock failed:', e);
    }
}

function releaseWakeLock() {
    if (wakeLockSentinel) { wakeLockSentinel.release(); wakeLockSentinel = null; }
}

function startBackgroundAudio() {
    if (bgAudioCtx) return;
    try {
        bgAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = bgAudioCtx.createOscillator();
        const gain = bgAudioCtx.createGain();
        gain.gain.value = 0.001;
        osc.connect(gain);
        gain.connect(bgAudioCtx.destination);
        osc.start();
        if ('mediaSession' in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: 'Run in progress',
                artist: 'Running Tracker'
            });
            navigator.mediaSession.playbackState = 'playing';
        }
    } catch (e) {
        console.warn('Background audio failed:', e);
    }
}

function stopBackgroundAudio() {
    if (bgAudioCtx) { bgAudioCtx.close().catch(() => {}); bgAudioCtx = null; }
    if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'none';
    }
}

function startAutoSave() {
    stopAutoSave();
    autoSaveInterval = setInterval(() => {
        if (currentRunId && !isPaused) autoSaveRun();
    }, 30000);
}

function stopAutoSave() {
    if (autoSaveInterval) { clearInterval(autoSaveInterval); autoSaveInterval = null; }
}

function autoSaveRun() {
    if (!currentRunId || !db) return;
    const elapsed = isPaused
        ? (pausedTime - startTime) / 1000
        : (Date.now() - startTime) / 1000;
    saveLiveRun(currentRunId, Object.assign({
        distance: totalDistance,
        time: elapsed,
        pace: totalDistance > 0 ? (elapsed / (totalDistance / 1000)) : 0,
        timeSeries: timeSeriesData,
        track: trackData,
        pathSegments: [...pathSegments, currentSegment],
        estimatedDistance,
    }, extraRunData())).catch(err => console.error("Autosave failed:", err));
}

function checkForInterruptedRun() {
    getAllRuns().then(runs => {
        const unfinished = runs.filter(r => r.endTime === null && r.runId !== currentRunId);
        unfinished.filter(r => !(r.distance > 50)).forEach(r => forgetRun(r.runId));
        const found = unfinished.find(r => r.distance > 50);
        if (!found) return;
        const dist = (found.distance / 1000).toFixed(2);
        const time = formatTime(Math.floor(found.time || 0));
        if (!confirm(`Found an interrupted ${found.activity === "walk" ? "walk" : "run"} (${dist} km, ${time}). Save it?`)) return forgetRun(found.runId);
        return getRunById(found.runId).then(run => {
            run.endTime = run.startTime + RunAnalysis.wallOffset(run, (run.time || 0) * 1000);
            if (run.distance > 0 && run.time > 0) run.pace = run.time / (run.distance / 1000);
            return updateRun(run).then(() => {
                displayRunSummary(run);
                CloudSync.soon();
            });
        });
    });
}

document.addEventListener('visibilitychange', () => {
    if (nativeRun) {
        // The service kept tracking while hidden; pull anything we missed.
        if (!document.hidden) {
            resyncNativeRun();
            if (map) setTimeout(() => map.invalidateSize(), 200);
        }
        return;
    }
    const running = watchId != null && !isPaused;
    if (document.hidden) {
        window._lastHiddenTime = Date.now();
        if (currentRunId && running) autoSaveRun();
    } else {
        if (running && window._lastHiddenTime) {
            const hiddenMs = Date.now() - window._lastHiddenTime;
            hiddenDuringRunMs += hiddenMs;
            if (hiddenMs > GAP_THRESHOLD_MS) {
                showToast(`Screen was off for ${formatTime(Math.round(hiddenMs / 1000))}. The browser pauses GPS while the screen is off, so that stretch is estimated as a straight line. Use the lock button instead of the power button to keep tracking accurately.`);
            }
        }
        if (running) requestWakeLock();
        if (bgAudioCtx && bgAudioCtx.state === 'suspended') {
            bgAudioCtx.resume().catch(() => {});
        }
        if (map) setTimeout(() => map.invalidateSize(), 200);
        delete window._lastHiddenTime;
    }
});

// ─── In-app lock (keeps the page visible so GPS keeps running) ────────────────

let lockHoldTimer = null;

function showLockOverlay() {
    const overlay = document.getElementById("lock-overlay");
    overlay.style.display = "flex";
    updateLockOverlay();
    if (overlay.requestFullscreen) overlay.requestFullscreen().catch(() => {});
}

function hideLockOverlay() {
    document.getElementById("lock-overlay").style.display = "none";
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

function updateLockOverlay() {
    const overlay = document.getElementById("lock-overlay");
    if (overlay.style.display !== "flex") return;
    document.getElementById("lock-distance").textContent = (totalDistance / 1000).toFixed(2);
    document.getElementById("lock-time").textContent = document.getElementById("time").textContent;
    document.getElementById("lock-pace").textContent = document.getElementById("pace").textContent;
    document.getElementById("lock-current-pace").textContent = document.getElementById("current-pace").textContent;
    const ghostEl = document.getElementById("lock-ghost");
    ghostEl.textContent = ghostRace ? document.getElementById("ghost-diff").textContent : "";
    const grEl = document.getElementById("lock-guided");
    grEl.textContent = guidedRun && guidedRun.currentSegmentIndex >= 0
        ? `${document.getElementById("gr-segment-type").textContent} · ${document.getElementById("gr-time-remaining").textContent}`
        : "";
}

document.getElementById("lock-screen").addEventListener("click", showLockOverlay);

(function initLockOverlay() {
    const overlay = document.getElementById("lock-overlay");
    const hint = document.getElementById("lock-hint");
    const startHold = (e) => {
        e.preventDefault();
        hint.textContent = "Keep holding…";
        lockHoldTimer = setTimeout(() => {
            hint.textContent = "Hold for 2 seconds to unlock";
            hideLockOverlay();
        }, 2000);
    };
    const cancelHold = () => {
        clearTimeout(lockHoldTimer);
        hint.textContent = "Hold for 2 seconds to unlock";
    };
    overlay.addEventListener("pointerdown", startHold);
    overlay.addEventListener("pointerup", cancelHold);
    overlay.addEventListener("pointercancel", cancelHold);
    overlay.addEventListener("pointerleave", cancelHold);
    overlay.addEventListener("contextmenu", e => e.preventDefault());
})();

// ─── Status helpers ────────────────────────────────────────────────────────────

function updateGpsStatus(accuracy, lost = false) {
    const el = document.getElementById("gps-status");
    if (lost) { el.textContent = "No GPS signal — distance isn't counting"; el.className = "gps-weak"; return; }
    if (accuracy == null) { el.textContent = ""; el.className = ""; return; }
    const good = accuracy <= MAX_ACCURACY_M;
    el.textContent = good ? `GPS ±${Math.round(accuracy)} m` : `Weak GPS ±${Math.round(accuracy)} m — waiting for a better signal`;
    el.className = good ? "gps-good" : "gps-weak";
}

function showToast(text, ms = 10000) {
    const toast = document.getElementById("toast");
    toast.textContent = text;
    toast.style.display = "block";
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { toast.style.display = "none"; }, ms);
}

function updateTimer() {
    clearInterval(timerInterval);
    timerInterval = setInterval(() => {
        elapsedTime = ((Date.now() - startTime) / 1000);
        document.getElementById("time").textContent = formatDuration(elapsedTime);
        if (totalDistance > 0) {
            const paceInSeconds = (elapsedTime / (totalDistance / 1000));
            document.getElementById("pace").textContent = formatPace(paceInSeconds);
        }
        renderCurrentPace();
        checkGpsWatch();
        if (ghostRace) updateGhostPanel();
        updateLockOverlay();
        renderRunBar();
    }, 1000);
}

// Web runs only (the service does its own). A hidden page gets no GPS by design,
// and the toast on coming back explains that.
function checkGpsWatch() {
    if (!gpsWatch || document.hidden) return;
    const said = gpsWatch.tick(Date.now());
    if (said) speakText(said);
    if (gpsWatch.lost) updateGpsStatus(null, true);
}

// Pace right now from the GPS filter's smoothed speed. Blank when you're
// paused, standing (slower than ~20 min/km) or the last fix is stale.
function renderCurrentPace() {
    const s = currentSpeed;
    const live = s && !isPaused && Date.now() - s.at < 5000 && s.mps >= 0.8;
    document.getElementById("current-pace").textContent = live ? formatPace(1000 / s.mps) : "--:--";
}

function startTracking() {
    lastRawFixTime = null;
    return navigator.geolocation.watchPosition(position => {
        const now = Date.now();
        const accuracy = position.coords.accuracy;
        const rawGapStart = lastRawFixTime;
        lastRawFixTime = now;
        updateGpsStatus(accuracy);

        const gpsSpeed = Number.isFinite(position.coords.speed) ? position.coords.speed : null;
        const gpsBearing = Number.isFinite(position.coords.heading) ? position.coords.heading : null;
        const altitude = Number.isFinite(position.coords.altitude) ? position.coords.altitude : null;
        const r1 = (x, k) => x == null ? null : Math.round(x * k) / k;
        rawData.push([now - startTime, r1(position.coords.latitude, 1e7), r1(position.coords.longitude, 1e7),
            r1(accuracy, 10), r1(altitude, 10), r1(gpsSpeed, 100), r1(gpsBearing, 10)]);
        lastAltitude = altitude;

        if (accuracy > MAX_ACCURACY_M) {
            if (gpsWatch && gpsWatch.lost) updateGpsStatus(null, true);
            return;
        }
        if (gpsWatch) {
            const said = gpsWatch.fix(now);
            if (said) speakText(said);
        }

        let { latitude, longitude } = position.coords;
        lastGpsMotion = { speed: gpsSpeed, bearing: gpsBearing, at: now };

        // After a GPS gap the old velocity says nothing about where you are now
        if (!gpsFilter || (rawGapStart != null && now - rawGapStart > GAP_THRESHOLD_MS)) gpsFilter = new GpsFilter();
        const filtered = gpsFilter.update(latitude, longitude, accuracy, now, gpsSpeed, gpsBearing);
        if (!filtered) return; // a glitch, far from where the filter expects you
        latitude = filtered.lat;
        longitude = filtered.lng;
        currentSpeed = { mps: filtered.speed, at: now };

        if (!prevPosition) {
            // First fix of the run, or first fix after resuming from pause
            lastFixTime = now;
            if (currentSegment.length > 0) {
                pathSegments.push([...currentSegment]);
                currentSegment = [];
            }
            currentSegment.push([latitude, longitude]);
            pathLine.setLatLngs([...pathSegments, currentSegment]);
            userMarker.setLatLng([latitude, longitude]);
            map.setView([latitude, longitude]);
            prevPosition = { lat: latitude, lon: longitude };
            addTrackPoint(now, latitude, longitude, gpsSpeed, gpsBearing);
            return;
        }

        const fix = classifyFix(
            { lat: prevPosition.lat, lon: prevPosition.lon, time: lastFixTime, lastRawTime: rawGapStart ?? lastFixTime },
            { lat: latitude, lon: longitude, time: now }
        );

        if (fix.action === "skip") return;
        if (fix.action === "reject") {
            // After a long gap a bad first fix could otherwise poison every later
            // one; start a fresh segment without counting distance.
            if (fix.isGap) {
                pathSegments.push([...currentSegment]);
                currentSegment = [[latitude, longitude]];
                prevPosition = { lat: latitude, lon: longitude };
                lastFixTime = now;
                addTrackPoint(now, latitude, longitude, gpsSpeed, gpsBearing);
            }
            return;
        }

        const dist = fix.dist;
        const timeDelta = fix.dt;
        lastFixTime = now;

        if (fix.isGap && currentSegment.length > 0) {
            pathSegments.push([...currentSegment]);
            gapCoords.push([currentSegment[currentSegment.length - 1], [latitude, longitude]]);
            gapLine.setLatLngs(gapCoords);
            currentSegment = [[latitude, longitude]];
            estimatedDistance += dist;
        } else {
            currentSegment.push([latitude, longitude]);
        }
        prevPosition = { lat: latitude, lon: longitude };

        totalDistance += dist;
        addTrackPoint(now, latitude, longitude, gpsSpeed, gpsBearing);
        document.getElementById("distance").textContent = (totalDistance / 1000).toFixed(2);
        pathLine.setLatLngs([...pathSegments, currentSegment]);
        userMarker.setLatLng([latitude, longitude]);
        map.setView([latitude, longitude]);

        const currentTimeMs = now - startTime;
        const instantPace = timeDelta > 0 && dist > 0 ? (timeDelta / (dist / 1000)) : 0;

        if (totalDistance - lastTimeSeriesDistance >= timeSeriesInterval) {
            timeSeriesData.push({
                distance: Math.floor(totalDistance / timeSeriesInterval) * timeSeriesInterval,
                time: currentTimeMs,
                lat: latitude,
                lng: longitude,
                pace: instantPace
            });
            lastTimeSeriesDistance = Math.floor(totalDistance / timeSeriesInterval) * timeSeriesInterval;
        }

        if (currentTimeMs - lastTimeSeriesTime >= 60000) {
            const alreadyRecorded = timeSeriesData.length > 0 &&
                Math.abs(timeSeriesData[timeSeriesData.length - 1].time - currentTimeMs) < 5000;
            if (!alreadyRecorded) {
                timeSeriesData.push({
                    distance: totalDistance,
                    time: currentTimeMs,
                    lat: latitude,
                    lng: longitude,
                    pace: instantPace
                });
            }
            lastTimeSeriesTime = currentTimeMs;
        }

        if (totalDistance >= nextMilestone) announceMilestone(now);
        if (ghostRace) {
            const cue = RunAnalysis.ghostCue(ghostRace.cue, {
                yourDist: totalDistance, targetM: ghostRace.targetM, now,
                ghostDist: getGhostDistanceAtTime(ghostRace.ghostTimeSeries, now - startTime),
            });
            if (cue) speakText(cue);
        }

        // Timers are throttled while the page is hidden, so also drive the ghost
        // panel from GPS fixes to catch the finish line promptly.
        if (ghostRace) updateGhostPanel();
    }, (error) => {
        console.error("Geolocation error:", error);
        if (error.code === error.PERMISSION_DENIED) {
            alert("Location permission denied. Please enable location access to track your run.");
        }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
}

// Same shape and rounding as RunJson.trackPoint on Android.
function addTrackPoint(now, lat, lng, speed, bearing) {
    trackData.push([
        now - startTime,
        Math.round(totalDistance * 10) / 10,
        Math.round(lat * 1e7) / 1e7,
        Math.round(lng * 1e7) / 1e7,
        speed == null ? null : Math.round(speed * 100) / 100,
        bearing == null ? null : Math.round(bearing * 10) / 10,
        lastAltitude == null ? null : Math.round(lastAltitude * 10) / 10,
    ]);
}

function announceMilestone(now) {
    // A gap can cross several kilometres at once; announce only the latest.
    const km = Math.floor(totalDistance / 1000);
    const splitSec = Math.round((now - lastMilestoneTime) / 1000);
    const kmCovered = km - (nextMilestone / 1000) + 1;
    let msg = kmCovered > 1
        ? `${km} kilometers. ${formatTime(Math.round((now - startTime) / 1000))} elapsed.`
        : `You've completed ${km} kilometer${km > 1 ? "s" : ""} in ${formatTime(splitSec)}.`;

    if (ghostRace) {
        const ghostTimeMs = getGhostTimeAtDistance(ghostRace.ghostTimeSeries, km * 1000);
        const yourTimeMs = now - startTime;
        if (ghostTimeMs !== null) {
            const diffStr = formatTime(Math.round(Math.abs(ghostTimeMs - yourTimeMs) / 1000));
            if (yourTimeMs < ghostTimeMs) msg += ` ${diffStr} ahead of your ghost.`;
            else if (yourTimeMs > ghostTimeMs) msg += ` ${diffStr} behind your ghost.`;
        }
    } else if (window.previousRunTimeSeries) {
        const previousTime = findPreviousTime(window.previousRunTimeSeries, km * 1000);
        if (previousTime !== null) {
            const diff = previousTime - (now - startTime);
            const diffStr = formatTime(Math.round(Math.abs(diff) / 1000));
            if (diff > 0) msg += ` ${diffStr} faster than your last run.`;
            else if (diff < 0) msg += ` ${diffStr} slower than your last run.`;
        }
    }

    afterTone(["km"], () => speakText(msg));
    nextMilestone = (km + 1) * 1000;
    lastMilestoneTime = now;
}

// ─── Ghost Race ───────────────────────────────────────────────────────────────

// Starts a run against a ghost. `spec` says which ghost (see buildGhost in
// ghost-race.js): a past run, or an even pace to a target time.
function startGhostRaceMode(spec) {
    if (document.getElementById("start").disabled) {
        alert("Stop your current run before starting a ghost race.");
        return;
    }
    if (workoutInTheWay()) return;
    buildGhost(spec).then(ghost => {
        ghostRace = {
            spec,
            label: ghost.label,
            targetM: ghost.targetM,
            // Dense when the ghost's run has a per-fix track: exact path and pacing
            ghostTimeSeries: ghost.series,
            ghostSplits: ghost.splits,
            ghostPace: ghost.pace,
            finished: false,
            cue: {},
        };

        showGhostPanel(ghostRace.label, ghostRace.ghostPace);
        document.getElementById("start").click();
    }).catch(err => alert("Couldn't set up that ghost: " + (err && err.message || err)));
}

function showGhostPanel(label, ghostPace) {
    const panel = document.getElementById("ghost-panel");
    panel.style.display = "block";
    document.getElementById("ghost-panel-title").textContent = `Ghost Race: ${label}`;
    document.getElementById("ghost-your-dist").textContent = "0.00 km";
    document.getElementById("ghost-ghost-dist").textContent = "0.00 km";
    document.getElementById("ghost-your-pace").textContent = "--:-- /km";
    document.getElementById("ghost-ghost-pace").textContent = formatTime(Math.floor(ghostPace)) + " /km";
    document.getElementById("ghost-diff").textContent = "Starting...";
    document.getElementById("ghost-diff").className = "ghost-diff-bar";
}

function updateGhostPanel() {
    if (!ghostRace) return;

    const elapsedMs = Date.now() - startTime;
    const ghostDist = getGhostDistanceAtTime(ghostRace.ghostTimeSeries, elapsedMs);

    document.getElementById("ghost-your-dist").textContent = (totalDistance / 1000).toFixed(2) + " km";
    document.getElementById("ghost-ghost-dist").textContent = (ghostDist / 1000).toFixed(2) + " km";

    if (typeof getGhostPositionAtTime === "function") {
        const ghostPos = getGhostPositionAtTime(ghostRace.ghostTimeSeries, elapsedMs);
        if (ghostPos) {
            if (!ghostMarker) {
                const ghostIcon = L.divIcon({
                    className: 'ghost-map-marker',
                    html: '<span style="font-size:24px;opacity:0.7">👻</span>',
                    iconSize: [30, 30],
                    iconAnchor: [15, 15]
                });
                ghostMarker = L.marker(ghostPos, { icon: ghostIcon }).addTo(map);
            } else {
                ghostMarker.setLatLng(ghostPos);
            }
        }
    }

    if (totalDistance > 50) {
        const yourPaceSec = (elapsedMs / 1000) / (totalDistance / 1000);
        document.getElementById("ghost-your-pace").textContent = formatTime(Math.floor(yourPaceSec)) + " /km";
    }

    const targetDist = ghostRace.targetM;
    const yourFinished = totalDistance >= targetDist;
    const ghostFinished = ghostDist >= targetDist;

    const diff = totalDistance - ghostDist;
    const diffEl = document.getElementById("ghost-diff");

    if (ghostRace.finished) return;
    if (yourFinished) {
        ghostRace.finished = true;
        const ghostTimeMs = getGhostTimeAtDistance(ghostRace.ghostTimeSeries, targetDist);
        if (ghostTimeMs !== null && elapsedMs < ghostTimeMs) {
            diffEl.textContent = `You beat your ghost by ${formatTime(Math.round((ghostTimeMs - elapsedMs) / 1000))}!`;
            diffEl.className = "ghost-diff-bar ahead";
            if (!nativeRun) speakText("You beat your ghost!");
        } else {
            diffEl.textContent = "Ghost wins this time. Keep pushing!";
            diffEl.className = "ghost-diff-bar behind";
            if (!nativeRun) speakText("Ghost wins. Great effort, keep training!");
        }
        return;
    }

    if (ghostFinished && !yourFinished) {
        const remaining = ((targetDist - totalDistance) / 1000).toFixed(2);
        diffEl.textContent = `Ghost finished! ${remaining} km to go`;
        diffEl.className = "ghost-diff-bar behind";
    } else if (Math.abs(diff) < 10) {
        diffEl.textContent = "Neck and neck!";
        diffEl.className = "ghost-diff-bar tied";
    } else if (diff > 0) {
        diffEl.textContent = `You're ${Math.round(diff)}m ahead!`;
        diffEl.className = "ghost-diff-bar ahead";
    } else {
        diffEl.textContent = `Ghost is ${Math.round(Math.abs(diff))}m ahead`;
        diffEl.className = "ghost-diff-bar behind";
    }
}

// ─── Run history ─────────────────────────────────────────────────────────────

const HISTORY_PAGE = 20;
const HISTORY_KINDS = { all: "All", run: "Runs", walk: "Walks", strength: "Gym" };
let historyShown = HISTORY_PAGE;
let historyKind = "all";

function formatRunDate(t) {
    const d = new Date(t);
    return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) +
        " · " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function runCardHtml(run) {
    if (run.activity === "strength") {
        const sets = (run.exercises || []).reduce((n, e) => n + e.sets.length, 0);
        const count = (run.exercises || []).length;
        return `
        <button class="run-card" data-id="${run.runId}">
            <div class="run-card-top">
                <span class="run-card-date">${formatRunDate(run.startTime)}</span>
                <span class="run-card-tag">${escapeHtml(run.title || "Gym")}</span>
            </div>
            <div class="run-card-stats">
                <span><b>${count}</b> exercise${count === 1 ? "" : "s"}</span>
                <span><b>${sets}</b> set${sets === 1 ? "" : "s"}</span>
                ${StrengthPlanner.volume(run) > 0 ? `<span><b>${Math.round(StrengthPlanner.volume(run)).toLocaleString()}</b> kg</span>`
                    : StrengthPlanner.totalReps(run) > 0 ? `<span><b>${StrengthPlanner.totalReps(run).toLocaleString()}</b> reps</span>`
                    : `<span><b>${StrengthPlanner.totalHeld(run)}</b> s held</span>`}
            </div>
        </button>`;
    }
    const tag = run.activity === "walk" ? "Walk" : run.guided ? run.guided.title : run.ghost ? `vs ${run.ghost.label || "ghost"}` : "";
    return `
        <button class="run-card" data-id="${run.runId}" ${run.endTime ? "" : "disabled"}>
            <div class="run-card-top">
                <span class="run-card-date">${formatRunDate(run.startTime)}</span>
                ${tag ? `<span class="run-card-tag">${escapeHtml(tag)}</span>` : ""}
                ${run.endTime ? "" : '<span class="run-card-tag warn">unfinished</span>'}
            </div>
            <div class="run-card-stats">
                <span><b>${(run.distance / 1000).toFixed(2)}</b> km</span>
                <span><b>${formatDuration(run.time || 0)}</b></span>
                <span><b>${run.distance > 0 && run.pace ? formatPace(run.pace) : "--:--"}</b> /km</span>
            </div>
        </button>`;
}

function bindRunCards(container) {
    container.querySelectorAll(".run-card").forEach(b =>
        b.addEventListener("click", () => openRunDetail(Number(b.dataset.id))));
}

function renderHistory() {
    const el = document.getElementById("history-list");
    loadAllRuns().then(all => {
        // The run in progress lives in the run bar, not here
        const everything = all.filter(r => !(isRunLive() && r.runId === currentRunId));
        renderHistoryKinds(everything);
        const runs = historyKind === "all" ? everything : everything.filter(r => (r.activity || "run") === historyKind);
        if (!runs.length) {
            el.innerHTML = '<p class="empty-note">No runs yet. Your runs will show up here.</p>';
            return;
        }
        el.innerHTML = runs.slice(0, historyShown).map(runCardHtml).join("") +
            (runs.length > historyShown ? '<button class="btn-small history-more">Show more</button>' : "");
        bindRunCards(el);
        const more = el.querySelector(".history-more");
        if (more) more.addEventListener("click", () => { historyShown += HISTORY_PAGE; renderHistory(); });
    });
}

// All / Runs / Walks / Gym, once there's more than one kind to choose from
function renderHistoryKinds(runs) {
    const el = document.getElementById("history-kinds");
    const kinds = new Set(runs.map(r => r.activity || "run"));
    if (!kinds.has(historyKind)) historyKind = "all";
    el.innerHTML = kinds.size < 2 ? "" : Object.keys(HISTORY_KINDS).filter(k => k === "all" || kinds.has(k))
        .map(k => `<button class="feel-btn${k === historyKind ? " active" : ""}" data-kind="${k}">${HISTORY_KINDS[k]}</button>`).join("");
    el.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
        historyKind = b.dataset.kind;
        historyShown = HISTORY_PAGE;
        renderHistory();
    }));
}

// The week so far and the last few sessions, under the Start button
function renderHomeRecent() {
    const el = document.getElementById("home-recent");
    loadAllRuns().then(runs => {
        const done = runs.filter(r => r.endTime).slice(0, 3);
        if (!done.length) { el.innerHTML = ""; return; }
        const week = weekSoFar(runs);
        const count = (n, one) => `<b>${n}</b> ${one}${n === 1 ? "" : "s"}`;
        const parts = [
            week.runs && `<b>${week.runKm.toFixed(1)}</b> km run`,
            week.walks && `<b>${week.walkKm.toFixed(1)}</b> km walked`,
            week.workouts && count(week.workouts, "workout"),
        ].filter(Boolean);
        el.innerHTML = (parts.length ? `<p class="home-week">This week: ${parts.join(" · ")}</p>` : "") +
            `<div class="section-head"><h3>Recent</h3><button class="link-btn" id="home-all">See all</button></div>` +
            done.map(runCardHtml).join("");
        bindRunCards(el);
        document.getElementById("home-all").addEventListener("click", () => showTab("history"));
    });
}

function loadAllRuns() {
    return getAllRuns().then(runs => runs.sort((a, b) => b.startTime - a.startTime));
}

// ─── Run screen ────────────────────────────────────────────────────────────────
// Full screen while a run is in progress ("running"/"paused"), then the
// finished run's summary ("finished"). Back (or the chevron) minimises a live
// run to a bar on top of the tabs; it keeps going.

let summaryRunId = null;

function runScreen() { return document.getElementById("run-screen"); }

function isRunScreenOpen() { return runScreen().style.display !== "none"; }

function setRunScreenState(state) {
    runScreen().dataset.state = state;
}

function placeMap(slotId) {
    const slot = document.getElementById(slotId);
    const el = document.getElementById("map");
    if (el.parentNode !== slot) slot.appendChild(el);
    if (map) setTimeout(() => map.invalidateSize(), 50);
}

function openRunScreen() {
    const el = runScreen();
    if (!isRunScreenOpen()) {
        el.style.display = "flex";
        document.body.classList.add("rs-open");
        try { if (!(history.state && history.state.runScreen)) history.pushState({ runScreen: true }, ""); } catch (e) { /* not allowed here */ }
    }
    placeMap("rs-map-slot");
    renderRunBar();
}

// Hides the run screen; a live run stays reachable from the bar.
function minimiseRunScreen(fromHistory) {
    if (!isRunScreenOpen()) return;
    runScreen().style.display = "none";
    document.body.classList.remove("rs-open");
    placeMap("home-map-slot");
    if (!fromHistory && history.state && history.state.runScreen) history.back();
    if (runScreen().dataset.state === "finished") resetRunScreen();
    renderRunBar();
    updateHomeGpsWatch();
}

function closeRunScreen() {
    setRunScreenState("finished");
    minimiseRunScreen(false);
}

function resetRunScreen() {
    summaryRunId = null;
    document.getElementById("rs-summary").innerHTML = "";
    document.getElementById("guided-run-panel").style.display = "none";
    document.getElementById("ghost-panel").style.display = "none";
    if (pathLine) pathLine.setLatLngs([]);
    if (gapLine) gapLine.setLatLngs([]);
}

function isRunLive() {
    return document.getElementById("start").disabled;
}

function renderRunBar() {
    const bar = document.getElementById("run-bar");
    const show = isRunLive() && !isRunScreenOpen();
    bar.style.display = show ? "flex" : "none";
    if (show) {
        document.getElementById("run-bar-text").textContent =
            `${isPaused ? "Paused" : currentActivity === "walk" ? "Walking" : "Running"} · ${(totalDistance / 1000).toFixed(2)} km · ${document.getElementById("time").textContent}`;
    }
}

function renderPauseButton(paused) {
    document.getElementById("pause").innerHTML = paused
        ? '<span class="material-icons">play_arrow</span><span class="btn-label">Resume</span>'
        : '<span class="material-icons">pause</span><span class="btn-label">Pause</span>';
    runScreen().dataset.state = paused ? "paused" : "running";
    renderCurrentPace();
}

// Tones before voice cues (tones.js): on unless you turn them off. Read at the start of each run.
(() => {
    const box = document.getElementById("run-tones");
    box.checked = RunTones.enabled();
    box.addEventListener("change", () => {
        RunTones.setEnabled(box.checked);
        if (box.checked) RunTones.play(["work"]); // a sample
    });
})();

document.getElementById("start-walk").addEventListener("click", () => {
    if (isRunLive() || workoutInTheWay()) return;
    nextActivity = "walk";
    document.getElementById("start").click();
});
document.getElementById("open-gym").addEventListener("click", () => Gym.open());
document.getElementById("run-bar").addEventListener("click", openRunScreen);
document.getElementById("rs-minimise").addEventListener("click", () => minimiseRunScreen(false));
document.getElementById("rs-done-btn").addEventListener("click", () => closeRunScreen());
document.getElementById("rs-details").addEventListener("click", () => { if (summaryRunId) openRunDetail(summaryRunId); });

window.addEventListener("popstate", () => {
    // Back from the run detail page lands on the run screen's entry: stay
    if (history.state && history.state.runScreen) return;
    if (isRunScreenOpen()) minimiseRunScreen(true);
});

// ─── GPS status before a run ──────────────────────────────────────────────────
// Watches GPS only while the Run tab is on screen and no run is going, so you
// can see when it's locked on before you start.

let homeGpsWatch = null;

function updateHomeGpsWatch() {
    // Not behind the gym screen: a workout keeps the screen on, and GPS is costly
    const want = !isRunLive() && !document.hidden && !Gym.isOpen() &&
        document.getElementById("tab-track").classList.contains("active") && !isRunScreenOpen();
    if (want && homeGpsWatch == null && navigator.geolocation) {
        const el = document.getElementById("home-gps");
        el.textContent = "Finding GPS…";
        el.className = "home-gps";
        homeGpsWatch = navigator.geolocation.watchPosition(pos => {
            const acc = Math.round(pos.coords.accuracy);
            const good = pos.coords.accuracy <= MAX_ACCURACY_M;
            el.textContent = good ? `GPS ready · ±${acc} m` : `Weak GPS · ±${acc} m — move into the open`;
            el.className = "home-gps " + (good ? "gps-good" : "gps-weak");
            if (map && !isRunLive()) {
                userMarker.setLatLng([pos.coords.latitude, pos.coords.longitude]);
                map.setView([pos.coords.latitude, pos.coords.longitude], Math.max(map.getZoom(), 15));
            }
        }, err => {
            el.textContent = err.code === err.PERMISSION_DENIED ? "Location is off — allow it to track runs" : "Finding GPS…";
            el.className = "home-gps gps-weak";
        }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    } else if (!want && homeGpsWatch != null) {
        navigator.geolocation.clearWatch(homeGpsWatch);
        homeGpsWatch = null;
    }
}

document.addEventListener("visibilitychange", updateHomeGpsWatch);

// ─── Courses UI ────────────────────────────────────────────────────────────────

let selectedCourseId = null;
let selectedLevel = "beginner";

function renderCourseGrid() {
    const grid = document.getElementById("course-grid");
    grid.innerHTML = "";
    COURSES.forEach(course => {
        const card = document.createElement("div");
        card.className = "course-card";
        card.innerHTML = `
            <div class="cc-header">
                <span class="cc-icon">${course.icon}</span>
                <span class="cc-name">${course.name}</span>
            </div>
            <p class="cc-desc">${course.shortDescription}</p>`;
        card.addEventListener("click", () => openCourseDetail(course.id));
        grid.appendChild(card);
    });
}

// ─── Tune-In run ───────────────────────────────────────────────────────────────
// Not a course: one run, planned from your recent runs every time you open it
// (TuneInPlanner in coach.js), then coached by pace.

const TUNE_IN_ID = "tune-in";
const FEELS = { tired: "😮‍💨 Tired", normal: "🙂 Normal", fresh: "⚡ Fresh" };

// How you feel today: { feel: what you picked today or null, suggested: from your watch or null, why }
function todayFeel() {
    let picked = null;
    try {
        const saved = JSON.parse(localStorage.getItem("todayFeel") || "null");
        if (saved && saved.date === new Date().toDateString()) picked = saved.feel;
    } catch (e) { /* storage unavailable */ }
    const r = Enrich.readiness();
    return { feel: picked, suggested: r && r.feel, why: r && r.why };
}

function setTodayFeel(feel) {
    try { localStorage.setItem("todayFeel", JSON.stringify({ date: new Date().toDateString(), feel })); } catch (e) { /* storage unavailable */ }
    renderFeelPicker();
    // Tired turns today's hard session into an easy one
    if (typeof Today !== "undefined") Today.render();
}

// The Tired / Normal / Fresh chips; tap the chosen one again to clear it
function feelButtonsHtml() {
    const f = todayFeel();
    const current = f.feel || f.suggested;
    return Object.keys(FEELS).map(k =>
        `<button class="feel-btn${k === current ? " active" : ""}${!f.feel && k === f.suggested ? " suggested" : ""}" data-feel="${k}">${FEELS[k]}</button>`).join("");
}

function bindFeelButtons(container, after) {
    container.querySelectorAll(".feel-btn").forEach(b => b.addEventListener("click", () => {
        setTodayFeel(todayFeel().feel === b.dataset.feel ? null : b.dataset.feel);
        if (after) after();
    }));
}

function renderFeelPicker() {
    const el = document.getElementById("home-feel");
    if (!el) return;
    const f = todayFeel();
    el.innerHTML = `<div class="home-feel-q">How do you feel today?</div>
        <div class="tunein-feel">${feelButtonsHtml()}</div>
        ${!f.feel && f.suggested ? `<div class="home-feel-why">Suggested from your watch: ${escapeHtml(f.why || "")}</div>` : ""}`;
    bindFeelButtons(el);
}

function tuneInDuration(sec) {
    return sec >= 60 && sec % 60 === 0 ? `${sec / 60} min` : sec > 60 ? formatTime(sec) : `${sec} s`;
}

// Today's weather for the plan, fetched once the card is shown (Enrich caches it)
let tuneInWeather = null;

function renderTuneInCard() {
    const el = document.getElementById("tunein-card");
    Enrich.todayWeather().then(w => {
        const changed = JSON.stringify(w) !== JSON.stringify(tuneInWeather);
        tuneInWeather = w;
        if (changed && w) renderTuneInCard();
    });
    getAllRuns().then(runs => {
        const f = todayFeel();
        const plan = TuneInPlanner.plan(runs, Date.now(), f.feel || f.suggested || "normal", tuneInWeather);
        const head = `<div class="cc-header"><span class="cc-icon">🎚️</span><span class="cc-name">Tune-In Run</span></div>`;
        if (!plan.ready) {
            el.innerHTML = `<div class="tunein-card">${head}
                <p class="cc-desc">Learns your usual pace from your runs, then plans intervals that average just a little quicker: right outside your comfort zone.</p>
                <div class="progress-bar"><div class="progress-fill" style="width:${Math.round(plan.have / plan.need * 100)}%"></div></div>
                <p class="tunein-why">Learning: ${plan.have} of ${plan.need} runs (1.5 km or more, last 4 months). Any run counts.</p>
            </div>`;
            return;
        }
        const i = plan.info, sess = plan.session;
        const pct = Math.round((i.usualPace / i.targetPace - 1) * 100);
        let last = "";
        if (i.last && i.last.pace) {
            const how = !i.last.finished || i.last.ratio > 1.04 ? "a tough one, so today eases off a little"
                : i.last.ratio <= 1.01 ? "you hit it, so today steps up" : "close, so today holds steady";
            last = ` Last Tune-In: ${formatPace(i.last.pace)} vs ${formatPace(i.last.target)}, ${how}.`;
        }
        el.innerHTML = `<div class="tunein-card ready">${head}
            <div class="tunein-target"><b>${formatPace(i.targetPace)}</b> /km<small>average for the ${i.mainMin}-min main set</small></div>
            <p class="tunein-why">Your usual pace is ${formatPace(i.usualPace)} /km (last ${i.runsUsed} runs). Today: ${pct > 0 ? `${pct}% quicker` : pct < 0 ? `${-pct}% easier, as you're tired` : "your usual average"}${i.capped && i.feel !== "tired" ? `, held back by your 5K fitness${i.feel === "fresh" ? " (fresh can't go past it)" : ""}` : ""}.${last}</p>
            <div class="tunein-feel" role="group" aria-label="How do you feel today?">${feelButtonsHtml()}</div>
            ${!f.feel && f.suggested ? `<p class="tunein-why">Suggested from your watch: ${escapeHtml(f.why || "")}.</p>` : ""}
            ${i.heat > 0.005 ? `<p class="tunein-why">🌡️ ${Math.round(i.weather.feelsC ?? i.weather.tempC)}°C feels-like right now: target ${Math.round(i.heat * 100)}% easier for the heat.</p>` : ""}
            ${i.hillFactor > 1.02 ? `<p class="tunein-why">⛰️ Your usual routes are hilly; paces are set for them.</p>` : ""}
            <p class="tunein-why"><b>${escapeHtml(sess.title.replace("Tune-In: ", ""))}</b>: ${i.about}. ${i.totalMin} min with warm-up and cool-down.</p>
            <details class="tunein-plan"><summary>See the plan</summary>
                <ol>${sess.segments.map(x => `<li><span class="sc-segment seg-${x.type}">${x.label}</span>
                    <span>${tuneInDuration(Math.round(x.duration * 60))}</span>
                    <span>${x.pace == null ? "walk or jog" : x.role === "warmup" || x.role === "recover" ? `easy, ~${formatPace(x.pace)}` : formatPace(x.pace)}</span></li>`).join("")}</ol>
            </details>
            <button class="up-next-start" id="tunein-start"><span class="material-icons">play_arrow</span> Start Tune-In run</button>
        </div>`;
        bindFeelButtons(el, renderTuneInCard);
        document.getElementById("tunein-start").addEventListener("click", () => startGuidedSession(sess, TUNE_IN_ID, null, null));
    });
}

function openCourseDetail(courseId, level = "beginner") {
    selectedCourseId = courseId;
    selectedLevel = level;
    const course = COURSES.find(c => c.id === courseId);
    if (!course) return;

    // Android's Back button walks the page's history
    try { if (!(history.state && history.state.courseDetail)) history.pushState({ courseDetail: true }, ""); } catch (e) { /* not allowed here */ }
    document.getElementById("course-grid").style.display = "none";
    document.getElementById("active-course-banner").style.display = "none";
    document.getElementById("tunein-card").style.display = "none";
    document.getElementById("home-today").style.display = "none";
    document.getElementById("course-detail").style.display = "block";

    document.getElementById("cd-icon").textContent = course.icon;
    document.getElementById("cd-name").textContent = course.name;
    document.getElementById("cd-description").textContent = course.description;

    document.querySelectorAll(".level-btn").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.level === level);
    });

    updateLevelView();
}

function updateLevelView() {
    const course = COURSES.find(c => c.id === selectedCourseId);
    if (!course) return;
    const level = course.levels[selectedLevel];

    document.getElementById("cd-level-desc").textContent = level.description;
    document.getElementById("cd-level-info").textContent = `${level.duration} weeks · ${level.sessionsPerWeek} sessions/week · ${level.sessions.length} total sessions`;

    getCourseProgress(selectedCourseId).then(progress => {
        const startBtn = document.getElementById("start-course");
        startBtn.style.display = "";
        const active = progress && progress.status === "active";
        if (active && progress.level === selectedLevel) {
            // The "Up next" card takes over
            startBtn.style.display = "none";
        } else if (active) {
            startBtn.textContent = `Already enrolled at ${progress.level}`;
            startBtn.disabled = true;
        } else {
            startBtn.textContent = progress && progress.level === selectedLevel ? "Start again" : "Start Course";
            startBtn.disabled = false;
        }
        renderSessionList(course, selectedLevel, progress);
    });
}

function sessionMinutes(sess) {
    return Math.round((sess.segments || []).reduce((sum, seg) => sum + seg.duration, 0));
}

// The first session not done yet, or -1 when the course is finished.
function nextSessionIndex(level, progress) {
    const done = new Set((progress ? progress.completedSessions : []).map(s => s.sessionIndex));
    return level.sessions.findIndex((_, i) => !done.has(i));
}

// A card with one big button to start a session.
function upNextHtml(course, levelKey, idx) {
    const sess = course.levels[levelKey].sessions[idx];
    return `
        <div class="up-next-card">
            <div class="up-next-label">Up next · Week ${sess.week}, day ${sess.day}</div>
            <div class="up-next-title">${sess.title}</div>
            <div class="up-next-meta">${sessionMinutes(sess)} min · ${sess.description}</div>
            <button class="up-next-start guided-run-btn" data-idx="${idx}" data-course="${course.id}" data-level="${levelKey}">
                <span class="material-icons">play_arrow</span> Start guided run
            </button>
        </div>`;
}

function bindGuidedButtons(container) {
    container.querySelectorAll(".guided-run-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            startGuidedRun(btn.dataset.course, btn.dataset.level, parseInt(btn.dataset.idx));
        });
    });
}

function renderSessionList(course, levelKey, progress) {
    const level = course.levels[levelKey];
    const container = document.getElementById("session-list");
    container.innerHTML = "";
    // Fun Run: one you can't see coming, outside the course's own order
    if (course.id === "fun-run") {
        const box = document.createElement("div");
        box.className = "up-next-card fun-surprise";
        box.innerHTML = `<div class="up-next-title">🎲 Surprise me</div>
            <div class="up-next-meta">A random Fun Run at this level. You won't know what's coming until it happens. It doesn't count as a session of the course.</div>
            <button class="up-next-start" id="fun-surprise"><span class="material-icons">casino</span> Start a mystery run</button>`;
        container.appendChild(box);
        box.querySelector("#fun-surprise").addEventListener("click", () => startGuidedSession(mysteryFunRun(levelKey), "fun-mystery", null, null));
    }

    const enrolled = progress && progress.level === levelKey;
    const completedIndices = enrolled
        ? new Set(progress.completedSessions.map(s => s.sessionIndex))
        : new Set();
    const next = enrolled ? nextSessionIndex(level, progress) : -1;

    const upNext = document.getElementById("up-next");
    upNext.innerHTML = next >= 0 ? upNextHtml(course, levelKey, next)
        : enrolled ? '<div class="up-next-card done">🎉 Course complete!</div>' : "";
    bindGuidedButtons(upNext);

    // One collapsible block per week; the week you're on (or week 1) starts open
    const openWeek = next >= 0 ? level.sessions[next].week : 1;
    const weeks = new Map();
    level.sessions.forEach((sess, idx) => {
        if (!weeks.has(sess.week)) weeks.set(sess.week, []);
        weeks.get(sess.week).push(idx);
    });

    weeks.forEach((indices, week) => {
        const doneCount = indices.filter(i => completedIndices.has(i)).length;
        const block = document.createElement("details");
        block.className = "session-week";
        block.open = week === openWeek;
        block.innerHTML = `<summary class="session-week-header">
            <span>Week ${week}</span>
            <span class="week-progress">${doneCount === indices.length ? "✓ done" : enrolled ? `${doneCount}/${indices.length}` : `${indices.length} sessions`}</span>
        </summary>`;

        indices.forEach(idx => {
            const sess = level.sessions[idx];
            const isCompleted = completedIndices.has(idx);
            const card = document.createElement("div");
            card.className = `session-card type-${sess.type}${isCompleted ? " completed" : ""}${idx === next ? " is-next" : ""}`;

            let segmentsHtml = "";
            if (sess.segments && sess.segments.length > 0) {
                // Fun Runs have dozens of segments: show the games, not every easy stretch
                const shown = sess.type === "fun" ? sess.segments.filter(s => s.label !== "Easy cruise") : sess.segments;
                segmentsHtml = '<div class="sc-segments">' +
                    shown.map(s => {
                        const durStr = s.duration >= 1
                            ? `${Math.round(s.duration)} min`
                            : `${Math.round(s.duration * 60)}s`;
                        return `<span class="sc-segment seg-${s.type}">${s.label || s.type} ${durStr}</span>`;
                    }).join("") + "</div>";
            }

            let actionHtml = "";
            if (isCompleted) {
                actionHtml = '<span class="completed-badge">✓ Done</span>';
            } else {
                actionHtml = `<button class="guided-run-btn" data-idx="${idx}" data-course="${course.id}" data-level="${levelKey}">▶ Guided Run</button>`;
                if (enrolled) {
                    actionHtml += ` <button class="mark-complete-btn" data-idx="${idx}">Mark Complete</button>`;
                }
            }

            card.innerHTML = `
                <div class="sc-header">
                    <span class="sc-title">Day ${sess.day}: ${sess.title}</span>
                    <span class="sc-type">${sessionMinutes(sess)} min · ${sess.type}</span>
                </div>
                <p class="sc-desc">${sess.description}</p>
                ${segmentsHtml}
                ${actionHtml}`;
            block.appendChild(card);
        });
        container.appendChild(block);
    });

    container.querySelectorAll(".mark-complete-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            markSessionComplete(parseInt(btn.dataset.idx));
        });
    });
    bindGuidedButtons(container);
}

function markSessionComplete(sessionIndex) {
    getCourseProgress(selectedCourseId).then(progress => {
        if (!progress) return;
        if (progress.completedSessions.find(s => s.sessionIndex === sessionIndex)) return;

        progress.completedSessions.push({
            sessionIndex,
            date: Date.now()
        });

        const course = COURSES.find(c => c.id === selectedCourseId);
        const total = course.levels[progress.level].sessions.length;
        if (progress.completedSessions.length >= total) {
            progress.status = "completed";
        }

        saveCourseProgress(progress).then(() => {
            updateLevelView();
        });
    });
}

function closeCourseDetail() {
    document.getElementById("course-detail").style.display = "none";
    document.getElementById("course-grid").style.display = "grid";
    refreshActiveBanner();
    document.getElementById("tunein-card").style.display = "";
    document.getElementById("home-today").style.display = "";
    renderTuneInCard();
}

document.getElementById("back-to-courses").addEventListener("click", () => {
    if (history.state && history.state.courseDetail) history.back();
    else closeCourseDetail();
});

window.addEventListener("popstate", () => {
    // Only at the bottom of the history: other screens stack on top of this one
    if (!history.state && document.getElementById("course-detail").style.display === "block") closeCourseDetail();
});

document.querySelectorAll(".level-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        selectedLevel = btn.dataset.level;
        document.querySelectorAll(".level-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        updateLevelView();
    });
});

document.getElementById("start-course").addEventListener("click", () => {
    getCourseProgress(selectedCourseId).then(existing => {
        if (existing && existing.status === "active" && existing.level === selectedLevel) {
            // Already enrolled — just scroll to sessions
            document.getElementById("session-list").scrollIntoView({ behavior: "smooth" });
            return;
        }
        const progressData = {
            progressId: `${selectedCourseId}-${selectedLevel}-${Date.now()}`,
            courseId: selectedCourseId,
            level: selectedLevel,
            startDate: Date.now(),
            completedSessions: [],
            status: "active"
        };
        saveCourseProgress(progressData).then(() => {
            updateLevelView();
        });
    });
});

// ─── Active Course Banner ──────────────────────────────────────────────────────

function refreshActiveBanner() {
    getActiveCourses().then(active => {
        const banner = document.getElementById("active-course-banner");
        if (active.length === 0) {
            banner.style.display = "none";
            return;
        }
        const prog = active[0];
        const course = COURSES.find(c => c.id === prog.courseId);
        if (!course) { banner.style.display = "none"; return; }
        const level = course.levels[prog.level];
        const total = level.sessions.length;
        const done = prog.completedSessions.length;
        const pct = Math.round((done / total) * 100);

        document.getElementById("acb-icon").textContent = course.icon;
        document.getElementById("acb-name").textContent = course.name;
        document.getElementById("acb-level").textContent = prog.level;
        document.getElementById("acb-progress").style.width = pct + "%";
        document.getElementById("acb-detail").textContent = `${done}/${total} sessions · Week ${Math.ceil((done + 1) / level.sessionsPerWeek)} of ${level.duration}`;
        const next = nextSessionIndex(level, prog);
        const nextEl = document.getElementById("acb-next");
        nextEl.innerHTML = next >= 0 ? upNextHtml(course, prog.level, next) : "";
        bindGuidedButtons(nextEl);
        banner.style.display = "block";
    });
}

document.getElementById("acb-view").addEventListener("click", () => {
    getActiveCourses().then(active => {
        if (active.length > 0) {
            openCourseDetail(active[0].courseId, active[0].level);
        }
    });
});

document.getElementById("acb-abandon").addEventListener("click", () => {
    if (!confirm("Abandon this course? Progress will be lost.")) return;
    getActiveCourses().then(active => {
        if (active.length > 0) {
            active[0].status = "abandoned";
            saveCourseProgress(active[0]).then(() => refreshActiveBanner());
        }
    });
});

// ─── Guided Run (Voice-Coached Workouts) ───────────────────────────────────────

const SEGMENT_NAMES = {
    warmup: "Warm up", cooldown: "Cool down", run: "Run",
    sprint: "Sprint", jog: "Jog", walk: "Walk", rest: "Rest",
    play: "Play", stride: "Stride"
};

function segmentLabel(seg) {
    return seg.label || SEGMENT_NAMES[seg.type] || seg.type;
}

// ─── Tune-In pace coach (web runs; see coach.js) ───────────────────────────────

function newCoach(segments) {
    return new PaceCoach(segments.map(s => ({
        role: s.role, pace: s.pace, say: s.say, durationMs: Math.round(s.duration * 60) * 1000,
    })));
}

function runElapsedMs() {
    return (isPaused ? pausedTime : Date.now()) - startTime;
}

function coachSay(phrases) {
    phrases.forEach(p => speakText(p));
    if (guidedRun && guidedRun.coach) guidedRun.coachState = guidedRun.coach.state();
    renderCoach();
}

// The coach box in the guided panel: the pace to aim for and yours right now
function renderCoach() {
    const box = document.getElementById("gr-coach");
    if (!guidedRun) { box.style.display = "none"; return; }
    if (guidedRun.coach) guidedRun.coachState = guidedRun.coach.state();
    const st = guidedRun.coachState;
    if (!st || !st.active || st.target == null) { box.style.display = "none"; return; }
    box.style.display = "block";
    box.className = st.status || "";
    document.getElementById("gr-coach-target").textContent = formatPace(st.target);
    document.getElementById("gr-coach-now").textContent = st.now ? formatPace(st.now) : "--:--";
    const easy = st.role === "warmup" || st.role === "recover";
    document.getElementById("gr-coach-status").textContent = !st.status ? "Finding your pace…"
        : easy ? "Easy does it: no need to hit this exactly"
        : st.status === "slow" ? "A little quicker" : st.status === "fast" ? "Ease back a touch" : "On pace ✓";
}

function startGuidedRun(courseId, levelKey, sessionIndex) {
    const course = COURSES.find(c => c.id === courseId);
    if (!course) return;
    startGuidedSession(course.levels[levelKey].sessions[sessionIndex], courseId, levelKey, sessionIndex);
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

// A course session, or a Tune-In run (courseId "tune-in", planned on the spot, no course to enroll in)
function startGuidedSession(sess, courseId, levelKey, sessionIndex) {
    if (document.getElementById("start").disabled) {
        alert("Stop your current run before starting a guided run.");
        return;
    }
    if (workoutInTheWay()) return;
    // Fun Runs: suited to today's weather and hour, with your earlier games to beat
    if (FunCoach.isFun(sess.segments) && !sess.fun) {
        const weather = Promise.race([Enrich.todayWeather(), new Promise(r => setTimeout(() => r(null), 1500))]);
        Promise.all([weather, getAllRuns()]).then(([w, runs]) => {
            const adapted = adaptFunRun(sess, w, new Date().getHours());
            if (adapted.notes.length) showToast(adapted.notes.join(" · "), 4000);
            startGuidedSession(Object.assign(adapted.session, { fun: funRef(runs) }), courseId, levelKey, sessionIndex);
        }).catch(() => startGuidedSession(Object.assign({}, sess, { fun: {} }), courseId, levelKey, sessionIndex));
        return;
    }

    guidedRun = {
        courseId, level: levelKey, sessionIndex, session: sess,
        segments: sess.segments,
        // Tune-In runs: the Android service runs its own coach and reports its state
        coach: PaceCoach.isCoached(sess.segments) && !NativeTracker.available ? newCoach(sess.segments) : null,
        // Fun Runs: the games (on Android the service plays them)
        funCoach: FunCoach.isFun(sess.segments) && !NativeTracker.available ? new FunCoach(sess.segments.map(s => ({ game: s.game, chaser: s.chaser, durationMs: Math.round(s.duration * 60) * 1000 })), sess.fun || {}) : null,
        coachState: null,
        currentSegmentIndex: -1,
        segmentStartTime: null,
        segmentInterval: null,
        segmentPausedElapsed: 0,
        announcedWarnings: {}
    };

    funResults = null;
    // Auto-enroll if not on this course. A session from another level than the
    // one you're enrolled at is a one-off: a second enrolment would never get ticked.
    getCourseProgress(courseId).then(progress => {
        if (COURSES.some(c => c.id === courseId) && (!progress || progress.status !== "active")) {
            return saveCourseProgress({
                progressId: `${courseId}-${levelKey}-${Date.now()}`,
                courseId, level: levelKey,
                startDate: Date.now(),
                completedSessions: [],
                status: "active"
            });
        }
    }).then(() => {
        showGuidedPanel(sess);

        // Start the actual run (GPS + timer)
        document.getElementById("start").click();

        // Countdown then start first segment (the Android service runs its own)
        if (NativeTracker.available) return;
        speakText("Get ready. Starting in 5 seconds.");
        setTimeout(() => {
            if (guidedRun) startSegment(0);
        }, 5000);
    });
}

function showGuidedPanel(sess) {
    const panel = document.getElementById("guided-run-panel");
    panel.style.display = "block";
    panel.className = "";
    document.getElementById("gr-session-name").textContent = sess.title;
    document.getElementById("gr-segment-type").textContent = "GET READY";
    document.getElementById("gr-segment-intensity").textContent = "";
    document.getElementById("gr-time-remaining").textContent = "";
    document.getElementById("gr-next-segment").textContent = sess.mystery ? "First: a warm-up. After that, who knows?" : `First: ${segmentLabel(sess.segments[0])}`;
    guidedRun.coachState = null;
    renderCoach();
    document.getElementById("gr-segment-count").textContent = `${sess.segments.length} segments total`;
    document.getElementById("gr-segment-progress").style.width = "0%";
}

function startSegment(index, scheduledStart = Date.now()) {
    if (!guidedRun) return;
    if (index >= guidedRun.segments.length) {
        completeGuidedRun();
        return;
    }

    guidedRun.currentSegmentIndex = index;
    guidedRun.segmentStartTime = scheduledStart;
    guidedRun.segmentPausedElapsed = 0;
    guidedRun.announcedWarnings = {};

    const seg = guidedRun.segments[index];
    const durationSec = Math.round(seg.duration * 60);

    // The pace coach announces its own segments, with their pace
    const coached = guidedRun.coach ? guidedRun.coach.startSegment(index, runElapsedMs(), totalDistance) : [];
    const game = guidedRun.funCoach ? guidedRun.funCoach.startSegment(index, runElapsedMs(), totalDistance, webSteps()) : { ended: [], said: [] };
    // When catching up after throttled timers, skip segments that already ended
    const live = Date.now() < scheduledStart + durationSec * 1000;
    afterTone(live ? [RunTones.forSegment(seg)] : [], () => {
        game.ended.forEach(speakText);
        if (!live) return;
        if (coached.length) coachSay(coached); else announceSegment(seg, durationSec);
        game.said.forEach(speakText);
    });
    funBuzz();
    updateGuidedRunUI();
    // updateGuidedRunUI may already have advanced past this segment
    if (!guidedRun || guidedRun.currentSegmentIndex !== index || guidedRun.completing) return;

    clearInterval(guidedRun.segmentInterval);
    guidedRun.segmentInterval = setInterval(() => updateGuidedRunUI(), 500);
}

function announceSegment(seg, durationSec) {
    if (seg.say) { speakText(seg.say); return; }
    const name = SEGMENT_NAMES[seg.type] || seg.type;
    let durStr;
    if (durationSec >= 60) {
        const mins = Math.floor(durationSec / 60);
        const secs = durationSec % 60;
        durStr = secs > 0 ? `${mins} minutes ${secs} seconds` : `${mins} minute${mins > 1 ? "s" : ""}`;
    } else {
        durStr = `${durationSec} seconds`;
    }
    speakText(`${name}. ${seg.intensity}. ${durStr}.`);
}

function updateGuidedRunUI() {
    if (!guidedRun || guidedRun.currentSegmentIndex < 0) return;

    const seg = guidedRun.segments[guidedRun.currentSegmentIndex];
    const durationSec = Math.round(seg.duration * 60);
    const elapsed = ((Date.now() - guidedRun.segmentStartTime) / 1000) - guidedRun.segmentPausedElapsed;
    const remaining = Math.max(0, durationSec - elapsed);

    if (guidedRun.coach) coachSay(guidedRun.coach.tick(runElapsedMs(), totalDistance));
    if (guidedRun.funCoach) { guidedRun.funCoach.tick(runElapsedMs(), totalDistance).forEach(speakText); funBuzz(); }
    renderGuidedPanel(remaining);

    // Voice countdowns
    if (remaining <= 10 && remaining > 9 && !guidedRun.announcedWarnings["10"] && durationSec > 20) {
        guidedRun.announcedWarnings["10"] = true;
        speakText("10 seconds");
    }
    if (remaining <= 3 && remaining > 2 && !guidedRun.announcedWarnings["3"] && durationSec > 10) {
        guidedRun.announcedWarnings["3"] = true;
        speakText("3");
    }
    if (remaining <= 2 && remaining > 1 && !guidedRun.announcedWarnings["2"] && durationSec > 10) {
        guidedRun.announcedWarnings["2"] = true;
        speakText("2");
    }
    if (remaining <= 1 && remaining > 0 && !guidedRun.announcedWarnings["1"] && durationSec > 10) {
        guidedRun.announcedWarnings["1"] = true;
        speakText("1");
    }

    if (remaining <= 0) {
        clearInterval(guidedRun.segmentInterval);
        const segEnd = guidedRun.segmentStartTime + (durationSec + guidedRun.segmentPausedElapsed) * 1000;
        startSegment(guidedRun.currentSegmentIndex + 1, segEnd);
    }
}

// Draws the current segment of guidedRun with `remaining` seconds left.
function renderGuidedPanel(remaining) {
    const seg = guidedRun.segments[guidedRun.currentSegmentIndex];
    const durationSec = Math.round(seg.duration * 60);

    // Update panel color
    const panel = document.getElementById("guided-run-panel");
    panel.className = `seg-${seg.type}`;

    document.getElementById("gr-segment-type").textContent = segmentLabel(seg).toUpperCase();
    // Games and strides show what to do; paced segments show it in the coach box
    const intensity = document.getElementById("gr-segment-intensity");
    intensity.textContent = (seg.type === "play" || seg.type === "stride") && seg.say ? seg.say : seg.intensity;
    const chase = guidedRun.funCoach ? guidedRun.funCoach.state(runElapsedMs(), totalDistance) : guidedRun.chase;
    if (seg.game === "chase" && chase) {
        intensity.textContent = chase.caught ? `${chase.chaser} caught you. Next time!` : `${chase.chaser} is ${Math.max(0, chase.gap)} m behind you`;
    }
    intensity.style.display = seg.pace != null ? "none" : "";
    renderCoach();

    const remMins = Math.floor(remaining / 60);
    const remSecs = Math.floor(remaining % 60);
    document.getElementById("gr-time-remaining").textContent = `${remMins}:${remSecs.toString().padStart(2, "0")}`;

    const pct = durationSec > 0 ? ((durationSec - remaining) / durationSec) * 100 : 100;
    document.getElementById("gr-segment-progress").style.width = pct + "%";

    document.getElementById("gr-segment-count").textContent =
        `Segment ${guidedRun.currentSegmentIndex + 1} of ${guidedRun.segments.length}`;

    const nextIdx = guidedRun.currentSegmentIndex + 1;
    if (nextIdx < guidedRun.segments.length) {
        const next = guidedRun.segments[nextIdx];
        const nextDur = Math.round(next.duration * 60);
        const nextDurStr = nextDur >= 60 ? `${Math.floor(nextDur / 60)}m` : `${nextDur}s`;
        document.getElementById("gr-next-segment").textContent = guidedRun.session && guidedRun.session.mystery
            ? "Next: ???" : `Next: ${segmentLabel(next)} — ${nextDurStr}`;
    } else {
        document.getElementById("gr-next-segment").textContent = "Final segment!";
    }
}

function pauseGuidedRun() {
    if (!guidedRun) return;
    clearInterval(guidedRun.segmentInterval);
    guidedRun._pauseStart = Date.now();
}

function resumeGuidedRun() {
    if (!guidedRun || !guidedRun._pauseStart) return;
    guidedRun.segmentPausedElapsed += (Date.now() - guidedRun._pauseStart) / 1000;
    delete guidedRun._pauseStart;
    guidedRun.segmentInterval = setInterval(() => updateGuidedRunUI(), 500);
}

function completeGuidedRun() {
    if (!guidedRun || guidedRun.completing) return;
    guidedRun.completing = true;
    clearInterval(guidedRun.segmentInterval);
    finishCoach(runElapsedMs());

    speakText("Workout complete! Great job!");

    // Mark session complete in course progress
    markGuidedSessionComplete(guidedRun.courseId, guidedRun.level, guidedRun.sessionIndex).then(() => {
        document.getElementById("guided-run-panel").style.display = "none";
        guidedRun = null;

        // Stop the run
        stopRun();
    });
}

function markGuidedSessionComplete(courseId, level, sessionIndex) {
    return getCourseProgress(courseId).then(progress => {
        if (!progress || progress.level !== level) return;
        if (progress.completedSessions.find(s => s.sessionIndex === sessionIndex)) return;
        progress.completedSessions.push({ sessionIndex, date: Date.now() });
        const course = COURSES.find(c => c.id === courseId);
        const total = course.levels[progress.level].sessions.length;
        if (progress.completedSessions.length >= total) progress.status = "completed";
        return saveCourseProgress(progress);
    });
}
