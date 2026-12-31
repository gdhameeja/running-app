// training-plan.test.js — The training plan (training-plan.js)

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");

// ─── The training plan (training-plan.js) ────────────────────────────────────

(function testTrainingPlan() {
    const TP = require("../training-plan.js");
    const SP = require("../strength-plan.js");
    const WR = require("../weekly-report.js");
    const DAY = 86400000;
    const at = (y, m, d, h = 9) => new Date(y, m, d, h).getTime();
    const mon = at(2026, 10, 9, 0); // a Monday
    const run = (t, km, min, extra = {}) => Object.assign({ runId: t, startTime: t, endTime: t + min * 60000, distance: km * 1000, time: min * 60, pace: min * 60 / km }, extra);
    // Three weeks of 5-8 km runs, the longest 8 km
    const runs = [];
    for (let i = 1; i <= 9; i++) runs.push(run(mon - i * 2.5 * DAY, i % 3 === 0 ? 8 : 5, i % 3 === 0 ? 48 : 30));
    const plan = TP.defaults(mon);
    // Planned from Monday morning; `day` is only a label here
    const ctx = (day, extra = {}) => Object.assign({ runs, now: mon + 9 * 3600000, p5: RunAnalysis.fiveKPace(runs, mon), feel: "normal", today: true }, extra);

    // The week's shape
    assert(plan.runDays.join() === "1,3,6" && plan.gymDays.join() === "0,4", "Suggested week: runs Tue/Thu/Sun, strength Mon/Fri");
    const roles = TP.roles(plan.runDays, "fitter");
    assert(roles[6] === "long" && Object.values(roles).filter(r => r === "quality").length === 1, "One long run and one harder session at three runs a week");
    assert(Object.values(TP.roles([0, 1, 3, 5, 6], "fitter")).filter(r => r.startsWith("quality")).length === 2, "Two harder sessions at five runs a week");

    // Strength eases off in the easier fourth week and the last two weeks before a race
    assert(!TP.strengthWeek(null, mon).deload, "No plan: strength never eases off on its own");
    assert(!TP.strengthWeek(plan, mon + 2 * 7 * DAY).deload && TP.strengthWeek(plan, mon + 3 * 7 * DAY + DAY).deload, "Strength eases off in the plan's easier week");
    assert(!TP.strengthWeek(plan, mon + 4 * 7 * DAY).deload, "...and builds again in the next block");
    const racing = Object.assign({}, plan, { goal: "10k", raceDate: mon + 5 * 7 * DAY + 5 * DAY });
    assert(!TP.strengthWeek(racing, mon + 3 * 7 * DAY).deload, "Two weeks out, strength as usual, even in an easier week");
    assert(TP.strengthWeek(racing, mon + 4 * 7 * DAY).deload && TP.strengthWeek(racing, mon + 5 * 7 * DAY).text === "Race week", "The last week before the race and race week are lighter");
    assert(Object.values(TP.roles([1, 3, 6], "start")).every(r => r !== "quality"), "Starting out: no hard sessions at all");
    [2, 3, 4, 5].forEach(n => {
        const d = TP.defaults(mon, { runs: n, gym: 2 });
        const long = Math.max(...d.runDays);
        assert(!d.gymDays.includes((long + 6) % 7), `Strength is never the day before the long run (${n} runs a week)`);
    });

    // The long run: at most 10% past the longest in 30 days
    const sunday = mon + 6 * DAY + 9 * 3600000;
    const long = TP.dayPlan(plan, sunday, ctx(sunday));
    const km = Number(/about ([\d.]+) km/.exec(long.title)[1]);
    assert(long.role === "long" && km > 8 && km <= 8 * 1.1, `Long run grows, but no more than 10% past your longest in 30 days (${km} km after 8 km)`);
    assert(/5,200 runners/.test(long.why), "...and says why");
    const easier = TP.dayPlan(Object.assign({}, plan, { startedAt: mon - 3 * 7 * DAY }), sunday, ctx(sunday));
    assert(/easier week/.test(easier.blockText) && Number(/about ([\d.]+) km/.exec(easier.title)[1]) < 8, "Every fourth week is easier, the long run shorter");

    // It grows from any distance, by the title or by the minutes, and never past the 10%
    for (const from of [3, 4, 5, 5.5, 6, 8, 11]) {
        const p5 = 360, easyPace = 487.5;
        const p = TP.dayPlan(plan, sunday, ctx(sunday, { p5, runs: [run(mon - 2 * DAY, from, from * 8), run(mon - 4 * DAY, 3, 24)] }));
        const to = Number(/about ([\d.]+) km/.exec(p.title)[1]), byTime = p.minutes * 60 / easyPace;
        assert(to > from && byTime > from && to <= from * 1.1 && byTime <= from * 1.1, `The long run grows from ${from} km (to ${to} km, ${p.minutes} min)`);
    }

    // Paces from the 5K, and only easy runs by feel
    const thu = mon + 3 * DAY + 9 * 3600000;
    const q = TP.dayPlan(Object.assign({}, plan, { startedAt: mon - 7 * DAY }), thu, ctx(thu));
    assert(q.role === "quality" && q.session.segments.some(s => s.pace > 0), "The harder session has paces");
    assert(q.session.segments.every(s => s.say), "Every part of a plan run says what to do");
    const tue = mon + DAY + 9 * 3600000;
    const easy = TP.dayPlan(plan, tue, ctx(tue));
    assert(easy.role === "easy" && easy.session.segments.every(s => s.pace == null), "Easy runs have no pace target");
    assert(RunAnalysis.guidedReport(run(tue, 5, 30, { timeSeries: [{ distance: 2500, time: 900000 }, { distance: 5000, time: 1800000 }] }), { segments: easy.session.segments }, 300).judged === 0, "...so they're never judged fast or slow");
    const hot = TP.dayPlan(Object.assign({}, plan, { startedAt: mon - 7 * DAY }), thu, ctx(thu, { weather: { feelsC: 33 } }));
    const p = (x) => x.session.segments.find(s => s.pace).pace;
    assert(p(hot) > p(q) && hot.notes.some(n => /heat/.test(n)), "Heat slows the paces, and it says so");

    // Adapting
    const tired = TP.dayPlan(Object.assign({}, plan, { startedAt: mon - 7 * DAY }), thu, ctx(thu, { feel: "tired" }));
    assert(tired.role === "easy" && /tired/.test(tired.why), "Tired: the hard session becomes an easy run");
    const drift = TP.dayPlan(Object.assign({}, plan, { startedAt: mon - 7 * DAY }), thu, ctx(thu, { signals: { drift: true } }));
    assert(drift.role === "easy", "Fatigue in the weekly report: the hard session becomes an easy run");
    const sick = TP.dayPlan(Object.assign({}, plan, { sickUntil: thu + DAY }), thu, ctx(thu));
    assert(sick.role === "easy" && sick.minutes <= 20 && /above the neck/.test(sick.about), "Unwell: short and easy, and only above the neck");
    assert(TP.dayPlan(Object.assign({}, plan, { sickUntil: mon + 5 * DAY }), mon + 4 * DAY, ctx(mon + 4 * DAY)).kind === "rest", "Unwell: strength waits");
    const later = mon + 28 * DAY + 3 * DAY + 9 * 3600000; // a Thursday, three weeks after the last run
    const back = TP.dayPlan(Object.assign({}, plan, { startedAt: mon - 7 * DAY }), later, ctx(later, { now: later }));
    assert(back.role === "easy" && back.minutes <= 25 && /first run in/.test(back.why), "Back after a break: an easy one first");
    const backLong = TP.dayPlan(plan, later + 3 * DAY, ctx(later + 3 * DAY, { now: later, today: false }));
    assert(!/km/.test(backLong.title), "...and no old long run to build on means a long run by time");
    assert(TP.comeback(runs, mon + 20 * DAY) && !TP.comeback(runs, mon + DAY), "A session after six days or more is a comeback");

    // A missed session isn't owed: Thursday's plan doesn't change because Tuesday was skipped
    const thuWithout = TP.dayPlan(plan, thu, ctx(thu, { runs: runs.filter(r => r.startTime < mon) }));
    assert(thuWithout.title === TP.dayPlan(plan, thu, ctx(thu)).title, "A missed run is dropped, not added to the next one");

    // A race date: a taper, then the race
    const race = Object.assign({}, plan, { goal: "10k", raceDate: mon + 19 * DAY + 9 * 3600000 }); // a Saturday
    assert(/easing off/.test(TP.dayPlan(race, sunday, ctx(sunday)).blockText), "Two weeks out: the taper starts");
    assert(TP.dayPlan(race, race.raceDate, ctx(race.raceDate)).role === "race", "Race day is race day");
    assert(TP.dayPlan(race, mon + 20 * DAY + 9 * 3600000, ctx(mon + 20 * DAY, { today: false })).kind === "rest", "Race week: the race is the long run");


    // A race date left behind by another goal does nothing
    for (const goal of ["fitter", "start"]) {
        const left = Object.assign({}, race, { goal }), none = Object.assign({}, left, { raceDate: null });
        const text = (p) => JSON.stringify(TP.week(p, mon + 14 * DAY, ctx(0)));
        assert(text(left) === text(none) && !TP.strengthWeek(left, mon + 14 * DAY).deload, `No taper or race day once the goal is "${goal}"`);
    }

    // The days around a race: runs Tue/Thu/Sun, strength Mon/Fri
    const around = (dow, by) => { const r = Object.assign({}, race, { raceDate: mon + dow * DAY + 9 * 3600000 }); return TP.dayPlan(r, r.raceDate + by * DAY, ctx(0, { today: false })); };
    assert(around(5, -1).kind === "rest" && around(3, 1).kind === "rest", "No strength the day before a race or the day after");
    assert(around(4, -1).role === "easy" && around(4, -1).minutes === 20, "A run the day before is short and easy");
    assert(around(2, 1).kind === "rest" && around(1, 2).role === "easy", "Rest the day after, and no harder session in the next few days");
    const target = (dow) => TP.weekTarget(Object.assign({}, race, { raceDate: mon + dow * DAY + 9 * 3600000 }), mon);
    assert(target(5) === 4 && target(6) === 5 && TP.weekTarget(race, mon) === 5, `What a race takes out of its week isn't held against the streak (${target(5)}, ${target(6)})`);

    // This week only
    const moved = Object.assign({}, plan, { weeks: { [WR.dayKey(mon)]: { runDays: [2, 4, 5], gymDays: [0] } } });
    assert(TP.weekDays(moved, mon).runDays.join() === "2,4,5" && TP.weekDays(moved, mon + 7 * DAY).runDays.join() === "1,3,6", "Moving days changes one week only");

    // Weekly target and streak: one skip allowed, freezes earned
    const sess = (t) => run(t, 5, 30);
    const weekOf = (m, n) => Array.from({ length: n }, (_, i) => sess(m + i * DAY + 9 * 3600000));
    const p0 = Object.assign({}, plan, { startedAt: mon - 8 * 7 * DAY });
    let hist = [];
    for (let w = 8; w >= 1; w--) hist = hist.concat(weekOf(mon - w * 7 * DAY, 4)); // 4 of 5 each week
    let st = TP.streak(p0, hist, mon + DAY);
    assert(st.streak === 8 && st.freezes === 2, `One short of the target still keeps the week; a freeze every four weeks (${st.streak}, ${st.freezes})`);
    hist = hist.filter(r => r.startTime < mon - 3 * 7 * DAY || r.startTime >= mon - 2 * 7 * DAY); // a blank week
    st = TP.streak(p0, hist, mon + DAY);
    assert(st.streak === 7 && st.freezes === 0, "A missed week uses a freeze instead of breaking the streak");
    st = TP.streak(p0, hist.filter(r => r.startTime < mon - 6 * 7 * DAY), mon + DAY);
    assert(st.streak === 0, "Weeks missed with no freezes left: back to zero");
    const paused = new Set([mon - 7 * DAY]);
    st = TP.streak(p0, hist.filter(r => r.startTime < mon - 7 * DAY), mon + DAY, paused);
    assert(st.streak > 0, "A week marked ill or away doesn't break it");
    const light = Object.assign(sess(mon + 9 * 3600000), { activity: "strength", light: true, distance: 0 });
    assert(TP.streak(p0, [light], mon + DAY).done === 0, "Foot core doesn't count as a session");

    const once = Object.assign({}, p0, { runDays: [6], gymDays: [] });
    st = TP.streak(once, [], mon + DAY);
    assert(st.streak === 0 && !st.kept, "One session a week: a week with none isn't kept");
    assert(TP.streak(once, [sess(mon + 9 * 3600000)], mon + DAY).kept, "...and one keeps it");

    // Going from 5 sessions a week to 9: the weeks before keep the target they had
    const busier = Object.assign({}, p0, { runDays: [0, 1, 2, 3, 5, 6], gymDays: [0, 2, 4] });
    const kept = TP.keepPast(p0, busier, mon + DAY);
    assert(TP.streak(busier, hist, mon + DAY).streak === 0 && TP.streak(kept, hist, mon + DAY).streak === TP.streak(p0, hist, mon + DAY).streak && TP.streak(p0, hist, mon + DAY).streak > 0, "Changing your week doesn't undo the streak");
    assert(TP.weekTarget(kept, mon) === 9 && TP.weekTarget(kept, WR.addWeeks(mon, -1)) === TP.weekTarget(p0, mon), "This week has the new days, last week the old ones");
    assert(TP.keepPast(p0, Object.assign({}, p0, { remind: false }), mon + DAY).weeks === p0.weeks, "Other changes leave past weeks alone");

    // Sunday's long run, done in the morning, doesn't make Sunday's plan longer
    const sun = mon + 6 * DAY;
    const soFar = runs.concat(run(mon + 3 * DAY, 5, 30));
    const ahead = TP.dayPlan(plan, sun + 12 * 3600000, ctx(0, { runs: soFar, now: sun + 6 * 3600000 }));
    const after = TP.dayPlan(plan, sun + 12 * 3600000, ctx(0, { runs: soFar.concat(run(sun + 7 * 3600000, 10, 62)), now: sun + 20 * 3600000 }));
    assert(ahead.role === "long" && ahead.title === after.title, `Today's plan stays put once it's run (${ahead.title} / ${after.title})`);

    // Paces move only when you say so
    const anchored = Object.assign({}, plan, { p5: 400, p5Basis: "flat", p5At: mon - 30 * DAY });
    const quick = runs.concat([run(mon - DAY, 5, 25, { guided: { plan: { role: "quality" } } }), run(mon - 2 * DAY, 5, 25, { guided: { plan: { role: "quality" } } })]);
    const sug = TP.paceSuggestion(anchored, quick, mon);
    assert(sug && sug.faster && sug.p5 < 400, "Quicker runs: it offers quicker paces");
    assert(TP.dayPlan(Object.assign({}, anchored, { startedAt: mon - 7 * DAY }), thu, Object.assign(ctx(thu), { runs: quick, p5: anchored.p5 })).session.segments.some(s => s.pace >= 400), "...but uses the old ones until you agree");
    assert(TP.paceSuggestion(Object.assign({}, anchored, { p5SnoozeUntil: mon + DAY }), quick, mon) === null, "\"Not now\" waits");
    assert(TP.paceSuggestion(Object.assign({}, anchored, { p5At: mon }), quick, mon + DAY) === null, "Needs two harder sessions since the last change");

    // A plan from before kept its 5K as run, in that day's heat: it offers to count again once
    const hotRuns = runs.map(r => Object.assign({}, r, { weather: { feelsC: 38 } }));
    const asRun = RunAnalysis.fiveKPace(hotRuns, mon), flat = RunAnalysis.fiveKFlat(hotRuns, mon);
    assert(flat < asRun * 0.95, `Runs in 38°C: flat and cool is quicker than as run (${flat.toFixed(0)} vs ${asRun.toFixed(0)} s/km)`);
    const oldPlan = Object.assign({}, plan, { p5: asRun, p5At: mon - DAY });
    const re = TP.paceSuggestion(oldPlan, hotRuns, mon);
    assert(re && re.recount && re.faster && Math.abs(re.p5 - flat) < 0.5, "An old plan: offers the recount without waiting for two sessions");
    assert(TP.paceSuggestion(Object.assign({}, oldPlan, { p5: flat, p5Basis: "flat" }), hotRuns, mon) === null, "Once counted again: nothing to offer");
    const flatPlan = Object.assign({}, oldPlan, { p5: flat, p5Basis: "flat" });
    const qDay = [0, 1, 2, 3, 4, 5, 6].map(k => mon + k * DAY + 9 * 3600000)
        .find(d => TP.dayPlan(flatPlan, d, Object.assign(ctx(d), { runs: hotRuns, p5: flat })).role === "quality");
    const on = (feelsC) => TP.dayPlan(flatPlan, qDay, Object.assign(ctx(qDay), { runs: hotRuns, p5: flat, weather: { feelsC } }));
    const paced = (d) => d.session.segments.filter(s => s.pace).map(s => s.pace);
    const hotP = paced(on(38)), coolP = paced(on(15));
    assert(qDay && on(38).notes.some(n => /8% easier for today's heat/.test(n)) && !on(15).notes.some(n => /heat/.test(n)) &&
        hotP.every((p, i) => p >= coolP[i]), "The day's heat slows the quality paces, once (38°C: 8%)");

    // Reminders: the next planned session not yet done
    const r1 = TP.nextReminder(plan, { runs, now: mon + 8 * 3600000 });
    assert(r1 && new Date(r1.at).getDay() === 1, "Reminder: Monday's strength, if nothing's logged");
    const doneMon = runs.concat([Object.assign(sess(mon + 7 * 3600000), { activity: "strength" })]);
    const r2 = TP.nextReminder(plan, { runs: doneMon, now: mon + 8 * 3600000 });
    assert(r2 && new Date(r2.at).getDay() === 2, "Done already: the reminder moves on to Tuesday");

    // The gym plan, version 3
    const v2 = { routines: [
        { id: "fb-a", title: "Full body A", exercises: "push,squat,packrow,bridge,beddip,plank".split(",").map(id => ({ id })) },
        { id: "mine", title: "Mine", exercises: [{ id: "push" }] },
    ], plan: 2 };
    const up = SP.upgradeRoutines(v2);
    assert(up.routines.map(r => r.id).join() === "mine,fb-a,fb-b,fb-c" && up.routines[1].exercises[0].id === "hops", "Last version's untouched starters are replaced; yours stay");
    assert(SP.freshen({ id: "calf", sets: 4, restSec: 30 }).ladder.length === 3 && SP.freshen({ id: "calf", sets: 4, restSec: 30 }).sets === 4, "Saved exercises get the new ladder steps, keeping your sets");
    assert(SP.upNext(SP.DEFAULT_ROUTINES, [{ activity: "strength", title: "Full body A", startTime: 1, endTime: 2 }, { activity: "strength", title: "Foot core", light: true, startTime: 3, endTime: 4 }]) === 1, "Foot core doesn't move the A, B, C turn");
    const weekTally = WR.tally([Object.assign(sess(mon + 9 * 3600000), { activity: "strength", light: true, exercises: [] })], mon);
    assert(weekTally.strengthDays === 0, "The weekly report doesn't count foot core as a strength day");
})();

(function testRaceDayAndDistanceReps() {
    const TP = require("../training-plan.js");
    const DAY = 86400000, mon = new Date(2026, 10, 9).getTime();
    const run = (i) => ({ runId: i, startTime: mon - i * 3 * DAY, endTime: mon - i * 3 * DAY + 1500000, distance: 5000, time: 1500, pace: 300 });
    const runs = [1, 2, 3, 4].map(run);
    const raceDate = mon + 5 * DAY + 9 * 3600000;
    const race = (goal, extra = {}, ctx = {}) => TP.dayPlan(Object.assign(TP.defaults(mon), { goal, raceDate }, extra), raceDate, Object.assign({ runs, now: raceDate, p5: 300, feel: "normal", today: true }, ctx));
    const five = race("5k");
    assert(five.session.segments.length === 5 && five.session.segments.every(s => s.distanceM === 1000 && s.role === "race" && s.pace === 300), "5K: five kilometres, each at the pace you can hold for it");
    assert(five.session.race.targetS === 1500 && /25:00/.test(five.about) && five.session.plan.role === "race", `...with the finish time as the target (${five.about})`);
    const ten = race("10k");
    assert(ten.session.segments.length === 10 && ten.session.segments[0].pace > 305 && ten.session.segments[0].pace < 320, "10K: slower than 5K pace");
    const half = race("half"), hs = half.session.segments;
    assert(hs.length === 21 && Math.abs(hs.reduce((a, s) => a + s.distanceM, 0) - 21097.5) < 0.01 && hs[20].distanceM > 1000, "Half: the last 97 metres go with the last kilometre");
    assert(/^1:\d\d:\d\d/.test(/Target: (\S+),/.exec(half.about)[1]), `...and an hour and more reads as one (${half.about})`);
    const hot = race("5k", {}, { weather: { feelsC: 33 } });
    assert(hot.session.race.targetS > 1580 && hot.notes.some(n => /6% slower/.test(n)), "Heat slows the target, and it says so");
    const goal = race("5k", { raceGoalS: 1440 }, { weather: { feelsC: 33 } });
    assert(goal.session.race.targetS === 1440 && !goal.notes.some(n => /heat/.test(n)), "Your own goal time is kept as it is");

    // Up for 2.5 km, down for 2.5 km, on a course GPS measured a little long
    const points = Array.from({ length: 52 }, (_, i) => [i * 100, i <= 25 ? i * 3 : Math.max(0, 150 - i * 3)]);
    const hilly = race("5k", { raceCourse: { name: "Hill", points } }).session;
    const p = hilly.segments.map(s => s.pace);
    assert(p[0] > 320 && p[4] < 290 && /Uphill/.test(hilly.segments[1].say) && /Downhill/.test(hilly.segments[4].say), `Hills: slower up, quicker down (${p})`);
    assert(race("10k", { raceCourse: { name: "Hill", points } }).session.segments[0].pace === ten.session.segments[0].pace, "A course for another distance isn't used");
    const sameTime = race("5k", { raceCourse: { name: "Hill", points }, raceGoalS: 1500 }).session;
    assert(Math.abs(sameTime.race.targetS - 1500) <= 3 && sameTime.segments[0].pace > sameTime.segments[4].pace, "With a goal time, hills move the kilometres, not the finish");
    assert(race("fitter").role !== "race" && race("5k", {}, { runs: [], p5: null }).session === null, "No race distance: no race day. Nothing to go on: a plain run");
    assert(TP.parseGoalTime("24:30", 5000) === 1470 && TP.parseGoalTime("1:55", 21097.5) === 6900 && TP.parseGoalTime("1:55:00", 21097.5) === 6900 && TP.parseGoalTime("3:00", 5000) === null, "Goal times: 24:30, 1:55 for a half, and nothing impossible");

    // Interval reps of a real distance, the same work whichever you pick
    const quality = (plan, p5 = 300) => {
        for (let w = 0; w < 3; w++) for (let d = 0; d < 7; d++) {
            const t = mon + (w * 7 + d) * DAY + 9 * 3600000;
            const x = TP.dayPlan(Object.assign(TP.defaults(mon), plan), t, { runs, now: mon, p5, feel: "normal", today: false });
            if (/^Intervals/.test(x.title)) return x;
        }
        return null;
    };
    const reps = (x) => x.session.segments.filter(s => s.distanceM);
    const work = (x) => reps(x).reduce((a, s) => a + s.duration, 0);
    const auto = quality({ goal: "5k" });
    assert(reps(auto).length === 3 && reps(auto).every(s => s.distanceM === 800 && s.pace === 295), `Intervals are 800 m reps for a 5:00 /km 5K (${auto.title})`);
    assert(reps(quality({ goal: "5k" }, 390)).every(s => s.distanceM === 600) && reps(quality({ goal: "5k" }, 260)).every(s => s.distanceM === 1000), "...600 m at 6:30 and 1 km at 4:20, so a rep takes about 4 minutes either way");
    const four = quality({ goal: "5k", repM: 400 });
    assert(reps(four).length > reps(auto).length && reps(four)[0].pace < 295 && Math.abs(work(four) - work(auto)) <= 3, `400s: more of them, a little quicker, for the same work (${work(four).toFixed(1)} and ${work(auto).toFixed(1)} min)`);
    assert(quality({ goal: "5k" }, null) === null || reps(quality({ goal: "5k" }, null)).every(s => !s.pace), "Without a 5K, by feel");
})();
