// helpers.js — What every test file shares: the asserts and their tally, the
// globals the app's modules expect, and a few sample runs.

const results = { passed: 0, failed: 0 };

function assert(condition, name) {
    if (condition) {
        results.passed++;
        console.log(`  PASS: ${name}`);
    } else {
        results.failed++;
        console.log(`  FAIL: ${name}`);
    }
}

function assertApprox(actual, expected, tolerance, name) {
    const ok = Math.abs(actual - expected) < tolerance;
    if (ok) {
        results.passed++;
        console.log(`  PASS: ${name}`);
    } else {
        results.failed++;
        console.log(`  FAIL: ${name} (got ${actual}, expected ~${expected})`);
    }
}

// Paths in the tests are from the repo's root
process.chdir(require("path").join(__dirname, ".."));

// The page loads these as globals; some modules look for them
global.RunAnalysis = require("../analysis.js");
global.StrengthPlanner = require("../strength-plan.js");

function fakeRuns(n, km, pace, now) {
    return Array.from({ length: n }, (_, i) => {
        const start = now - (i + 1) * 2 * 86400000;
        const time = km * pace;
        return {
            runId: start, startTime: start, endTime: start + time * 1000, distance: km * 1000, time, pace,
            timeSeries: [{ distance: 0, time: 0 }, { distance: km * 1000, time: time * 1000 }],
        };
    });
}

// A run of `n` fixes, 3 m and 1 s apart, with a 60 s pause after 10 s
function sampleRun(n = 600, startTime = Date.UTC(2026, 9, 1, 6)) {
    const track = [], raw = [];
    for (let i = 0; i < n; i++) {
        track.push([i * 1000, i * 3, 28.6 + i * 3 / 111195, 77.2, 3, 0, 200]);
        raw.push([i * 1000, 28.6 + i * 3 / 111195, 77.2, 5, 200, 3, 0]);
    }
    const distance = (n - 1) * 3, time = n - 1;
    return {
        runId: startTime, startTime, endTime: startTime + time * 1000 + 60000, distance, time, pace: time / (distance / 1000),
        track, raw, pathSegments: [track.slice(0, 10).map(p => [p[2], p[3]]), track.slice(10).map(p => [p[2], p[3]])],
        timeSeries: track.filter(p => p[1] % 99 === 0 && p[1] > 0).map(p => ({ distance: p[1], time: p[0], lat: p[2], lng: p[3], pace: 333 })),
        pauses: [[10000, 60000]], steps: [[0, 0], [300000, 900], [500000, 1500]], coachLog: [[1000, "go"], [500000, "late"]],
        hr: { samples: [[1000, 120], [100000, 140], [550000, 190]], avg: 150, max: 190 },
        elevation: { points: [[0, 200], [1000, 210]], gain: 10, loss: 0 }, estimatedDistance: 1500,
    };
}

const benchEx = { id: "bench", name: "Bench press", sets: 3, repLow: 8, repHigh: 12, stepKg: 2.5, restSec: 120 };

// A session where you did `done` reps on each set against `target`
function gym(day, weight, target, done, ex = benchEx) {
    return { activity: "strength", startTime: day * 86400000, endTime: day * 86400000 + 1,
        exercises: [{ id: ex.id, name: ex.name, sets: done.map(reps => ({ weight, reps, target })) }] };
}

module.exports = { results, assert, assertApprox, fakeRuns, sampleRun, benchEx, gym };
