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

// ─── Adjusting today's Tune-In ───────────────────────────────────────────────

(function testAdjustToday() {
    const now = Date.UTC(2026, 9, 21);
    const runs = [...fakeRuns(8, 5, 360, now), ...fakeRuns(1, 5, 300, now - 30 * 86400000)];
    const base = TuneInPlanner.plan(runs, now).info;
    assert(!base.adjusted && base.warmupS === 300 && base.cooldownS === 180 && base.planned === undefined, "Unadjusted: the app's 5 + main + 3 minutes");

    const p = TuneInPlanner.plan(runs, now, "normal", null, { warmupS: 600, mainS: base.mainS + 600, cooldownS: 0 });
    const i = p.info, segs = p.session.segments;
    assert(i.adjusted && segs[0].duration === 10 && segs[segs.length - 1].role !== "cooldown", "Warm-up 10 min, no cool-down when you choose 0");
    assert(Math.round(segs.slice(1).reduce((a, s) => a + s.duration * 60, 0)) === base.mainS + 600, "The main set fills the minutes you chose");
    assert(p.session.tuneIn.mainStartMs === 605000 && p.session.tuneIn.mainEndMs === 605000 + (base.mainS + 600) * 1000, "The main set's window moves with the warm-up");
    assert(p.session.tuneIn.planned.mainS === base.mainS, "What the app planned is kept with the run");
    const riegel = Math.pow((base.mainS + 600) / base.mainS, 0.06 / 1.06);
    assert(Math.abs(i.targetPace / base.targetPace - riegel) < 0.01, `A longer main set eases the target by Riegel (${((riegel - 1) * 100).toFixed(1)}%)`);
    const shorter = TuneInPlanner.plan(runs, now, "normal", null, { mainS: base.mainS - 600 }).info;
    assert(Math.abs(shorter.targetPace - base.targetPace) < 3 && !shorter.eased, "A shorter one keeps the target");
    const wild = TuneInPlanner.plan(runs, now, "normal", null, { warmupS: 0, mainS: 99999, cooldownS: 5000 }).info;
    assert(wild.warmupS === 180 && wild.mainS === 3600 && wild.cooldownS === 600, "Choices stay in their limits (warm-up 3-15, main 10-60, cool-down 0-10 min)");
    assert(wild.spike && !base.spike, "Way past your longest run of the last 30 days: flagged");

    // Missing a target you made longer doesn't make the next one easier; missing the planned one does
    const tuneRun = (plan, paceSec) => {
        const start = now - 3600000, t = plan.session.tuneIn;
        const time = (t.mainEndMs + 180000) / 1000;
        return { runId: start, startTime: start, endTime: start + time * 1000, distance: time / paceSec * 1000, time, pace: paceSec,
            timeSeries: [{ distance: 0, time: 0 }, { distance: time / paceSec * 1000, time: time * 1000 }],
            guided: { title: plan.session.title, segments: plan.session.segments, tuneIn: t } };
    };
    const later = now + 1000;
    const plain = TuneInPlanner.plan(runs, now);
    const missedLonger = TuneInPlanner.plan([...runs, tuneRun(p, i.targetPace * 1.08)], later).info;
    const missedPlain = TuneInPlanner.plan([...runs, tuneRun(plain, base.targetPace * 1.08)], later).info;
    assert(Math.abs(missedLonger.baseStep - base.baseStep) < 1e-9 && missedLonger.last.longer, "Missed a set you made longer: the step stays");
    assert(missedPlain.baseStep < base.baseStep, "Missed the planned set: the step shrinks");
})();

// ─── Further: your pace, a little more distance each time ────────────────────

(function testFurther() {
    const now = Date.UTC(2026, 9, 21);
    const runs = [...fakeRuns(8, 5, 360, now), ...fakeRuns(1, 5, 300, now - 30 * 86400000)];
    assert(!TuneInPlanner.further(fakeRuns(4, 5, 360, now), now).ready, "Further also needs 5 recent runs");

    const p = TuneInPlanner.further(runs, now);
    const i = p.info, t = p.session.tuneIn;
    assert(i.why === "first" && t.mode === "further" && Math.abs(i.anchorPace - 360) <= 1, "First one: your usual pace");
    assert(Math.abs(i.estKm - 5) < 0.3, `First one: about your usual distance in all (${i.estKm.toFixed(2)} km)`);
    const pieces = p.session.segments.filter(s => s.label === "Further");
    assert(pieces.length >= 3 && pieces.every(s => s.pace === i.anchorPace && s.role === "cruise"), "The main stretch: pieces at your pace, for the coach to check");
    assert(Math.abs(pieces.reduce((a, s) => a + s.duration * 60, 0) - t.targetM / 1000 * i.anchorPace) < 1, "Pieces add up to the distance at the pace");
    assert(/^Further: \d/.test(pieces[0].say) && /to go/.test(pieces[1].say) && /Last stretch/.test(pieces[pieces.length - 1].say), "The voice counts the distance down");

    const nudged = TuneInPlanner.further(runs, now, { nudge: 10 }).info;
    assert(nudged.anchorPace === i.anchorPace + 10 && nudged.nudge === 10, "Nudged 10 s easier");
    assert(TuneInPlanner.further(runs, now, { nudge: 500 }).info.nudge === 60, "Nudges stay within a minute");

    // A finished Further run: warm-up easy, the main stretch at `pace` (the last third `fade` slower), cool-down
    let clock = now;
    const furtherRun = (plan, pace, fade = 1, stopAtMs = null) => {
        clock += 2 * 86400000;
        const tu = plan.session.tuneIn, ts = [{ distance: 0, time: 0 }];
        const end = stopAtMs || tu.mainEndMs + 180000;
        const third = tu.mainStartMs + (tu.mainEndMs - tu.mainStartMs) * 2 / 3;
        let d = 0;
        for (let ms = 10000; ms <= end; ms += 10000) {
            const p = ms <= tu.mainStartMs || ms > tu.mainEndMs ? 420 : ms > third ? pace * fade : pace;
            d += 10 / p * 1000;
            ts.push({ distance: d, time: ms });
        }
        return { runId: clock, startTime: clock, endTime: clock + end, distance: d, time: end / 1000, pace: end / d,
            timeSeries: ts, guided: { title: plan.session.title, segments: plan.session.segments, tuneIn: tu } };
    };
    const at = () => clock + 3600000;
    const held = furtherRun(p, i.anchorPace);
    const r = TuneInPlanner.result(held);
    assert(r.mode === "further" && r.held && Math.abs(r.metres - t.targetM) < 60 && Math.abs(r.fade - 1) < 0.01, "Held: the distance at the pace, no fade");
    const p2 = TuneInPlanner.further([...runs, held], at());
    assert(p2.info.why === "held" && Math.abs(p2.session.tuneIn.targetM - Math.round(t.targetM * 1.06 / 100) * 100) <= 100, `Held it: about 6% further (${t.targetM} -> ${p2.session.tuneIn.targetM} m)`);

    const faded = furtherRun(p2, i.anchorPace, 1.08);
    assert(!TuneInPlanner.result(faded).held && TuneInPlanner.result(faded).fade > 1.05, "Faded: the last third slower");
    const p3 = TuneInPlanner.further([...runs, held, faded], at());
    assert(p3.info.why === "repeat" && p3.session.tuneIn.targetM === p2.session.tuneIn.targetM, "Faded: the same distance again");
    const quit = furtherRun(p3, i.anchorPace, 1, p3.session.tuneIn.mainStartMs + 300000);
    const p4 = TuneInPlanner.further([...runs, held, faded, quit], at());
    assert(p4.info.why === "shrink" && Math.abs(p4.session.tuneIn.targetM - p3.session.tuneIn.targetM * 0.9) <= 100, "Two in a row not held: 10% shorter");

    // Today's choices: further by choice and not managed is no penalty; tired holds
    const longer = TuneInPlanner.further([...runs, held], at(), { adjust: { mainM: p2.session.tuneIn.plannedM + 2000 } });
    assert(longer.info.adjusted && longer.session.tuneIn.targetM === p2.session.tuneIn.plannedM + 2000, "Adjust today: a longer main stretch");
    const triedLonger = furtherRun(longer, i.anchorPace, 1.08);
    const p5 = TuneInPlanner.further([...runs, held, triedLonger], at());
    assert(p5.info.why === "longer" && p5.session.tuneIn.targetM === longer.session.tuneIn.plannedM, "Went longer by choice and faded: back to the plan, no cut");
    assert(TuneInPlanner.further([...runs, held], at(), { feel: "tired" }).info.why === "tired", "Tired: holds the distance");

    // The ceiling: 10% past your longest run of the last 30 days, whole run included.
    // After a break, a long Further run from before it doesn't set today's distance.
    const longAgo = Object.assign(furtherRun(p, i.anchorPace), {});
    longAgo.guided = { tuneIn: Object.assign({}, longAgo.guided.tuneIn, { targetM: 12000, plannedM: 12000 }), segments: [] };
    const shift = (r, t) => Object.assign(r, { startTime: t, runId: t, endTime: t + r.time * 1000 });
    const later2 = clock + 40 * 86400000;
    const back = [...fakeRuns(6, 5, 360, later2), shift(longAgo, later2 - 35 * 86400000)];
    const res = TuneInPlanner.further(back, later2).info;
    assert(res.capped && res.estKm <= res.longestKm * 1.1 + 0.05 && res.targetM < 12000,
        `Back from a break: held to 10% past your recent longest (${res.estKm.toFixed(2)} km vs ${res.longestKm.toFixed(2)} km)`);
    const pushed = TuneInPlanner.further(back, later2, { adjust: { mainM: 9000 } }).info;
    assert(pushed.spike && pushed.targetM === 9000, "You can still choose more today; the card warns");

    // Further runs don't move the Faster step or its template turn
    const faster = TuneInPlanner.plan(runs, now).info;
    const afterFurther = TuneInPlanner.plan([...runs, faded], at()).info;
    assert(afterFurther.baseStep === faster.baseStep && afterFurther.template === faster.template, "Faster ignores Further runs");
})();
