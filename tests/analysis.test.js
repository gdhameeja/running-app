// analysis.test.js — Run analysis: ghosts, splits, routes, hills, heat, heart rate, editing a run (analysis.js)

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");

// ─── Run Analysis Tests ──────────────────────────────────────────────────────

console.log("\n=== Run Analysis Tests ===\n");

const RA = RunAnalysis;
const M_LAT = 1 / 111195;

// A run north at 4 m/s (one fix per second) with a 30 s stop at 500 m
function straightTrack(totalM, speed = 4, stopAt = null, stopMs = 0, lng = 77.59, bearingLat = 1) {
    const track = [];
    let t = 1000, d = 0;
    while (d <= totalM) {
        track.push([t, d, 12.97 + bearingLat * d * M_LAT, lng, speed, 0]);
        if (stopAt != null && d === stopAt) t += stopMs;
        t += 1000; d += speed;
    }
    return track;
}

(function testEvenPaceGhost() {
    const ts = RA.evenPaceSeries(5000, 25 * 60000);
    assertApprox(RA.timeAtDistance(ts, 5000), 1500000, 0.01, "Target ghost: 5K in exactly 25:00");
    assertApprox(RA.distanceAtTime(ts, 750000), 2500, 0.01, "Target ghost: halfway at 12:30");
    assertApprox(RA.distanceAtTime(ts, 2000000), 5000, 0.01, "Target ghost waits at the finish");
    assertApprox(RA.timeAtDistance(RA.evenPaceSeries(1609, 360000), 1609), 360000, 0.01, "Odd distance ends exactly on target");
})();

(function testDenseHelpersMatchLinear() {
    const ts = RA.seriesFromTrack(straightTrack(2000, 4, 500, 30000));
    assertApprox(RA.timeAtDistance(ts, 400), 101000, 0.01, "Binary search: time at 400 m");
    assertApprox(RA.distanceAtTime(ts, 140000), 500, 0.01, "Standing still during the stop");
    const p = RA.pointAtDistance(ts, 1002);
    assertApprox((p[0] - 12.97) / M_LAT, 1002, 0.05, "Position at a distance");
    const sparse = RA.sparseSeries(ts);
    assert(sparse.length === 20 && sparse[4].distance === 500 && sparse[4].lat != null, "Sparse copy: every 100 m with coordinates");
})();

(function testSplitsAndStops() {
    const track = straightTrack(2400, 4, 500, 30000);
    const ts = RA.seriesFromTrack(track);
    const last = track[track.length - 1];
    const splits = RA.kmSplits(ts, last[1], last[0]);
    assert(splits.length === 3 && splits[2].partial, "Two full km plus a partial");
    assertApprox(splits[0].timeMs, 1000 + 250000 + 30000, 1, "First km includes the stop");
    assertApprox(splits[1].paceSec, 250, 0.01, "Second km at 4 m/s: 4:10/km");
    const stops = RA.findStops(track);
    assert(stops.length === 1 && stops[0].distance === 500 && stops[0].durationMs === 31000, "One 31 s stop at 500 m");
    const gapTrack = [[0, 0, 12.97, 77.59], [60000, 300, 12.973, 77.59]];
    assert(RA.findStops(gapTrack).length === 0, "A GPS gap (distance covered) is not a stop");
    const segs = RA.paceSegments(track);
    assert(segs.some(s => s.kind === "stop") && segs.filter(s => s.kind === "run").every(s => Math.abs(s.paceSec - 250) < 1),
        "Pace segments: steady 4:10/km, the stop marked");
})();

(function testRouteMatching() {
    const run = (id, track) => ({ runId: id, startTime: id, endTime: id + 1, distance: track[track.length - 1][1], time: track[track.length - 1][0] / 1000, track });
    const a = run(1, straightTrack(3000, 4));
    const b = run(2, straightTrack(3020, 3.2, null, 0, 77.59 + 0.0002)); // ~22 m east, slower, a bit longer
    const c = run(3, straightTrack(3000, 4, null, 0, 77.60));           // ~1 km east: another route
    const d = run(4, straightTrack(3000, 4).map(p => [p[0], p[1], 12.97 + (3000 - p[1]) * M_LAT, p[3]])); // same road, reversed
    const e = run(5, straightTrack(6000, 4));                           // twice as long
    assert(RA.sameRoute(RA.routeSignature(a), RA.routeSignature(b)), "Same road, 22 m apart, different pace: same route");
    assert(!RA.sameRoute(RA.routeSignature(a), RA.routeSignature(c)), "A parallel road 1 km away: different route");
    assert(!RA.sameRoute(RA.routeSignature(a), RA.routeSignature(d)), "Same road the other way: different route");
    assert(!RA.sameRoute(RA.routeSignature(a), RA.routeSignature(e)), "Much longer run: different route");
    const groups = RA.groupRoutes([a, b, c, d, e], new Map());
    assert(groups.length === 4 && groups[0].runs.length === 2, "Grouping: a+b together, the rest alone");
    const ranked = RA.rankRoute(groups[0]);
    assert(ranked.distance === 3000 && ranked.entries[0].run.runId === 1, "Ranking over the shorter distance: faster run first");
    const old = { runId: 9, startTime: 9, endTime: 10, distance: 3000, time: 750,
        pathSegments: [straightTrack(3000, 4).map(p => [p[2], p[3]])], timeSeries: [] };
    assert(RA.sameRoute(RA.routeSignature(a), RA.routeSignature(old)), "Older runs match using their saved path");
})();

(function testGuidedReport() {
    // 5 s countdown, 1 min easy, 1 min hard, 1 min rest; 5K pace 5:00/km. You change
    // pace 4 s after each cue, as on real runs
    const guided = { segments: [
        { type: "run", duration: 1, intensity: "Conversational pace" },
        { type: "run", duration: 1, intensity: "90% max effort" },
        { type: "rest", duration: 1, intensity: "Complete rest" },
    ] };
    const track = [];
    let d = 0;
    for (let t = 0; t <= 185000; t += 1000) {
        const speed = t < 69000 ? 2.8 : t < 129000 ? 3.4 : 0;
        track.push([t, d, 12.97 + d * M_LAT, 77.59]);
        d += speed;
    }
    const run = { time: 185, distance: d, track };
    const rep = RA.guidedReport(run, guided, 300);
    assert(rep.rows[0].status === "ok", "Easy at 5:57/km with a 5:00 5K pace: on target (5:54–7:30)");
    assert(rep.rows[1].status === "ok", "1 min hard at 4:54/km: on target (4:15–5:00)");
    assert(rep.rows[2].status === "ok", "Rest: stood still");
    assert(rep.onTarget === 3 && rep.judged === 3, "3 of 3 on target");
    const fast = RA.guidedReport(run, guided, 360);
    assert(fast.rows[1].status === "fast", "Same run with a 6:00 5K pace: the hard bit was too fast");
    const slow = RA.guidedReport(run, guided, 280);
    assert(slow.rows[1].status === "slow", "Same run with a 4:40 5K pace: the hard bit was too slow");
    assert(RA.segmentTarget({ type: "run", duration: 4, intensity: "90-95% HRmax" }).range[0] === 0.95, "Longer hard reps: around 5K-10K pace");
    // A 30 s walk straight after a burst: the burst runs on for 4 s after the cue
    const bw = { segments: [{ type: "stride", duration: 0.25, label: "Burst" }, { type: "walk", duration: 0.5 }, { type: "run", duration: 1, intensity: "Easy" }] };
    const wt = [];
    let wd = 0;
    for (let t = 0; t <= 115000; t += 1000) {
        wt.push([t, wd, 12.97 + wd * M_LAT, 77.59]);
        wd += t < 9000 ? 2.5 : t < 24000 ? 4.2 : t < 54000 ? 1.5 : 2.5;
    }
    const walked = RA.guidedReport({ time: 115, distance: wd, track: wt }, bw, 300);
    assert(walked.rows[1].status === "ok", `Walk after a burst: judged from when you slowed (${Math.round(walked.rows[1].paceSec)} s/km)`);
    assert(Math.abs(walked.rows[0].paceSec - 1000 / 4.2) < 3, "The burst: timed from when you got going");
    const strolled = RA.guidedReport({ time: 65, distance: 65, track: Array.from({ length: 66 }, (_, i) => [i * 1000, i, 12.97 + i * M_LAT, 77.59]) },
        { segments: [{ type: "cooldown", duration: 0.5, intensity: "Easy jog" }, { type: "walk", duration: 0.5 }] }, 300);
    assert(strolled.rows.every(r => r.status === "ok"), "A cool-down or a walk at 16:40 /km isn't too slow");
    const cut = RA.guidedReport({ time: 90, distance: 250, track: track.filter(p => p[0] <= 90000) }, guided, 300);
    assert(cut.rows[1].partial && cut.rows[2].status === "skipped", "Stopped early: partial and skipped segments");
    assert(RA.segmentTarget({ type: "run", intensity: "Comfortably hard — short phrases only" }).kind === "tempo"
        && RA.segmentTarget({ type: "run", intensity: "Hard, 5K race pace" }).kind === "5k"
        && RA.segmentTarget({ type: "run", intensity: "Zone 2: 60-70% max HR" }).kind === "easy"
        && RA.segmentTarget({ type: "run", intensity: "90-95% HRmax" }).kind === "hard", "Intensity text maps to targets");
})();

(function testParsing() {
    assert(RA.parseDuration("24:59") === 1499000 && RA.parseDuration("1:05:00") === 3900000, "Parses mm:ss and h:mm:ss");
    assert(RA.parseDuration("24:75") === null && RA.parseDuration("abc") === null && RA.parseDuration("") === null, "Rejects bad times");
    assert(RA.parseDuration("25") === 1500000 && RA.parseDuration("2459") === 1499000 && RA.parseDuration("245") === 165000,
        "Digits only (number pad): 25 = 25:00, 2459 = 24:59, 245 = 2:45");
    assert(RA.parseDuration("10500") === 3900000 && RA.parseDuration("14500") === 6300000 && RA.parseDuration("2475") === null,
        "Digits only with hours: 10500 = 1:05:00; 2475 rejected");
    assert(RA.formatDistance(5000) === "5K" && RA.formatDistance(5230) === "5.23 km", "Distance labels");
    const runs = [{ endTime: 1, startTime: 1000, distance: 10000, time: 3000 }];
    assertApprox(RA.fiveKPace(runs, 2000), 3000 * Math.pow(0.5, 1.06) / 5, 0.01, "Riegel 5K pace from a 10K");
})();

(function testBestEfforts() {
    // 2 km at 6:00/km, then 1 km at 4:00/km, then 1 km at 6:00/km; one fix every 3 m
    const track = [];
    let t = 2000;
    for (let d = 0; d <= 4000; d += 3) {
        track.push([Math.round(t), d, 12.97 + d * M_LAT, 77.59]);
        t += 3 * (d >= 2000 && d < 3000 ? 0.24 : 0.36) * 1000;
    }
    const run = { startTime: 1, endTime: 2, distance: 4000, time: t / 1000, track };
    const e1 = RA.runBestEffort(run, 1000);
    assertApprox(e1.timeMs, 240000, 1500, "Best 1K is the fast kilometre in the middle (4:00)");
    assertApprox(e1.startM, 2000, 6, "...and it starts 2 km in");
    const e3 = RA.runBestEffort(run, 3000);
    assertApprox(e3.timeMs, 960000, 2000, "Best 3K: 2 km slow + the fast km = 16:00, not the start");
    assert(RA.runBestEffort(run, 5000) === null, "No 5K effort in a 4 km run");

    const noData = RA.runBestEffort({ distance: 5000, time: 1500 }, 1000);
    assert(noData.even && noData.timeMs === 300000, "No timing data: even pace at the run's average");

    // 100 m splits from older runs start at 100 m; the start line is added back
    const splits = [];
    for (let d = 100; d <= 1000; d += 100) splits.push({ distance: d, time: d * 300 });
    const old = { distance: 1050, time: 316, timeSeries: splits };
    const full = RA.completeSeries(old);
    assert(full[0].distance === 0 && full[0].time === 0 && full[full.length - 1].distance === 1050, "Older runs: series gets its start and finish");
    assertApprox(RA.runBestEffort(old, 1000).timeMs, 300000, 1, "Older runs: best 1K from their splits");

    const slice = RA.sliceSeries(RA.completeSeries(run), e1.startM);
    assert(slice[0].distance === 0 && slice[0].time === 0 && slice[0].lat != null, "Sliced ghost starts at 0 m, 0 s, with a position");
    assertApprox(RA.timeAtDistance(slice, 1000), e1.timeMs, 1, "Sliced ghost runs the fast km in the PB time");
})();


// ─── Hills, heat, heart rate, readiness ──────────────────────────────────────

console.log("\n=== Run Data Tests ===\n");

(function testHillsAndHeat() {
    assertApprox(RA.minettiFactor(0), 1, 1e-9, "Flat costs what flat costs");
    assert(RA.minettiFactor(0.05) > 1.25 && RA.minettiFactor(-0.05) < 0.8 && RA.minettiFactor(-0.25) > RA.minettiFactor(-0.2),
        "Uphill costs more, gentle downhill less, steep downhill more again (braking)");
    const flat = { elevation: { points: [[0, 10], [1000, 10]] } };
    const hill = { elevation: { points: [[0, 10], [500, 35], [1000, 10]] } }; // 5% up, 5% down
    assertApprox(RA.flatMetres(flat, 0, 1000), 1000, 1e-6, "Flat route: flat metres = metres");
    assert(RA.flatMetres(hill, 0, 1000) > 1000, `Up and back down costs more than flat (${RA.flatMetres(hill, 0, 1000).toFixed(0)} m)`);
    assertApprox(RA.flatMetres({}, 0, 800), 800, 1e-9, "No elevation data: just the distance");
    assert(RA.heatSlowdown(null) === 0 && RA.heatSlowdown({ feelsC: 15 }) === 0, "Cool or unknown weather: no allowance");
    assertApprox(RA.heatSlowdown({ feelsC: 33 }), 0.06, 1e-9, "33°C feels-like: 6% slower is expected");
    assert(RA.heatSlowdown({ tempC: 50 }) === 0.1, "Heat allowance is capped at 10%");
})();

(function testPausesHeartRateCadence() {
    // Paused for 60 s after 120 s of moving time
    const run = {
        startTime: 0, time: 300, pauses: [[120000, 60000]],
        hr: { samples: [[60000, 120], [100000, 130], [150000, 90], [200000, 160], [240000, 170]] },
        steps: [[0, 0], [60000, 170], [120000, 340], [180000, 520], [240000, 700]],
    };
    assert(RA.wallOffset(run, 60000) === 60000 && RA.wallOffset(run, 180000) === 240000, "Moving time maps to clock time across a pause");
    const hr = RA.hrBetween(run, 120000, 200000);
    assert(hr && hr.n === 2 && hr.avg === 165, "Heart rate for a stretch skips samples from the pause");
    assertApprox(RA.cadenceBetween(run, 120000, 240000), 180, 1e-9, "Cadence over a stretch from step samples");
})();


// ─── Editing a run, VO2max, GPS warnings ─────────────────────────────────────

console.log("\n=== Run Editing Tests ===\n");


(function testTrimRun() {
    const run = sampleRun();
    const t = RA_TRIM(run, 300500);
    assert(t.track.length === 301 && t.distance === 900 && t.time === 300, "Trim: cuts at the last fix before the mark");
    assertApprox(t.pace, 300 / 0.9, 0.01, "Trim: pace worked out again");
    assert(t.endTime === run.startTime + 360000, "Trim: end time counts the pause before the cut");
    assert(t.raw.length === 301 && t.steps.length === 2 && t.coachLog.length === 1, "Trim: raw fixes, steps and spoken cues cut too");
    assert(t.pathSegments.length === 2 && t.pathSegments.flat().length === 301, "Trim: the drawn path keeps its segments and matches the track");
    assert(t.hr.samples.length === 2 && t.hr.max === 140 && t.hr.avg === 130, "Trim: heart rate worked out from what's left");
    assert(!t.elevation && !t.derived, "Trim: the old hill profile and summary go");
    assert(t.estimatedDistance === 900, "Trim: estimated distance can't exceed the distance");
    assert(run.track.length === 600 && run.distance === 1797, "Trim: the run passed in isn't changed");
    assert(RA_TRIM(run, 600000) === null, "Trim past the end: nothing to do");
    assert(RA_TRIM(run, 0) === null, "Trim to nothing: refused");
    assert(RA_TRIM({ timeSeries: [] }, 100) === null, "Old run without a track: can't be trimmed");
})();

function RA_TRIM(run, ms) { return RunAnalysis.trimRun(run, ms); }

(function testVo2max() {
    const now = Date.UTC(2026, 9, 1);
    const run = (km, min, daysAgo = 3) => ({ endTime: 1, startTime: now - daysAgo * 86400000, distance: km * 1000, time: min * 60, pace: min * 60 / km });
    assertApprox(RunAnalysis.vo2max([run(5, 20)], now), 49.8, 0.3, "5K in 20:00: VO2max about 50 (Daniels)");
    assertApprox(RunAnalysis.vo2max([run(5, 30)], now), 30.8, 0.4, "5K in 30:00: VO2max about 31");
    assert(RunAnalysis.vo2max([run(2, 24)], now) === null, "A 12-minute walk says nothing about VO2max");
    assert(RunAnalysis.vo2max([run(5, 20, 30), run(1.5, 12, 1)], now) >= 49, "A recent easy jog doesn't drag it down");
    assert(RunAnalysis.vo2max([], now) === null, "No runs: none");
})();

(function testCarIsNotAPb() {
    const { findBestEfforts } = require("../performance.js");
    const car = { startTime: 2, endTime: 3, distance: 6000, time: 600, pace: 100 };
    const real = { startTime: 1, endTime: 2, distance: 5000, time: 1500, pace: 300 };
    assert(findBestEfforts([car, real], [5])[5].run === real, "A car you forgot to stop for doesn't set a PB");
    assert(Math.abs(RunAnalysis.fiveKPace([car, real], 10) - 300) < 1, "Nor does it set your predicted 5K");
})();

// ─── Your usual kilometres, for the kilometre announcements ──────────────────

(function testUsualKmSplits() {
    const now = Date.UTC(2026, 11, 1);
    // A run whose kilometres take `secs` each, `daysAgo`, in `feelsC`
    const run = (daysAgo, secs, feelsC, extra = {}) => {
        const start = now - daysAgo * 86400000, ts = [];
        let t = 0;
        secs.forEach((s, i) => { for (let m = 100; m <= 1000; m += 100) ts.push({ distance: i * 1000 + m, time: Math.round((t + s * m / 1000) * 1000) }); t += s; });
        return Object.assign({ runId: start, startTime: start, endTime: start + t * 1000, distance: secs.length * 1000, time: t,
            timeSeries: ts, weather: feelsC == null ? undefined : { feelsC } }, extra);
    };
    const runs = [run(1, [420, 400, 410], 30), run(3, [430, 405, 400], 30), run(5, [410, 395, 405], 30), run(7, [440, 410], 30),
        run(2, [300, 300, 300], 30, { activity: "walk" })];
    const plain = RA.usualKmSplits(runs, now);
    assert(plain.length === 3 && plain[0] === 425 && plain[1] === 403,
        `Median of each kilometre over your runs, walks left out (${plain})`);
    assert(plain[2] === 405, "The third kilometre: 3 runs reached it");
    assert(RA.usualKmSplits(runs.slice(0, 2), now).length === 0, "Fewer than 3 runs: nothing to compare with");
    const cool = RA.usualKmSplits(runs, now, { feelsC: 20 });
    // 30°C feels-like is 4.8% slower than cool, 20°C 0.8%
    assert(cool[0] === Math.round(425 * 1.008 / 1.048), `A cooler day: your usual is quicker (${cool[0]} vs ${plain[0]})`);
    const old = [run(40, [500, 500, 500], 30), run(41, [500, 500, 500], 30), run(42, [500, 500, 500], 30), run(43, [500, 500, 500], 30)];
    // Last 6: the 4 recent ones and the 2 newest old ones (all 8 would give 470)
    assert(RA.usualKmSplits([...runs, ...old], now)[0] === 435, "Only your last 6 runs count");
})();

(function testEffortsFollowLateWeather() {
    const RA = RunAnalysis;
    const now = Date.UTC(2026, 10, 1);
    // Three even runs with a point every 100 m; the weather comes later
    const runs = [1, 2, 3].map(i => {
        const startTime = now - i * 86400000;
        return { runId: `late-${i}`, startTime, endTime: startTime + 1200000, distance: 4000, time: 1200, pace: 300,
            timeSeries: Array.from({ length: 41 }, (_, k) => ({ distance: k * 100, time: k * 30000 })) };
    });
    const before = RA.speedCurve(runs, now)(600);
    const hot = runs.map(r => Object.assign({}, r, { weather: { feelsC: 38 } }));
    assertApprox(before / RA.speedCurve(hot, now)(600), 1.08, 0.002, "Best efforts are counted again once a run's weather arrives");
})();

(function testGhostSliceAfterAPause() {
    const RA = require("../analysis.js");
    // 40 s waiting for GPS at 600 m after a pause, then quicker: the best km starts there
    const ts = [{ distance: 0, time: 0 }, { distance: 600, time: 240000 }, { distance: 600, time: 280000 }];
    for (let d = 700; d <= 2000; d += 100) ts.push({ distance: d, time: 280000 + (d - 600) * 300 });
    const best = RA.bestEffort(ts, 1000);
    assert(best.startM === 600 && best.timeMs === 300000, "Best km starts after the wait");
    assert(RA.timeAtDistance(RA.sliceSeries(ts, best.startM), 1000) === best.timeMs, "...and its ghost runs exactly that time");
    assert(JSON.stringify(RA.mergeSpans([[5, 9], [0, 6], [9, 12], [1, 2]])) === "[[0,9],[9,12]]", "Overlapping spans are joined, ones that only touch kept");
})();
