// weekly-report.test.js — The weekly report (weekly-report.js)

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");

// ─── Weekly report ───────────────────────────────────────────────────────────

global.StrengthPlanner = require("../strength-plan.js");
const WR = require("../weekly-report.js");

function seeded(seed) { return () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296; }

(function testWeeklyReport() {
    console.log("\n=== Weekly Report Tests ===\n");
    const start = new Date(2026, 10, 2).getTime(); // a Monday
    const at = (week, day, hour = 8) => { const d = new Date(start); d.setDate(d.getDate() + week * 7 + day); d.setHours(hour); return d.getTime(); };
    const run = (t, km = 5, pace = 330, extra = {}) => Object.assign({ runId: t, startTime: t, endTime: t + km * pace * 1000, distance: km * 1000, time: km * pace, pace, timeSeries: [] }, extra);
    const walk = (t, min = 30, extra = {}) => Object.assign({ runId: t, activity: "walk", startTime: t, endTime: t + min * 60000, distance: min * 80, time: min * 60, pace: 750 }, extra);
    const gym = (t, ex = [{ id: "push", name: "Push-ups", variation: "Push-up", level: 3, levels: 6, sets: [{ reps: 8, target: 8 }] }]) =>
        ({ runId: t, activity: "strength", startTime: t, endTime: t + 1800000, distance: 0, time: 1800, exercises: ex });
    const usualWeeks = (from, to, rpe = 3) => {
        const out = [];
        for (let w = from; w <= to; w++) out.push(run(at(w, 0), 5, 330, { rpe }), run(at(w, 2), 5, 330, { rpe }), run(at(w, 5), 8, 340, { rpe }), gym(at(w, 1)), gym(at(w, 4)));
        return out;
    };
    const report = (sessions, extra = {}) => WR.build(Object.assign({ sessions, start }, extra));

    assert(new Date(WR.monday(at(0, 6, 23))).getDay() === 1 && WR.monday(at(0, 6, 23)) === start, "Week: Sunday night belongs to the Monday before");
    const spring = new Date(2026, 2, 23).getTime();
    assert(new Date(WR.addWeeks(spring, 1)).getHours() === 0, "Week: a clock change doesn't move Monday");

    // Empty, light and paused weeks
    assert(report([]).light && /Nothing logged/.test(report([]).line), "Nothing logged: a line, no comparison");
    let r = report([...usualWeeks(-5, -1), run(at(0, 1))]);
    assert(r.light && /A light week/.test(r.line) && !r.rows, "One day logged: a light week, no comparison");
    r = report([...usualWeeks(-5, -1), ...usualWeeks(0, 0)], { paused: new Set([start]) });
    assert(r.light && /Left out/.test(r.line), "A paused week is left out");
    const pausedBefore = report([...usualWeeks(-4, -2), run(at(-1, 0), 30, 330, { rpe: 3 }), run(at(-1, 3), 30, 330, { rpe: 3 }), ...usualWeeks(0, 0)], { paused: new Set([WR.addWeeks(start, -1)]) });
    assert(pausedBefore.rows[0].close, "A paused week doesn't count towards your usual");

    // The usual week says little
    const quiet = [...usualWeeks(-6, 0)];
    r = report(quiet);
    assert(r.rows.every(x => x.close || x.usual === "0"), "A usual week reads about the same");
    assert(r.observation === null, "A usual week has nothing to notice");
    assert(r.line.startsWith("3 runs, 2 strength days."), `Summary counts the week (${r.line})`);
    assert(r.active.active === 7 && r.active.counted === 8, "Consistency: active weeks of the last 8, not a streak");
    assert(r.longest.km === 8 && Math.abs(r.longest.top - 8.8) < 1e-9, "Next week: the top of your usual range");

    // Nothing after the week is looked at
    const later = report([...quiet, run(at(1, 0), 30)]);
    assert(later.longest.km === 8, "A report only knows what happened up to its end");

    // Current week is never part of its own usual
    const big = report([...usualWeeks(-5, -1), run(at(0, 0), 8, 340, { rpe: 3 }), run(at(0, 2), 8, 340, { rpe: 3 }), run(at(0, 4), 8, 340, { rpe: 3 }), gym(at(0, 1)), gym(at(0, 3))]);
    assert(big.observation && big.observation.rule === "load" && /above your usual/.test(big.observation.text), "A much bigger week is stated");
    assert(!big.observation.next, "Stated, with no instruction unless you felt tired");

    // Load: ratings, or minutes without them
    const unrated = usualWeeks(-5, 0).map(s => { const c = Object.assign({}, s); delete c.rpe; return c; });
    assert(report(unrated).rows[1].label === "Run minutes", "Without ratings, minutes stand in for load");
    assert(report(quiet).rows[1].label === "Run load", "With ratings, load is how hard x how long");
    assert(WR.load({ rpe: 5, time: 1800 }) === 150, "Load: RPE x minutes");

    // The long run
    const stretch = [...usualWeeks(-5, -1), run(at(0, 0), 5, 330, { rpe: 3 }), gym(at(0, 1)), gym(at(0, 3)), run(at(0, 6), 10, 340, { rpe: 3 })];
    r = report(stretch);
    assert(r.observation.rule === "long-run" && /longest in 30 days, by 25%/.test(r.observation.text), `Long run past 1.1x the last 30 days (${r.observation.text})`);
    assert(/Most runs like this are fine/.test(r.observation.text) && !/risk/i.test(r.observation.text), "Worded without alarm");
    const shortRuns = (t) => run(t, 3, 330, { rpe: 3 });
    const shortWeeks = []; for (let i = -5; i <= -1; i++) shortWeeks.push(shortRuns(at(i, 0)), shortRuns(at(i, 3)), gym(at(i, 1)), gym(at(i, 4)));
    const little = report([...shortWeeks, shortRuns(at(0, 0)), run(at(0, 3), 3.4, 330, { rpe: 3 }), gym(at(0, 1)), gym(at(0, 4))]);
    assert(little.observation === null, "13% longer but under half a km: not worth a mention");
    const jump = report([...usualWeeks(-5, -1), run(at(0, 0), 5), gym(at(0, 1)), gym(at(0, 3)), run(at(0, 6), 18, 340)]);
    assert(/big jump/.test(jump.observation.text), "More than double is a big jump");
    assert(report([run(at(-9, 0), 3), gym(at(0, 0)), run(at(0, 2), 10)]).observation.rule !== "long-run", "Nothing in the last 30 days: not a spike");
    const walkOnly = [...usualWeeks(-5, 0), walk(at(0, 6), 200)];
    assert(report(walkOnly).observation === null, "A long walk isn't a long run");

    // Pain comes first, and only if it's there
    const note = (text) => report([...stretch.slice(0, -1), run(at(0, 6), 10, 340, { rpe: 3, note: text })]);
    assert(note("left calf sore from km 3").observation.rule === "pain", "A sore calf in your notes comes first");
    assert(note("no pain at all, felt great").observation.rule === "long-run", "\"No pain\" isn't pain");

    // Resting heart rate
    const days = (n, bpm, end = at(1, 0, 0)) => Array.from({ length: n }, (_, i) => [end - (i + 0.5) * 86400000, typeof bpm === "function" ? bpm(i) : bpm]);
    const end = at(1, 0, 0);
    let rhr = WR.restingHeartRate([...days(7, 62), ...days(28, 55, end - 7 * 86400000)], end);
    assert(rhr.known && rhr.rise && rhr.shift === 7, "Resting HR: an unusual rise, against the 4 weeks before");
    rhr = WR.restingHeartRate([...days(7, 58), ...days(28, 55, end - 7 * 86400000)], end);
    assert(rhr.known && !rhr.rise && rhr.shift === 3, "Resting HR: a small shift isn't a rise");
    rhr = WR.restingHeartRate(days(10, 55), end);
    assert(!rhr.known, "Resting HR: no verdict without a baseline");
    const health = (week, base) => ({ sleep: [], resting: [...days(7, week), ...days(28, base, end - 7 * 86400000)] });
    r = report(quiet, { health: health(62, 55) });
    assert(r.observation.rule === "rest-alone" && /may mean nothing/i.test(r.observation.text), "Resting HR alone stays unconfirmed");
    const tired = quiet.map(s => s.startTime >= start ? Object.assign({}, s, { feel: "tired" }) : s);
    assert(report(tired, { health: health(62, 55) }).observation.rule === "rest-and-feel", "Resting HR and how you feel together say more");
    assert(!/illness/.test(report(quiet, { health: health(62, 55) }).observation.text), "Never a diagnosis from one signal");

    // Sleep
    const nights = (n, min, endAt = end) => Array.from({ length: n }, (_, i) => { const e = endAt - i * 86400000 - 3600000 * 12; return [e - min * 60000, e]; });
    const s1 = WR.sleepSummary([...nights(7, 360), ...nights(28, 450, end - 7 * 86400000)], end);
    assert(s1.known && s1.change === -90, "Sleep: the week's typical night against the 4 weeks before");
    assert(!WR.sleepSummary(nights(4, 360), end).known, "Sleep: no verdict from a few nights");
    r = report(quiet, { health: { resting: [], sleep: [...nights(7, 360), ...nights(28, 450, end - 7 * 86400000)] } });
    assert(r.observation.rule === "sleep" && !/score|poor|bad/i.test(r.observation.text), "Short sleep is stated, never scored");

    // Effort at the same pace
    const paced = (t, pace, rpe) => run(t, 6, pace, { rpe });
    const effortHistory = (bump) => {
        const rand = seeded(7), out = [];
        for (let w = -10; w <= 0; w++) [0, 2, 4].forEach(d => {
            const pace = 300 + Math.round(rand() * 60);
            const rpe = Math.round(4 + (330 - pace) / 12 + (w >= -1 ? bump : 0));
            out.push(paced(at(w, d), pace, rpe));
        });
        return out;
    };
    const flat = WR.effortDrift(effortHistory(0), end);
    assert(flat && Math.abs(flat.drift) < 1, `Effort: steady runs feel as their pace says (${flat && flat.drift.toFixed(2)})`);
    const harder = WR.effortDrift(effortHistory(2), end);
    assert(harder && harder.drift >= 1.8, `Effort: two weeks feeling harder shows in full, not diluted by being its own baseline (${harder && harder.drift.toFixed(2)})`);
    const noSense = []; { const rnd = seeded(3); for (let i = -10; i <= 0; i++) [0, 2, 4].forEach(d => { const pace = 300 + Math.round(rnd() * 60); noSense.push(paced(at(i, d), pace, Math.round(3 + (pace - 300) / 15))); }); }
    assert(WR.effortDrift(noSense, end) === null, "Effort: if quicker doesn't feel harder, it says nothing");
    assert(WR.effortDrift(effortHistory(0).slice(-5), end) === null, "Effort: no verdict without a history");
    const gyms = []; for (let w = -10; w <= 0; w++) gyms.push(gym(at(w, 1)), gym(at(w, 3)));
    assert(report([...effortHistory(2), ...gyms]).observation.rule === "effort", "Effort feeling harder is noticed");
    assert(WR.steady(run(at(0, 0), 6, 330, { guided: {} })) === false, "An interval session isn't a steady run");
    assert(WR.steady(run(at(0, 0), 2, 330)) === false, "Nor is a short one");

    // Strength
    let w = report([...usualWeeks(-5, -1), run(at(0, 0)), run(at(0, 2)), run(at(0, 5), 8, 340), gym(at(0, 1))]);
    assert(w.observation.rule === "strength" && /One strength day/.test(w.observation.text), "Under two strength days is noticed");
    assert(report(usualWeeks(-5, 0).filter(s => s.activity !== "strength")).observation === null, "No nagging if you've never done strength");
    const moved = [{ id: "push", name: "Push-ups", variation: "Diamond push-up", level: 4, levels: 6, sets: [{ reps: 6, target: 6 }] }];
    w = report([...usualWeeks(-5, -1), run(at(0, 0)), run(at(0, 2)), gym(at(0, 1), moved), gym(at(0, 3), moved)]);
    assert(/moved up to Diamond push-up/.test(w.wentWell), "Fewer reps on a harder step reads as progress");
    const dropped = (t) => gym(t, [{ id: "squat", name: "Squats", variation: "Squat", level: 1, levels: 6, sets: [{ reps: 8, target: 8 }] }]);
    const noPush = [...usualWeeks(-8, -4), ...[-3, -2, -1, 0].flatMap(x => [run(at(x, 0)), run(at(x, 2)), run(at(x, 5), 8, 340), dropped(at(x, 1)), dropped(at(x, 4))])];
    assert(report(noPush).observation.rule === "pattern" && /pushing/.test(report(noPush).observation.text), "A movement dropped for three weeks is noticed");
    const noPull = report(quiet);
    assert(noPull.observation === null, "A movement you never did isn't nagged about (no pull-up bar)");

    // Walks
    const steps = []; for (let m = 0; m <= 20; m++) steps.push([m * 60000, m * (m < 10 ? 110 : 80)]);
    assert(WR.briskMinutes({ steps: steps.map((p, i) => [p[0], i <= 10 ? i * 110 : 1100 + (i - 10) * 80]) }) === 10, "Walks: brisk minutes at 100 steps a minute");
    assert(WR.briskMinutes({}) === 0, "Walks: none without a step counter");

    // Heart rate from a wrist
    const hrRun = (samples) => run(at(0, 0), 6, 300, { hr: { samples } });
    const full = []; for (let t = 0; t < 1800000; t += 60000) full.push([t, 150]);
    assert(WR.cleanHeartRate(hrRun(full), 55) === 150, "HR: covered runs give a value");
    assert(WR.cleanHeartRate(hrRun(full.slice(0, 5)), 55) === null, "HR: sparse runs give none, not a guess");
    assert(WR.cleanHeartRate(hrRun(full.map(s => [s[0], 62])), 55) === null, "HR: readings near resting aren't a run");

    // Language follows the noise
    assert(WR.tier(0.01, 12, 12, 0.05) === 0, "1% between 4-week blocks: no clear change");
    assert(WR.tier(0.04, 12, 12, 0.05) === 1 && WR.tier(0.06, 12, 12, 0.05) === 2, "Bigger changes earn surer words");

    // Only every fourth report judges fitness
    const blocks = []; for (let i = 0; i < 8; i++) blocks.push(WR.isBlockWeek(WR.addWeeks(start, i)));
    assert(blocks.filter(Boolean).length === 2, "A block review every fourth week");
    const reviewWeek = WR.addWeeks(start, blocks.indexOf(true));
    const rv = WR.build({ sessions: [...usualWeeks(-9, 3)], start: reviewWeek });
    assert(rv.review && /No clear change/.test(rv.review[0].text), "Even pace for 8 weeks: no clear change");
    assert(/step 4 of 6/.test(rv.review.map(x => x.text).join()), "The review shows where you are on the ladder");
    assert(!report(quiet).review === !WR.isBlockWeek(start), "Other weeks don't judge fitness");
    const words = JSON.stringify([rv, report(stretch), report(quiet, { health: health(62, 55) })]);
    assert(!/readiness|injury risk|failed|you should|vo2/i.test(words.replace(/overuse injury/g, "")), "No scores, verdicts or \"should\"");

    // Backtest: a stable athlete, with ordinary noise, a year of weeks
    const rand = seeded(42), year = [];
    for (let i = -60; i <= 0; i++) {
        const noisy = (x, by) => x * (1 + (rand() - 0.5) * 2 * by);
        [0, 2, 5].forEach((d, n) => {
            const km = noisy(n === 2 ? 8 : 5, 0.05), pace = noisy(330, 0.05);
            year.push(run(at(i, d), km, pace, { rpe: Math.max(1, Math.round(3 + (330 - pace) / 15 + (rand() - 0.5) * 2)) }));
        });
        year.push(gym(at(i, 1)), gym(at(i, 4)));
    }
    let fired = 0, weeks = 0;
    for (let i = -40; i <= 0; i++) { weeks++; if (WR.build({ sessions: year, start: WR.addWeeks(start, i) }).observation) fired++; }
    assert(fired / weeks <= 0.15, `Backtest: a stable athlete isn't told something most weeks (${fired} of ${weeks})`);
})();


// ─── Weekly report: what to work on, and fitness age ────────────────────────

(function testBalancedReport() {
    const WR = require("../weekly-report.js");
    const DAY = 86400000;
    const mon = new Date(2026, 10, 2, 0).getTime();
    const at = (d, h = 7) => mon + d * DAY + h * 3600000;
    const run = (d, extra = {}) => Object.assign({ runId: at(d), startTime: at(d), endTime: at(d) + 1800000, distance: 5000, time: 1800, pace: 360,
        timeSeries: [{ distance: 2500, time: 900000 }, { distance: 5000, time: 1800000 }] }, extra);
    const gym = (d) => ({ runId: at(d, 18), activity: "strength", title: "Full body A", startTime: at(d, 18), endTime: at(d, 18) + 1800000, distance: 0, time: 1800, pace: 0, exercises: [] });
    const work = (sessions, planned) => WR.build({ sessions, start: mon, planned }).toWorkOn.map(x => x.rule);

    // A good week: nothing to say, and it says so
    const good = [run(1, { rpe: 3 }), gym(0), run(3, { rpe: 4 }), gym(4), run(6, { rpe: 3 })];
    assert(work(good, { sessions: 5 }).length === 0, "A week that went to plan: nothing to work on");
    // Two of five planned
    assert(work([run(1, { rpe: 3 }), gym(3)], { sessions: 5 })[0] === "plan", "Missed most of the plan: said first");
    assert(!work([run(1, { rpe: 3 }), gym(0), run(3, { rpe: 3 }), gym(4)], { sessions: 5 }).includes("plan"), "One short of the plan is fine");
    // Easy runs that weren't
    const hardEasy = work([run(1, { rpe: 7 }), gym(0), run(3, { rpe: 6 }), gym(4), run(6, { rpe: 3 })], { sessions: 5 });
    assert(hardEasy.includes("easy-hard"), "Easy runs rated 6+ get called out");
    const intervals = { guided: { plan: { role: "quality" }, segments: [] } };
    assert(!work([run(1, Object.assign({ rpe: 8 }, intervals)), gym(0), run(3, { rpe: 3 }), gym(4), run(6, { rpe: 4 })], { sessions: 5 }).includes("easy-hard"), "A hard session is meant to be hard");
    // Unrated runs, and a long gap
    assert(work([run(0), run(1), gym(2), gym(3)], null).includes("ratings"), "Unrated runs: asks for ratings");
    const gap = work([run(0, { rpe: 3 }), gym(0), run(1, { rpe: 3 }), gym(1)], null);
    assert(gap.includes("gap"), "Five days with nothing at the end of the week: called out");
    assert(work([run(1, { rpe: 3 }), run(3, { rpe: 3 }), run(6, { rpe: 3 })], null)[0] === "strength", "No strength days: called out");
    assert(work([run(1, { rpe: 3 }), run(3, { rpe: 3 }), run(6, { rpe: 3 }), gym(2), gym(4)], null).length <= 2, "Two things at most");
    const light = WR.build({ sessions: [run(2)], start: mon, planned: { sessions: 5 } });
    assert(light.light && light.toWorkOn.length === 1 && /Ill or away/.test(light.toWorkOn[0].next), "A light week against a plan: said kindly, with a way out");

    // Fitness age (FRIEND 2022 treadmill medians)
    const RA = require("../analysis.js");
    const m = RA.fitnessAge(38.6, 50, "male");
    assert(m.age === 35 && Math.abs(m.norm - 32.1) < 0.1, `Fitness age: a man of 50 at the median for 35 (38.6) is 35 (${m.age}, norm at 50 ${m.norm})`);
    assert(RA.fitnessAge(32.1, 50, "male").age === 50, "...and at his own age's median, his own age");
    assert(RA.fitnessAge(25.9, 30, "female").age === 45, "Women have their own medians");
    assert(RA.fitnessAge(60, 35, "male").below20 && RA.fitnessAge(60, 35, "male").age === 20, "Fitter than the youngest median: under 20");
    assert(RA.fitnessAge(12, 35, "male").above90, "Below the oldest median: over 89");
    assert(RA.fitnessAge(45, 35, null) === null && RA.fitnessAge(null, 35, "male") === null, "No age or sex, no fitness age");
})();
