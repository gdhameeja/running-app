// run-screen.js — What you see of a run: the map, the full-screen run view with
// its ghost and guided panels, the in-app lock, the bar a minimised run leaves
// on top of the tabs, the finished run's summary, and the GPS line on the Run
// tab before you start. It shows `currentRun` (run-tracker.js) and never changes it.
//
// The run screen is "running"/"paused" while a run is going, then "finished"
// with its summary. Back (or the chevron) minimises a live run to the bar; it
// keeps going.

let map, userMarker, pathLine, gapLine, ghostMarker = null;
let clockInterval = null;
let summaryRunId = null;
let homeGpsWatch = null;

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

function placeMap(slotId) {
    const slot = document.getElementById(slotId);
    const el = document.getElementById("map");
    if (el.parentNode !== slot) slot.appendChild(el);
    if (map) setTimeout(() => map.invalidateSize(), 50);
}

function redrawPath() {
    const r = currentRun;
    pathLine.setLatLngs([...r.pathSegments, r.currentSegment]);
    gapLine.setLatLngs(r.gapCoords);
    const last = r.currentSegment[r.currentSegment.length - 1];
    if (last) {
        userMarker.setLatLng(last);
        map.setView(last, Math.max(map.getZoom(), 15));
    }
    document.getElementById("distance").textContent = (r.distance / 1000).toFixed(2);
}

// One more point on the line you're drawing
function drawNewPoint(point) {
    pathLine.setLatLngs([...currentRun.pathSegments, currentRun.currentSegment]);
    userMarker.setLatLng(point);
    map.setView(point);
}

// ─── The run screen ──────────────────────────────────────────────────────────

function runScreen() { return document.getElementById("run-screen"); }

function isRunScreenOpen() { return runScreen().style.display !== "none"; }

function setRunScreenState(state) {
    runScreen().dataset.state = state;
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
    if (isRunScreenOpen()) return minimiseRunScreen(false);
    // Already minimised: its panels would still be there for the next run
    resetRunScreen();
    renderRunBar();
}

function resetRunScreen() {
    summaryRunId = null;
    document.getElementById("rs-summary").innerHTML = "";
    document.getElementById("guided-run-panel").style.display = "none";
    document.getElementById("ghost-panel").style.display = "none";
    if (pathLine) pathLine.setLatLngs([]);
    if (gapLine) gapLine.setLatLngs([]);
}

// A blank run screen for the run that's starting
function showNewRunScreen(justRun) {
    runScreen().classList.toggle("just-run", justRun);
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
    removeGhostMarker();
}

// Pause, finish and lock work only while a run is going
function setRunButtons(on) {
    document.getElementById("pause").disabled = !on;
    document.getElementById("stop").disabled = !on;
    document.getElementById("lock-screen").disabled = !on;
}

// Back to how it was before the run (the run is over)
function resetRunControls() {
    hideLockOverlay();
    renderKeepGoing();
    updateGpsStatus(null);
    renderCurrentPace();
    removeGhostMarker();
    setRunButtons(false);
    document.getElementById("start").disabled = false;
    renderPauseButton(false);
    document.getElementById("ghost-panel").style.display = "none";
    document.getElementById("guided-run-panel").style.display = "none";
}

function renderRunBar() {
    const bar = document.getElementById("run-bar");
    const show = isRunLive() && !isRunScreenOpen();
    bar.style.display = show ? "flex" : "none";
    if (show) {
        document.getElementById("run-bar-text").textContent =
            `${currentRun.paused ? "Paused" : currentRun.activity === "walk" ? "Walking" : "Running"} · ${(currentRun.distance / 1000).toFixed(2)} km · ${document.getElementById("time").textContent}`;
    }
}

function renderPauseButton(paused) {
    document.getElementById("pause").innerHTML = paused
        ? '<span class="material-icons">play_arrow</span><span class="btn-label">Resume</span>'
        : '<span class="material-icons">pause</span><span class="btn-label">Pause</span>';
    runScreen().dataset.state = paused ? "paused" : "running";
    renderCurrentPace();
}

function updateGpsStatus(accuracy, lost = false) {
    const el = document.getElementById("gps-status");
    if (lost) { el.textContent = "No GPS signal — distance isn't counting"; el.className = "gps-weak"; return; }
    if (accuracy == null) { el.textContent = ""; el.className = ""; return; }
    const good = accuracy <= MAX_ACCURACY_M;
    el.textContent = good ? `GPS ±${Math.round(accuracy)} m` : `Weak GPS ±${Math.round(accuracy)} m — waiting for a better signal`;
    el.className = good ? "gps-good" : "gps-weak";
}

// Pace right now from the smoothed speed. Blank when you're paused, standing
// (slower than ~20 min/km) or the last fix is stale.
function renderCurrentPace() {
    const s = currentRun.speed;
    const live = s && !currentRun.paused && Date.now() - s.at < 5000 && s.mps >= 0.8;
    document.getElementById("current-pace").textContent = live ? formatPace(1000 / s.mps) : "--:--";
}

// The time and average pace tick every second between the service's updates
function startClock() {
    stopClock();
    clockInterval = setInterval(() => {
        const elapsed = runElapsedMs() / 1000;
        document.getElementById("time").textContent = formatDuration(elapsed);
        if (currentRun.distance > 0) document.getElementById("pace").textContent = formatPace(elapsed / (currentRun.distance / 1000));
        renderCurrentPace();
        if (currentRun.ghost) updateGhostPanel();
        updateLockOverlay();
        renderRunBar();
    }, 1000);
}

function stopClock() {
    clearInterval(clockInterval);
    clockInterval = null;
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

// "Keep going?" once the workout or race is over, over whatever is on screen.
// With the in-app lock on, the button needs a hold, so a pocket can't press it.
function renderKeepGoing() {
    const ms = currentRun.offerMs;
    const box = document.getElementById("keep-going");
    box.style.display = ms == null ? "none" : "flex";
    if (ms == null) return;
    // The lock and the AR view go fullscreen, which hides everything outside them
    const home = document.fullscreenElement || document.body;
    if (box.parentNode !== home) home.appendChild(box);
    document.getElementById("kg-seconds").textContent = Math.ceil(ms / 1000);
    document.getElementById("kg-label").textContent = isLocked() ? "Hold to keep going" : "Keep going";
}

(function initKeepGoing() {
    const btn = document.getElementById("kg-yes");
    let timer = null;
    const cancel = () => {
        clearTimeout(timer);
        timer = null;
        btn.classList.remove("holding");
    };
    btn.addEventListener("pointerdown", () => {
        if (!isLocked()) return;
        btn.classList.add("holding");
        timer = setTimeout(() => { cancel(); keepGoing(); }, 1000);
    });
    ["pointerup", "pointerleave", "pointercancel"].forEach(ev => btn.addEventListener(ev, cancel));
    btn.addEventListener("contextmenu", e => e.preventDefault());
    btn.addEventListener("click", () => { if (!isLocked()) keepGoing(); });
    // Inside the lock, a press here isn't a press to unlock
    document.getElementById("keep-going").addEventListener("pointerdown", e => e.stopPropagation());
    document.addEventListener("fullscreenchange", renderKeepGoing);
})();

document.getElementById("start").addEventListener("click", startRun);
document.getElementById("pause").addEventListener("click", togglePause);
document.getElementById("run-bar").addEventListener("click", openRunScreen);
document.getElementById("rs-minimise").addEventListener("click", () => minimiseRunScreen(false));
document.getElementById("rs-done-btn").addEventListener("click", () => closeRunScreen());
document.getElementById("rs-details").addEventListener("click", () => { if (summaryRunId) openRunDetail(summaryRunId); });

window.addEventListener("popstate", () => {
    // Back from the run detail page lands on the run screen's entry: stay
    if (history.state && history.state.runScreen) return;
    if (isRunScreenOpen()) minimiseRunScreen(true);
});

// ─── The finished run ────────────────────────────────────────────────────────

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
                : `${ordinal(r.rank)} of ${n} on ${escapeHtml(r.route.name)} (best ${formatDuration(Math.round(r.route.ranked.entries[0].timeMs / 1000))})`);
        }
        if (run.guided) {
            const rep = RunAnalysis.guidedReport(run, run.guided, RunAnalysis.fiveKOnDay(runs, run));
            if (rep && rep.judged) lines.push(`Workout: ${rep.onTarget} of ${rep.judged} segments on target.`);
        }
        const tune = TuneInPlanner.result(run);
        if (tune && tune.mode === "further") {
            const km = (m) => (Math.round(m / 100) / 10).toFixed(1);
            const verdict = tune.held ? "held it, so next time goes further 🎯" : tune.finished ? "it faded a little, so next time is the same distance" : "ended early";
            if (tune.pace) lines.push(`Further: ${km(tune.metres)} of ${km(tune.targetM)} km at ${formatPace(tune.pace)} /km (aim ${formatPace(tune.target)}) · ${verdict}.`);
        } else if (tune && tune.pace) {
            const verdict = tune.ratio <= 1.01 ? "nailed it 🎯" : tune.ratio <= 1.04 ? "close" : tune.reps ? "a tough one" : "a tough one; next time adjusts";
            if (tune.reps) lines.push(`Intervals: ${tune.reps.done} of ${tune.reps.of} reps at ${formatPace(tune.pace)} /km vs target ${formatPace(tune.target)} · ${verdict}.`);
            else lines.push(`Tune-In main set: ${formatPace(tune.pace)} /km vs target ${formatPace(tune.target)} · ${verdict}${tune.finished ? "" : " (ended early)"}.`);
        }
        const extra = summaryElement.querySelector(".summary-extra");
        if (extra) extra.innerHTML = lines.join("<br>"); // gone if you've already tapped Done
        Today.render();
    }).catch(() => {});
}

// ─── Ghost race panel ────────────────────────────────────────────────────────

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

function removeGhostMarker() {
    if (ghostMarker) { map.removeLayer(ghostMarker); ghostMarker = null; }
}

// The service speaks the race; this draws it
function updateGhostPanel() {
    const ghost = currentRun.ghost;
    if (!ghost) return;

    const elapsedMs = runElapsedMs();
    const distance = currentRun.distance;
    const ghostDist = getGhostDistanceAtTime(ghost.ghostTimeSeries, elapsedMs);

    document.getElementById("ghost-your-dist").textContent = (distance / 1000).toFixed(2) + " km";
    document.getElementById("ghost-ghost-dist").textContent = (ghostDist / 1000).toFixed(2) + " km";

    const ghostPos = getGhostPositionAtTime(ghost.ghostTimeSeries, elapsedMs);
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

    if (distance > 50) {
        const yourPaceSec = (elapsedMs / 1000) / (distance / 1000);
        document.getElementById("ghost-your-pace").textContent = formatTime(Math.floor(yourPaceSec)) + " /km";
    }

    const targetDist = ghost.targetM;
    const yourFinished = distance >= targetDist;
    const ghostFinished = ghostDist >= targetDist;

    const diff = distance - ghostDist;
    const diffEl = document.getElementById("ghost-diff");

    if (ghost.finished) return;
    if (yourFinished) {
        ghost.finished = true;
        const ghostTimeMs = getGhostTimeAtDistance(ghost.ghostTimeSeries, targetDist);
        // The service called it as you crossed the line; the page may only be looking later
        const ahead = ghostTimeMs !== null && elapsedMs < ghostTimeMs;
        if (ghost.won != null ? ghost.won : ahead) {
            diffEl.textContent = ahead ? `You beat your ghost by ${formatTime(Math.round((ghostTimeMs - elapsedMs) / 1000))}!` : "You beat your ghost!";
            diffEl.className = "ghost-diff-bar ahead";
        } else {
            diffEl.textContent = "Ghost wins this time. Keep pushing!";
            diffEl.className = "ghost-diff-bar behind";
        }
        return;
    }

    if (ghostFinished && !yourFinished) {
        const remaining = ((targetDist - distance) / 1000).toFixed(2);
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

// ─── Guided run panel ────────────────────────────────────────────────────────
// The service runs the segments and reports where you are; this draws them.

const SEGMENT_NAMES = {
    warmup: "Warm up", cooldown: "Cool down", run: "Run",
    sprint: "Sprint", jog: "Jog", walk: "Walk", rest: "Rest",
    play: "Play", stride: "Stride"
};

function segmentLabel(seg) {
    return seg.label || SEGMENT_NAMES[seg.type] || seg.type;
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
    renderCoach();
    document.getElementById("gr-segment-count").textContent = `${sess.segments.length} segments total`;
    document.getElementById("gr-segment-progress").style.width = "0%";
}

function hideGuidedPanel() {
    document.getElementById("guided-run-panel").style.display = "none";
}

// The coach box in the guided panel: the pace to aim for and yours right now
function renderCoach() {
    const box = document.getElementById("gr-coach");
    const st = currentRun.guided && currentRun.guided.coachState;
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

// Draws the current segment with `remaining` seconds left, or `metres` if it goes by distance.
function renderGuidedPanel(remaining, metres = null) {
    const guided = currentRun.guided;
    const seg = guided.segments[guided.currentSegmentIndex];
    const durationSec = Math.round(seg.duration * 60);

    document.getElementById("guided-run-panel").className = `seg-${seg.type}`;
    document.getElementById("gr-segment-type").textContent = segmentLabel(seg).toUpperCase();
    // Games and strides show what to do; paced segments show it in the coach box
    const intensity = document.getElementById("gr-segment-intensity");
    intensity.textContent = (seg.type === "play" || seg.type === "stride") && seg.say ? seg.say : seg.intensity;
    const chase = guided.chase;
    if (seg.game === "chase" && chase) {
        intensity.textContent = chase.caught ? `${chase.chaser} caught you. Next time!` : `${chase.chaser} is ${Math.max(0, chase.gap)} m behind you`;
    }
    intensity.style.display = seg.pace != null ? "none" : "";
    renderCoach();

    const remMins = Math.floor(remaining / 60);
    const remSecs = Math.floor(remaining % 60);
    document.getElementById("gr-time-remaining").textContent = metres != null
        ? `${Math.round(metres / 10) * 10} m` : `${remMins}:${remSecs.toString().padStart(2, "0")}`;

    const pct = metres != null ? (1 - metres / seg.distanceM) * 100 : durationSec > 0 ? ((durationSec - remaining) / durationSec) * 100 : 100;
    document.getElementById("gr-segment-progress").style.width = pct + "%";

    document.getElementById("gr-segment-count").textContent =
        `Segment ${guided.currentSegmentIndex + 1} of ${guided.segments.length}`;

    const nextIdx = guided.currentSegmentIndex + 1;
    if (nextIdx < guided.segments.length) {
        const next = guided.segments[nextIdx];
        const nextDur = Math.round(next.duration * 60);
        const nextDurStr = RunAnalysis.segmentMetres(next) || (nextDur >= 60 ? `${Math.floor(nextDur / 60)} min` : `${nextDur}s`);
        document.getElementById("gr-next-segment").textContent = guided.session && guided.session.mystery
            ? "Next: ???" : `Next: ${segmentLabel(next)} — ${nextDurStr}`;
    } else {
        document.getElementById("gr-next-segment").textContent = "Final segment!";
    }
}

// ─── In-app lock ─────────────────────────────────────────────────────────────
// A black screen that ignores touches, so the phone can ride in a pocket with
// the run still on screen.

let lockHoldTimer = null;

function showLockOverlay() {
    const overlay = document.getElementById("lock-overlay");
    overlay.style.display = "flex";
    updateLockOverlay();
    if (overlay.requestFullscreen) overlay.requestFullscreen().catch(() => {});
}

function isLocked() {
    return document.getElementById("lock-overlay").style.display === "flex";
}

function hideLockOverlay() {
    document.getElementById("lock-overlay").style.display = "none";
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

function updateLockOverlay() {
    const overlay = document.getElementById("lock-overlay");
    if (overlay.style.display !== "flex") return;
    const { guided, ghost } = currentRun;
    document.getElementById("lock-distance").textContent = (currentRun.distance / 1000).toFixed(2);
    document.getElementById("lock-time").textContent = document.getElementById("time").textContent;
    document.getElementById("lock-pace").textContent = document.getElementById("pace").textContent;
    document.getElementById("lock-current-pace").textContent = document.getElementById("current-pace").textContent;
    document.getElementById("lock-ghost").textContent = ghost ? document.getElementById("ghost-diff").textContent : "";
    document.getElementById("lock-guided").textContent = guided && guided.currentSegmentIndex >= 0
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

// ─── GPS line on the Run tab ─────────────────────────────────────────────────
// Watches GPS only while the Run tab is on screen and no run is going, so you
// can see when it's locked on before you start.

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
