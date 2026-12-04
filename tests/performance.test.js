// performance.test.js — Pace, ghost interpolation and the week so far (performance.js)

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");
const { calcPaceTrend, weekSoFar, formatPace, getGhostDistanceAtTime, getGhostTimeAtDistance, getGhostPositionAtTime } = require("../performance.js");

// ─── Pace Calculation Tests ──────────────────────────────────────────────────

console.log("\n=== Pace Calculation Tests ===\n");

// Normal run: 5km in 25 minutes = 300 sec/km pace
(function testNormalRun() {
    const runs = [{ startTime: 1000000, distance: 5000, time: 1500, pace: 300 }];
    const trend = calcPaceTrend(runs);
    assert(trend.length === 1, "Normal run: included in trend");
    assertApprox(trend[0].pace, 5.0, 0.01, "Normal run: pace is 5.0 min/km");
})();

// Stationary GPS noise: 10m distance in 600 seconds = 60000 sec/km pace
(function testStationaryNoise() {
    const runs = [{ startTime: 1000000, distance: 10, time: 600, pace: 60000 }];
    const trend = calcPaceTrend(runs);
    assert(trend.length === 0, "Stationary noise: filtered out (distance < 500m)");
})();

// Very slow pace: 1km in 25 minutes = 1500 sec/km (25 min/km)
(function testVerySlowPace() {
    const runs = [{ startTime: 1000000, distance: 1000, time: 1500, pace: 1500 }];
    const trend = calcPaceTrend(runs);
    assert(trend.length === 0, "Very slow pace: filtered out (pace > 1200 = 20 min/km)");
})();

// Very fast pace: 1km in 1.5 minutes = 90 sec/km
(function testVeryFastPace() {
    const runs = [{ startTime: 1000000, distance: 1000, time: 90, pace: 90 }];
    const trend = calcPaceTrend(runs);
    assert(trend.length === 0, "Very fast pace: filtered out (pace < 120 = 2 min/km)");
})();

// Edge case: impossible pace 250 min/km = 15000 sec/km
(function testImpossiblePace() {
    const runs = [{ startTime: 1000000, distance: 1000, time: 15000, pace: 15000 }];
    const trend = calcPaceTrend(runs);
    assert(trend.length === 0, "Impossible pace (250 min/km): filtered out");
})();

// Valid slow pace: 1km in 12 minutes = 720 sec/km
(function testValidSlowPace() {
    const runs = [{ startTime: 1000000, distance: 1000, time: 720, pace: 720 }];
    const trend = calcPaceTrend(runs);
    assert(trend.length === 1, "Valid slow pace (12 min/km): included");
    assertApprox(trend[0].pace, 12.0, 0.01, "Valid slow pace: 12.0 min/km");
})();

// Valid fast pace: 1km in 3 minutes = 180 sec/km
(function testValidFastPace() {
    const runs = [{ startTime: 1000000, distance: 1000, time: 180, pace: 180 }];
    const trend = calcPaceTrend(runs);
    assert(trend.length === 1, "Valid fast pace (3 min/km): included");
    assertApprox(trend[0].pace, 3.0, 0.01, "Valid fast pace: 3.0 min/km");
})();

// Zero time
(function testZeroTime() {
    const runs = [{ startTime: 1000000, distance: 5000, time: 0, pace: 0 }];
    const trend = calcPaceTrend(runs);
    assert(trend.length === 0, "Zero time: filtered out");
})();

// ─── Ghost Interpolation Tests ───────────────────────────────────────────────

console.log("\n=== Ghost Interpolation Tests ===\n");

const ghostTimeSeries = [
    { distance: 1000, time: 300000, lat: 12.97, lng: 77.59 },
    { distance: 2000, time: 600000, lat: 12.98, lng: 77.60 },
    { distance: 3000, time: 900000, lat: 12.99, lng: 77.61 },
    { distance: 5000, time: 1500000, lat: 13.00, lng: 77.62 }
];

// Ghost distance at time=0
(function testGhostDistanceAtZero() {
    const dist = getGhostDistanceAtTime(ghostTimeSeries, 0);
    assertApprox(dist, 0, 0.1, "Ghost distance at t=0 is 0");
})();

// Ghost distance at exact midpoint (t=450000 = between 1km@300s and 2km@600s)
(function testGhostDistanceMidpoint() {
    const dist = getGhostDistanceAtTime(ghostTimeSeries, 450000);
    assertApprox(dist, 1500, 1, "Ghost distance at midpoint between 1km and 2km is 1500m");
})();

// Ghost distance at exact data point
(function testGhostDistanceExact() {
    const dist = getGhostDistanceAtTime(ghostTimeSeries, 600000);
    assertApprox(dist, 2000, 0.1, "Ghost distance at exact 600s is 2000m");
})();

// Ghost distance past end
(function testGhostDistancePastEnd() {
    const dist = getGhostDistanceAtTime(ghostTimeSeries, 2000000);
    assertApprox(dist, 5000, 0.1, "Ghost distance past end returns last distance");
})();

// Ghost time at distance=0 (extrapolate from first point)
(function testGhostTimeAtZeroDistance() {
    const time = getGhostTimeAtDistance(ghostTimeSeries, 0);
    assertApprox(time, 0, 1, "Ghost time at d=0 is 0");
})();

// Ghost time at exact midpoint distance (1500m)
(function testGhostTimeMidpoint() {
    const time = getGhostTimeAtDistance(ghostTimeSeries, 1500);
    assertApprox(time, 450000, 1, "Ghost time at 1500m is 450000ms");
})();

// Ghost time at end distance (5000m)
(function testGhostTimeAtEnd() {
    const time = getGhostTimeAtDistance(ghostTimeSeries, 5000);
    assertApprox(time, 1500000, 1, "Ghost time at 5000m is 1500000ms");
})();

// Ghost time past end (6000m) — should return null
(function testGhostTimePastEnd() {
    const time = getGhostTimeAtDistance(ghostTimeSeries, 6000);
    assert(time === null, "Ghost time past last distance returns null");
})();

// Empty time series
(function testGhostEmptySeries() {
    assert(getGhostDistanceAtTime([], 1000) === 0, "Empty series: distance is 0");
    assert(getGhostTimeAtDistance([], 1000) === null, "Empty series: time is null");
    assert(getGhostDistanceAtTime(null, 1000) === 0, "Null series: distance is 0");
    assert(getGhostTimeAtDistance(null, 1000) === null, "Null series: time is null");
})();

// ─── Ghost Position Interpolation Tests ──────────────────────────────────────

console.log("\n=== Ghost Position Interpolation Tests ===\n");

// Position at exact data point
(function testGhostPositionExact() {
    const pos = getGhostPositionAtTime(ghostTimeSeries, 300000);
    assert(pos !== null, "Position at t=300000 exists");
    assertApprox(pos[0], 12.97, 0.001, "Lat at first point");
    assertApprox(pos[1], 77.59, 0.001, "Lng at first point");
})();

// Position at midpoint
(function testGhostPositionMidpoint() {
    const pos = getGhostPositionAtTime(ghostTimeSeries, 450000);
    assert(pos !== null, "Position at midpoint exists");
    assertApprox(pos[0], 12.975, 0.001, "Lat interpolated at midpoint");
    assertApprox(pos[1], 77.595, 0.001, "Lng interpolated at midpoint");
})();

// Position at time=0 (before first point)
(function testGhostPositionAtZero() {
    const pos = getGhostPositionAtTime(ghostTimeSeries, 0);
    assert(pos !== null, "Position at t=0 exists (returns first point)");
    assertApprox(pos[0], 12.97, 0.001, "Lat at t=0");
})();

// Position past end
(function testGhostPositionPastEnd() {
    const pos = getGhostPositionAtTime(ghostTimeSeries, 2000000);
    assert(pos !== null, "Position past end exists (returns last point)");
    assertApprox(pos[0], 13.00, 0.001, "Lat at past-end");
    assertApprox(pos[1], 77.62, 0.001, "Lng at past-end");
})();

// No coordinates in time series
(function testGhostPositionNoCoords() {
    const noCoords = [{ distance: 1000, time: 300000 }];
    const pos = getGhostPositionAtTime(noCoords, 150000);
    assert(pos === null, "No position when time series lacks lat/lng");
})();

// Empty/null
(function testGhostPositionEmpty() {
    assert(getGhostPositionAtTime([], 1000) === null, "Empty series: no position");
    assert(getGhostPositionAtTime(null, 1000) === null, "Null series: no position");
})();

// ─── Dense Ghost Track Tests ─────────────────────────────────────────────────

console.log("\n=== Dense Ghost Track Tests ===\n");

function ghostSeriesFromTrack(track) {
    if (!track || track.length < 2) return null;
    return track.map(p => ({ time: p[0], distance: p[1], lat: p[2], lng: p[3] }));
}

(function testGhostReplaysStopAndSurge() {
    // First fix 2 s in; 100 m at 4 m/s, a 20 s stop at a crossing, then 50 m at 5 m/s
    const track = [[2000, 0, 12.97, 77.59, 0, null]];
    for (let t = 1; t <= 25; t++) track.push([2000 + t * 1000, t * 4, 12.97 + t * 4 / 111195, 77.59, 4, 0]);
    for (let t = 1; t <= 20; t++) track.push([27000 + t * 1000, 100, 12.97 + 100 / 111195, 77.59, 0, null]);
    for (let t = 1; t <= 10; t++) track.push([47000 + t * 1000, 100 + t * 5, 12.97 + (100 + t * 5) / 111195, 77.59, 5, 0]);
    const ts = ghostSeriesFromTrack(track);
    assert(ts.length === track.length && ts[0].lat === 12.97, "Track converts point for point");
    assertApprox(getGhostDistanceAtTime(ts, 1000), 0, 0.001, "Ghost waits at the start until its first fix");
    assertApprox(getGhostDistanceAtTime(ts, 14500), 50, 0.001, "Steady stretch: 50 m at 14.5 s");
    assertApprox(getGhostDistanceAtTime(ts, 37000), 100, 0.001, "Ghost stands still during the stop");
    assertApprox(getGhostDistanceAtTime(ts, 50000), 115, 0.001, "Surge after the stop: 5 m/s");
    assertApprox(getGhostTimeAtDistance(ts, 0), 2000, 0.001, "Time at the start line is its first fix");
    assertApprox(getGhostTimeAtDistance(ts, 125), 52000, 0.001, "Time at 125 m includes the stop");
    assert(ghostSeriesFromTrack(null) === null && ghostSeriesFromTrack([[0, 0, 1, 1]]) === null, "No usable track: fall back to splits");
})();


// ─── Pace Formatting ─────────────────────────────────────────────────────────

console.log("\n=== Pace Formatting Tests ===\n");

assert(formatPace(299.8) === "5:00", "299.8 s rounds up to 5:00, not 4:60");
assert(formatPace(299.4) === "4:59" && formatPace(61) === "1:01", "Ordinary paces");


(function testWeekSoFar() {
    const now = new Date(2026, 10, 11, 12).getTime(); // a Wednesday
    const at = (d, h = 9) => new Date(2026, 10, d, h).getTime();
    const w = weekSoFar([
        { startTime: at(9), endTime: at(9) + 1, distance: 5000 },
        { startTime: at(11), endTime: null, distance: 900 },
        { startTime: at(8, 23), endTime: at(9), distance: 9000 },
        { startTime: at(10), endTime: at(10) + 1, distance: 2000, activity: "walk" },
        { startTime: at(10), endTime: at(10) + 1, distance: 0, activity: "strength" },
    ], now);
    assert(w.runs === 1 && w.runKm === 5 && w.walks === 1 && w.walkKm === 2 && w.workouts === 1, "This week: from Monday, finished only, each kind counted apart");
})();
