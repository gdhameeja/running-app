// coach.test.js — The Tune-In planner (coach.js)

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");

// ─── Tune-In: the planner ─────────────────────────────────────────

console.log("\n=== Tune-In Tests ===\n");

const { TuneInPlanner } = require("../coach.js");


(function testPlannerLearns() {
    const now = Date.UTC(2026, 9, 21);
    let p = TuneInPlanner.plan(fakeRuns(4, 5, 360, now), now);
    assert(!p.ready && p.have === 4 && p.need === 5, "Needs 5 recent runs before planning");

    // Usually 6:00 /km; a 5K race at 5:00 a month ago sets the predicted 5K pace
    const race = fakeRuns(1, 5, 300, now - 30 * 86400000);
    const runs = [...fakeRuns(8, 5, 360, now), ...race];
    p = TuneInPlanner.plan(runs, now);
    const info = p.info;
    assert(p.ready && Math.abs(info.usualPace - 360) < 0.5, `Usual pace learned: ${info.usualPace.toFixed(1)} s/km`);
    assert(info.targetPace < 360 && info.targetPace > 342, `Target just outside comfort: ${info.targetPace.toFixed(1)} s/km (~3% quicker)`);
    const segs = p.session.segments;
    const main = segs.filter(s => !["warmup", "cooldown"].includes(s.role));
    const mainS = main.reduce((a, s) => a + s.duration * 60, 0);
    assert(Math.round(mainS) === info.mainMin * 60 && info.mainMin === 22, `Main set sized from your usual run: ${info.mainMin} min`);
    const avg = mainS / main.reduce((a, s) => a + s.duration * 60 / s.pace, 0);
    assert(Math.abs(avg - info.targetPace) < 0.01, "Interval paces average out to the target");
    assert(new Set(main.map(s => s.pace)).size >= 3, "Reached with intervals, not one pace");
    assert(main.every(s => s.pace >= info.p5 * 0.9 - 2.5), "No part faster than the cap from your 5K pace");
    assert(segs[0].role === "warmup" && segs[segs.length - 1].role === "cooldown" && segs[segs.length - 1].pace == null,
        "Warm-up first, unpaced cool-down last");
    assert(p.session.tuneIn.mainStartMs === 305000, "Main set starts after the 5 s countdown and warm-up");

    const tired = TuneInPlanner.plan(runs, now, "tired").info;
    const fresh = TuneInPlanner.plan(runs, now, "fresh").info;
    assert(tired.targetPace > info.targetPace && fresh.targetPace < info.targetPace, "Tired: gentler; fresh: a bit more");

    // A Tune-In run, hit or missed, moves the step
    const tuneRun = (paceSec, minutes) => {
        const start = now - 3600000;
        const tune = p.session.tuneIn;
        const time = minutes * 60;
        return {
            runId: start, startTime: start, endTime: start + time * 1000, distance: time / paceSec * 1000, time, pace: paceSec,
            timeSeries: [{ distance: 0, time: 0 }, { distance: time / paceSec * 1000, time: time * 1000 }],
            guided: { title: p.session.title, segments: segs, tuneIn: tune },
        };
    };
    const later = now + 1000;
    const hit = TuneInPlanner.plan([...runs, tuneRun(info.targetPace - 3, info.totalMin)], later).info;
    const missed = TuneInPlanner.plan([...runs, tuneRun(info.targetPace * 1.08, info.totalMin)], later).info;
    const quit = TuneInPlanner.plan([...runs, tuneRun(info.targetPace, 15)], later).info;
    assert(hit.baseStep > info.baseStep, `Hit it: next step grows (${(hit.baseStep * 100).toFixed(1)}%)`);
    assert(missed.baseStep < info.baseStep && quit.baseStep < info.baseStep, "Missed it or stopped early: next step shrinks");
    assert(hit.template !== info.template, "Each Tune-In run uses the next template");
    const res = TuneInPlanner.result(tuneRun(info.targetPace * 1.08, info.totalMin));
    assert(res.finished && Math.abs(res.ratio - 1.08) < 0.01, "Result compares the main set with its target");

    // Someone whose every run is a race: never asked for more than race pace
    const racer = TuneInPlanner.plan(fakeRuns(6, 5, 300, now), now).info;
    assert(racer.capped && racer.targetPace >= racer.p5 - 0.01, `Capped at 5K pace: ${racer.targetPace.toFixed(1)} vs 5K ${racer.p5.toFixed(1)}`);
})();


(function testPlannerHillsHeatHr() {
    const now = Date.UTC(2026, 9, 21);
    const race = fakeRuns(1, 5, 300, now - 30 * 86400000);
    const flatRuns = [...fakeRuns(8, 5, 360, now), ...race];
    const base = TuneInPlanner.plan(flatRuns, now).info;

    // The same runs on a hilly route: usual pace on that route is unchanged
    const hilly = flatRuns.map(r => Object.assign({}, r, { elevation: { points: [[0, 0], [1250, 50], [2500, 0], [3750, 50], [5000, 0]] } }));
    const h = TuneInPlanner.plan(hilly, now).info;
    assert(h.hillFactor > 1.01 && Math.abs(h.usualPace - base.usualPace) < 1, `Hilly usual route: same usual pace on it (hill factor ${h.hillFactor.toFixed(2)})`);

    // One hot run among cool ones doesn't drag "usual" down
    const hotSlow = flatRuns.map((r, i) => i === 0 ? Object.assign({}, r, { time: r.time * 1.06, pace: r.pace * 1.06, weather: { feelsC: 33 } }) : r);
    assert(Math.abs(TuneInPlanner.plan(hotSlow, now).info.usualPace - base.usualPace) < 1.5, "A slow run in the heat counts as a normal one");

    const hot = TuneInPlanner.plan(flatRuns, now, "normal", { tempC: 31, feelsC: 33 }).info;
    assert(hot.targetPace > base.targetPace * 1.04 && hot.heat === 0.06, `Hot today: target eased (${hot.targetPace.toFixed(0)} vs ${base.targetPace.toFixed(0)} s/km)`);

    // Summer: every run in 36°C, a best 5K a little quicker than usual; today a cooler 30°C. The 5K
    // cap must be heat-adjusted like "usual", or every feel lands on the same target
    const summer = [...fakeRuns(8, 5, 434, now), ...fakeRuns(1, 5, 425, now - 30 * 86400000)].map(r => Object.assign({}, r, { weather: { feelsC: 36 } }));
    const today = { tempC: 29, feelsC: 30 };
    const [st, sn, sf] = ["tired", "normal", "fresh"].map(f => TuneInPlanner.plan(summer, now, f, today).info);
    assert(st.targetPace > sn.targetPace + 3 && sn.targetPace < sn.usualPace - 3 && sf.targetPace <= sn.targetPace,
        `Hot runs, cooler day: tired ${st.targetPace.toFixed(0)}, normal ${sn.targetPace.toFixed(0)}, fresh ${sf.targetPace.toFixed(0)} s/km (fresh stops at 5K pace)`);
    assert(sn.p5 < sn.usualPace, "The 5K cap is on today's footing, quicker than usual");

    // A Tune-In hit on pace, but with heart rate near max: the next one doesn't step up
    const plan = TuneInPlanner.plan(flatRuns, now);
    const tune = plan.session.tuneIn;
    const tuneRun = (avgHr) => {
        const time = plan.info.totalMin * 60, pace = plan.info.targetPace - 3, start = now - 3600000;
        return {
            runId: start, startTime: start, endTime: start + time * 1000, distance: time / pace * 1000, time, pace,
            timeSeries: [{ distance: 0, time: 0 }, { distance: time / pace * 1000, time: time * 1000 }],
            guided: { tuneIn: tune }, hr: { samples: [[400000, avgHr], [900000, avgHr]], avg: avgHr, max: avgHr },
        };
    };
    const withMax = flatRuns.map((r, i) => i < 3 ? Object.assign({}, r, { hr: { samples: [], avg: 150, max: 190 } }) : r);
    const redline = TuneInPlanner.plan([...withMax, tuneRun(182)], now + 1000).info;
    const comfy = TuneInPlanner.plan([...withMax, tuneRun(155)], now + 1000).info;
    assert(redline.baseStep < base.baseStep, `Hit, but at ${Math.round(182 / 190 * 100)}% of max heart rate: next step shrinks`);
    assert(comfy.baseStep > base.baseStep + 0.007, "Hit with heart rate to spare: next step grows more");
})();
