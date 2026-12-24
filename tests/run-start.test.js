// run-start.test.js — Starting guided runs and races (run-tracker.js), and weekly
// reports after changing time zone (weekly-report-ui.js), with a stand-in page

const fs = require("fs");
const { assert } = require("./helpers");

const wait = (ms) => new Promise(r => setTimeout(r, ms));

function fakePage({ saveRun = async () => {} } = {}) {
    const els = {}, log = { starts: [], alerts: [], saved: [], runs: [] };
    const el = (id) => els[id] || (els[id] = { disabled: false, style: {}, classList: { toggle() {} } });
    const nothing = () => {};
    const page = {
        window: {}, document: { getElementById: el, addEventListener: nothing }, localStorage: { getItem: () => null, setItem: nothing },
        alert: (m) => log.alerts.push(m), confirm: () => true, db: {},
        Gym: { active: () => false }, Today: { shoeFor: () => null }, todayFeel: () => ({}), RunTones: { enabled: () => true },
        Enrich: { todayWeather: () => wait(20).then(() => null), readinessNow: () => null, afterRun: nothing },
        NativeTracker: { available: true, start: async (c) => { if (log.starts.length) throw new Error("A run is already in progress"); log.starts.push(c); } },
        COURSES: [{ id: "c1", levels: {} }], RunAnalysis: { fiveKOnDay: () => null, usualKmSplits: () => null },
        getAllRuns: async () => [], getCourseProgress: async () => null, saveRecord: async (r) => { log.saved.push(r); },
        saveRun: async (r) => { await saveRun(r); log.runs.push(r); }, forgetRun: nothing, fitSession: (s) => s, isFunRun: () => false,
        buildGhost: () => wait(10).then(() => ({ label: "g", targetM: 1000, series: [], splits: [], pace: 300 })),
        CloudSync: { soon: nothing }, showToast: nothing,
        closeRunScreen: nothing, showNewRunScreen: nothing, startClock: nothing, stopClock: nothing, setRunButtons: nothing,
        showGuidedPanel: nothing, showGhostPanel: nothing, resetRunControls: () => { el("start").disabled = false; }, console: { error: nothing, warn: nothing },
        setInterval: () => 1, clearInterval: nothing,
    };
    const names = Object.keys(page);
    const api = new Function(...names, fs.readFileSync("./run-tracker.js", "utf8") +
        "; return { startRun, startGuidedSession, startGhostRaceMode, currentRun, nextStart };")(...names.map(n => page[n]));
    return Object.assign(api, { log, el });
}

const sess = { title: "Easy", segments: [{ type: "run", duration: 20, intensity: "easy" }] };

async function testDistanceReachesTheService() {
    const p = fakePage();
    p.startGuidedSession({ title: "Reps", segments: [{ type: "sprint", duration: 2, intensity: "Hard", distanceM: 400 }, { type: "jog", duration: 1.5, intensity: "Easy" }] }, "plan", null, null);
    await wait(60);
    const g = p.log.starts[0].guided;
    assert(g[0].distanceM === 400 && g[0].durationSec === 120 && g[1].distanceM === null, "A rep's distance goes to the service, with how long it should take");
}

async function testDoubleTaps() {
    let p = fakePage();
    p.startGuidedSession(sess, "c1", "beginner", 0);
    p.startGuidedSession(sess, "c1", "beginner", 0);
    await wait(80);
    assert(p.log.starts.length === 1 && p.log.runs.length === 1 && p.log.saved.length === 1 && !p.log.alerts.length, "Two taps on a session: one run, one enrolment, no error");
    assert(p.currentRun.native && p.currentRun.guided.session.title === "Easy", "...and the page still follows it");

    p = fakePage();
    p.startGhostRaceMode({ type: "run" });
    p.startGhostRaceMode({ type: "run" });
    await wait(60);
    assert(p.log.starts.length === 1 && p.currentRun.native && p.currentRun.ghost, "Two taps on a race: one race");

    p = fakePage();
    p.startGuidedSession(sess, "c1", "beginner", 0);
    p.nextStart.activity = "walk";
    p.startRun();
    await wait(80);
    assert(p.log.starts.length === 1 && p.currentRun.activity === null && p.currentRun.guided, "Walk tapped while a session is being set up doesn't turn it into a walk");
}

async function testFailedStartLeavesNothing() {
    let fail = true;
    const p = fakePage({ saveRun: async () => { if (fail) throw new Error("disk full"); } });
    p.startGuidedSession(sess, "c1", "beginner", 0);
    await wait(80);
    assert(!p.log.starts.length && p.log.alerts.some(a => /disk full/.test(a)) && !p.el("start").disabled, "A run that can't be saved says so and doesn't start");
    fail = false;
    p.startRun();
    await wait(30);
    assert(p.log.starts.length === 1 && p.log.starts[0].guided === null, "...and the next plain run doesn't follow its workout");
}

async function testReportsAfterTravel() {
    const tz = process.env.TZ;
    const W = require("../weekly-report.js");
    try {
        // Written in Bali (UTC+8), opened in Dubai (UTC+4)
        process.env.TZ = "Asia/Makassar";
        const old = new Date(2026, 10, 2).getTime(), ill = new Date(2026, 10, 9).getTime();
        const records = [
            { progressId: "week-report-2026-11-02", weekStart: old, report: { light: true, line: "old", weekStart: old } },
            { progressId: "week-report-2026-11-09", weekStart: ill, paused: true, report: { light: true, line: "ill", weekStart: ill } },
        ];
        process.env.TZ = "Asia/Dubai";
        const saved = [], opened = [], list = { innerHTML: "", querySelectorAll: () => [] };
        const screen = { style: {}, querySelector: () => null, querySelectorAll: () => [] };
        let paused = null;
        const page = {
            document: { getElementById: (id) => id === "report-screen" ? screen : id === "week-reports" ? list : null },
            window: { addEventListener() {} }, history: { state: { weekReport: true } }, alert: (m) => opened.push(m), escapeHtml: (s) => s,
            getRecordsFrom: async () => JSON.parse(JSON.stringify(records)), getRecord: async () => null, getAllRuns: async () => [],
            saveRecord: async (r) => { saved.push(r); }, CloudSync: { soon() {} }, NativeTracker: { available: false },
            Enrich: { dailyHealth: async () => null }, Today: { plannedFor: () => null, weekLines: () => null },
            WeeklyReport: Object.assign({}, W, { build: (o) => { paused = o.paused; return { light: true, line: "x", weekStart: o.start, weekEnd: W.addWeeks(o.start, 1), source: {} }; } }),
            RunAnalysis: { vo2max: () => null },
        };
        page.WeeklyReport.build = ((b) => (o) => Object.assign(b(o), { source: { runs: 0 } }))(page.WeeklyReport.build);
        records.forEach(r => { r.report.source = { runs: 0 }; });
        const names = Object.keys(page);
        const UI = new Function(...names, fs.readFileSync("./weekly-report-ui.js", "utf8") + "; return WeekReport;")(...names.map(n => page[n]));
        await UI.renderList();
        const weeks = [...list.innerHTML.matchAll(/data-week="(\d+)"/g)].map(m => Number(m[1]));
        assert(weeks.length === 2 && weeks.every(w => new Date(w).getDay() === 1 && new Date(w).getHours() === 0), "Reports from another time zone are listed under their own Mondays");
        await UI.open(new Date(2026, 10, 2).getTime());
        assert(saved.length === 1 && saved[0].progressId === "week-report-2026-11-02" && saved[0].report.line === "old", "...and open as they were, not as a new empty one");
        await UI.open(UI.latestWeek());
        assert(paused && paused.has(new Date(2026, 10, 9).getTime()), "A week marked ill or away stays left out after travelling");
        assert(!opened.length, `No errors opening them ${opened}`);
    } finally {
        if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    }
}

module.exports = async () => {
    await testDoubleTaps();
    await testDistanceReachesTheService();
    await testFailedStartLeavesNothing();
    await testReportsAfterTravel();
};
