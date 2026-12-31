// strength-plan.test.js — Gym, walks and the strength planner (strength-plan.js)

const { assert, assertApprox, fakeRuns, sampleRun, benchEx, gym } = require("./helpers");
const { calcPaceTrend } = require("../performance.js");
const { TuneInPlanner } = require("../coach.js");

// ─── Gym and walks ───────────────────────────────────────────────────────────

console.log("\n=== Strength Planner Tests ===\n");

const SP = require("../strength-plan.js");
const pushEx = { id: "pushup", name: "Push-up", sets: 3, repLow: 8, repHigh: 12, stepKg: 0, restSec: 90 };

(function testStrengthTargets() {
    let t = SP.target(benchEx, []);
    assert(t.action === "first" && t.weight === null && t.reps === 8 && t.sets === 3, "First time: you pick the weight, bottom of the rep range");
    assert(SP.target(pushEx, []).weight === 0, "Bodyweight first time: no weight to pick");

    t = SP.target(benchEx, [gym(1, 60, 8, [8, 8, 9])]);
    assert(t.action === "rep" && t.weight === 60 && t.reps === 9, "Hit every set: one more rep, same weight");
    t = SP.target(benchEx, [gym(1, 60, 12, [12, 12, 12])]);
    assert(t.action === "step" && t.weight === 62.5 && t.reps === 8, "Hit the top of the range: add weight, back to the bottom");
    t = SP.target({ ...benchEx, stepKg: 5 }, [gym(1, 100, 12, [12, 12, 12])]);
    assert(t.weight === 105, "Steps by the exercise's own increment");
    t = SP.target(pushEx, [gym(1, 0, 12, [12, 12, 12], pushEx)]);
    assert(t.action === "rep" && t.reps === 13 && t.weight === 0, "Bodyweight: reps keep climbing");

    t = SP.target(benchEx, [gym(1, 60, 10, [10, 9, 8])]);
    assert(t.action === "hold" && t.weight === 60 && t.reps === 10, "Missed once: same target again");
    t = SP.target(benchEx, [gym(1, 60, 10, [10, 10])]);
    assert(t.action === "hold", "Fewer sets than planned counts as a miss");
    t = SP.target(benchEx, [gym(1, 60, 10, [10, 9, 8]), gym(2, 60, 10, [10, 8, 8])]);
    assert(t.action === "back" && t.weight === 55 && t.reps === 8, "Missed twice: 10% off, rounded to a real weight, bottom of the range");
    t = SP.target(benchEx, [gym(1, 60, 10, [9, 9, 9]), gym(2, 60, 10, [9, 9, 9]), gym(3, 55, 8, [7, 7, 7])]);
    assert(t.action === "hold" && t.weight === 55, "A miss after backing off starts counting again at the new weight");
    t = SP.target(benchEx, [gym(1, 60, 10, [10, 9, 8]), gym(2, 60, 10, [10, 10, 10]), gym(3, 60, 11, [11, 10, 10])]);
    assert(t.action === "hold", "Misses have to be in a row");
    t = SP.target(pushEx, [gym(1, 0, 10, [8, 8, 8], pushEx), gym(2, 0, 10, [8, 8, 8], pushEx)]);
    assert(t.action === "back" && t.reps === 8, "Bodyweight missed twice: fewer reps");

    t = SP.target(benchEx, [gym(1, 60, 12, [12, 12, 12])], "tired");
    assert(t.action === "hold" && t.weight === 60 && t.reps === 12, "Tired today: no step up");
    t = SP.target(benchEx, [gym(1, 60, 8, [8, 8, 8]), { activity: "strength", startTime: 9e12, endTime: null, exercises: [] }, { startTime: 9e12, endTime: 1, distance: 5000 }]);
    assert(t.reps === 9, "Unfinished sessions and runs don't affect suggestions");
    t = SP.target(benchEx, [gym(1, 60, 8, [8, 8, 8]), gym(2, 40, 8, [8, 8, 8], { id: "row", name: "Row" })]);
    assert(t.weight === 60, "Other exercises don't affect this one");
})();

(function testStrengthVoiceAndNumbers() {
    assert(SP.spokenSet("Bench press", 8, 60) === "Bench press. 8 reps at 60 kilos.", "Spoken set with weight");
    assert(SP.spokenSet("Push-up", 12, 0) === "Push-up. 12 reps.", "Spoken set, bodyweight");
    const cues = SP.restCues(90, "Squat. 8 reps at 80 kilos.");
    assert(cues.length === 3 && cues[0].inMs === 0 && /Rest 90 seconds/.test(cues[0].text) && /Next: Squat/.test(cues[0].text), "Rest: says how long and what's next");
    assert(cues[1].inMs === 80000 && cues[1].text === "10 seconds.", "Rest: warns at 10 seconds");
    assert(cues[2].inMs === 90000 && /^Go\. Squat/.test(cues[2].text), "Rest: calls the next set");
    assert(SP.restCues(15, "x").length === 2, "Short rest: no 10-second warning");

    assertApprox(SP.oneRepMax(100, 10), 133.3, 0.1, "Estimated 1RM (Epley)");
    assert(SP.oneRepMax(100, 1) === 100, "A single is your 1RM");
    assert(SP.volume(gym(1, 60, 8, [8, 8, 8])) === 1440, "Volume: weight times reps");
    const p = SP.progress([gym(1, 60, 8, [8, 8, 8]), gym(2, 70, 8, [8, 8, 7])]);
    assert(p.length === 1 && p[0].sessions === 2 && p[0].weight === 70 && p[0].reps === 8 && p[0].change > 0, "Progress: latest lift and gain per exercise");
    const c = SP.custom("  Cable Fly! ", { weights: true });
    assert(c.id === "custom-cable-fly" && c.name === "Cable Fly!" && c.stepKg === 2.5, "Your own exercise with weights");
    assert(SP.custom("Plank").id !== "plank", "Your own Plank doesn't share history with the preset");
    assert(SP.custom("पुश अप").id.length > "custom-".length, "A name in another script still gets an id");
    const own = SP.custom("Bear crawl");
    assert(own.stepKg === 0 && !own.ladder && !own.unit && SP.target(own, []).weight === 0, "Your own exercise is bodyweight by default");
    const ownHold = SP.custom("Dead hang", { timed: true });
    assert(ownHold.unit === "s" && SP.target(ownHold, []).reps === 20, "Your own timed hold");
    assert(SP.DEFAULT_ROUTINES.every(r => r.exercises.every(Boolean)), "Starter workouts all use real exercises");
    assert(SP.DEFAULT_ROUTINES.every(r => r.exercises.every(e => e.group === "No equipment")), "Starter workouts need no equipment at all");
    assert(SP.PRESETS.every(p => SP.GROUPS.includes(p.group)) && new Set(SP.PRESETS.map(p => p.id)).size === SP.PRESETS.length, "Every preset has a group and its own id");
    assert(SP.PRESETS.filter(p => p.ladder).every(p => p.level < p.ladder.length), "Every ladder starts on a real rung");
})();

(function testBodyweightLadders() {
    const push = SP.PRESETS.find(p => p.id === "push");
    const plank = SP.PRESETS.find(p => p.id === "plank");
    const on = (day, level, target, done, ex = push) => {
        const s = gym(day, 0, target, done, ex);
        s.exercises[0].level = level;
        s.exercises[0].unit = ex.unit;
        return s;
    };
    let t = SP.target(push, []);
    assert(t.variation === "Push-up" && t.reps === 6 && t.level === 3 && t.weight === 0, "First time: a sensible rung, no weight to pick");

    t = SP.target(push, [on(1, 3, 6, [6, 6, 7])]);
    assert(t.action === "rep" && t.reps === 7 && t.variation === "Push-up", "Hit it: one more rep on the same variation");
    t = SP.target(push, [on(1, 3, 6, [10, 9, 9])]);
    assert(t.reps === 10, "Did more than asked: builds on what you did, not the old target");
    t = SP.target(push, [on(1, 3, 6, [20, 15, 14])]);
    assert(t.action === "harder" && t.variation === "Diamond push-up" && t.reps === 6, "Far too easy: straight on to the next variation");
    t = SP.target(push, [on(1, 3, 12, [12, 12, 12])]);
    assert(t.action === "harder" && t.level === 4 && t.reps === 6 && /Mastered Push-up/.test(t.why), "Top of the range: next variation, bottom of the range");
    t = SP.target(push, [on(1, 3, 11, [12, 12, 11])]);
    assert(t.action === "rep" && t.level === 3 && t.reps === 12, "All sets must reach the top before moving up");
    t = SP.target(push, [on(1, 5, 12, [12, 12, 12])]);
    assert(t.action === "load" && t.level === 5 && t.reps === 12 && /backpack/.test(t.why), "Top of the ladder: reps stop at the top of the range, and it asks for load instead");
    t = SP.target(push, [on(1, 5, 10, [10, 10, 10])]);
    assert(t.action === "rep" && t.reps === 11, "Top of the ladder: reps still climb up to the top of the range");
    // A last rung with its own range: Nordic lowers are 3-6, not 6-12
    const curl = SP.PRESETS.find(p => p.id === "legcurl");
    const curlAt = (level, reps) => ({ activity: "strength", startTime: 1, endTime: 2, exercises: [{ id: "legcurl", level, sets: reps.map(r => ({ weight: 0, reps: r, target: reps[0] })) }] });
    t = SP.target(curl, [curlAt(2, [12, 12, 12])]);
    assert(t.action === "harder" && t.variation === "Nordic lower, feet under the bed" && t.reps === 3, "Moving up to Nordic lowers starts at 3 reps");
    t = SP.target(curl, [curlAt(3, [6, 6, 6])]);
    assert(t.action === "load" && t.reps === 6, "Nordic lowers top out at 6");
    t = SP.target(SP.PRESETS.find(p => p.id === "calftest"), []);
    assert(t.action === "test" && t.reps === 25 && t.sets === 2, "The calf test asks for as many as you can, one leg a set");

    t = SP.target(push, [on(1, 3, 8, [8, 7, 6])]);
    assert(t.action === "hold" && t.reps === 8 && t.level === 3, "Missed once: same again");
    t = SP.target(push, [on(1, 3, 9, [8, 7, 6]), on(2, 3, 9, [9, 7, 6])]);
    assert(t.action === "back" && t.reps === 7 && t.level === 3, "Missed twice: fewer reps first");
    t = SP.target(push, [on(1, 3, 6, [5, 4, 4]), on(2, 3, 6, [6, 5, 4])]);
    assert(t.action === "easier" && t.variation === "Knee push-up" && t.reps === 9, "Missed twice at the bottom of the range: the variation below, mid-range");
    t = SP.target(push, [on(1, 0, 6, [4, 4, 4]), on(2, 0, 6, [4, 4, 3])]);
    assert(t.level === 0 && t.reps === 6, "Bottom of the ladder: nowhere easier to go");
    t = SP.target(push, [on(1, 3, 6, [5, 5, 5]), on(2, 4, 6, [5, 5, 5])]);
    assert(t.action === "hold", "Misses on different variations don't add up");
    t = SP.target(push, [on(1, 3, 12, [12, 12, 12])], "tired");
    assert(t.action === "hold" && t.level === 3, "Tired today: stay on this variation");

    // An easier week in the plan: a set fewer, nothing steps up
    const easy = { deload: true };
    t = SP.target(push, [on(1, 3, 6, [6, 6, 7])], "normal", easy);
    assert(t.action === "deload" && t.sets === 2 && t.reps === 6 && t.level === 3 && t.deload, "Easier week: 2 sets at last time's reps instead of one more");
    t = SP.target(push, [on(1, 3, 12, [12, 12, 12])], "normal", easy);
    assert(t.action === "deload" && t.variation === "Push-up" && t.reps === 12, "Easier week: no moving up the ladder");
    t = SP.target(push, [on(1, 3, 9, [8, 7, 6]), on(2, 3, 9, [9, 7, 6])], "normal", easy);
    assert(t.action === "back" && t.reps === 7 && t.sets === 2 && /^Missed twice/.test(t.why), "Easier week: a miss still eases off, and says why");
    t = SP.target(benchEx, [gym(1, 60, 12, [12, 12, 12])], "normal", easy);
    assert(t.weight === 60 && t.reps === 12 && t.sets === 2, "Easier week with weights: same weight, a set fewer");
    t = SP.target(push, [], "normal", easy);
    assert(t.action === "first" && t.sets === 2, "Easier week, first time: a set fewer too");
    const calfTest = SP.PRESETS.find(p => p.id === "calftest");
    assert(SP.target(calfTest, [], "normal", easy).sets === 2 && SP.target(calfTest, [], "normal", easy).action === "test", "The calf test is the same in an easier week");
    assert(SP.deloadSets(3) === 2 && SP.deloadSets(5) === 3 && SP.deloadSets(1) === 1, "A third fewer sets, never none");
    // The week after picks up from before it
    const lighter = on(8, 3, 7, [7, 7]);
    lighter.deload = true;
    t = SP.target(push, [on(1, 3, 7, [7, 7, 7]), lighter]);
    assert(t.action === "rep" && t.reps === 8 && t.sets === 3, "After the easier week: one more rep, from the last normal workout");

    // Timed holds
    t = SP.target(plank, []);
    assert(t.unit === "s" && t.reps === 20 && t.variation === "Plank", "Holds start at the bottom of their range, in seconds");
    t = SP.target(plank, [on(1, 1, 20, [20, 20, 20], plank)]);
    assert(t.reps === 25 && /5 more seconds/.test(t.why), "Hold hit: 5 seconds more");
    t = SP.target(plank, [on(1, 1, 60, [60, 60, 60], plank)]);
    assert(t.variation === "Long-lever plank" && t.reps === 20, "A 60 s hold on every set: next variation");
    t = SP.target(plank, [on(1, 1, 40, [40, 30, 25], plank), on(2, 1, 40, [38, 30, 25], plank)]);
    assert(t.action === "back" && t.reps === 30, "Hold missed twice: 10 seconds less");

    // Choosing by hand
    let chosen = SP.change(push, SP.target(push, []), -1);
    assert(chosen.variation === "Knee push-up" && chosen.reps === 6 && chosen.why === "", "Easier: one rung down");
    assert(SP.change(push, { level: 5 }, 1) === null && SP.change(push, { level: 0 }, -1) === null, "No rung past either end");
    assert(SP.change(SP.custom("Bear crawl"), { level: 0 }, 1) === null, "No ladder, nothing to change");

    // Stopping early isn't failing
    const pushEx = SP.PRESETS.find(p => p.id === "push");
    const bw = (day, reps, target = 8) => ({ activity: "strength", startTime: day * 86400000, endTime: day * 86400000 + 1,
        exercises: [{ id: "push", level: 3, sets: reps.map(r => ({ weight: 0, reps: r, target })) }] });
    t = SP.target(pushEx, [bw(1, [8])]);
    assert(t.action === "hold" && t.reps === 8 && t.level === 3, "One set on target, then skipped: same again, no step up");
    t = SP.target(pushEx, [bw(1, [8]), bw(2, [8]), bw(3, [8, 8])]);
    assert(t.action === "hold" && t.reps === 8, "Skipping again and again never eases the plan");
    t = SP.target(pushEx, [bw(1, [5, 5, 5]), bw(2, [8]), bw(3, [5, 5, 5])]);
    assert(t.action === "back", "Real misses still count across a session you cut short");
    t = SP.target(Object.assign({}, pushEx, { sets: 4 }), [bw(1, [8, 8, 8])]);
    assert(t.action === "hold" && t.reps === 8, "Adding a set: the first go at it isn't held against you");
    const later = SP.target(push, [on(1, chosen.level, 6, [7, 7, 7])]);
    assert(later.variation === "Knee push-up" && later.reps === 8, "Your choice is remembered next time");

    // Voice
    assert(SP.spokenSet("Plank", 30, 0, "s") === "Plank. 30 seconds.", "Spoken hold");
    const h = SP.holdCues(30, "Plank");
    assert(h[0].text === "Plank. 30 seconds. Go." && h[1].inMs === 20000 && h[2].inMs === 30000 && h[2].text === "Stop.", "A hold is counted by voice");
    assert(SP.holdCues(15, "Plank").length === 2, "Short hold: no 10-second warning");
    assert(SP.after(h, 1000)[2].inMs === 31000, "Cues chain after a hold");
    assert(/Tap start/.test(SP.restCues(60, "Plank. 30 seconds.", { nextIsHold: true }).pop().text), "A hold after a rest waits for your tap");
    assert(SP.totalReps({ exercises: [{ sets: [{ reps: 10 }] }, { unit: "s", sets: [{ reps: 30 }] }] }) === 10, "Seconds don't count as reps");
    assert(SP.totalHeld({ exercises: [{ sets: [{ reps: 10 }] }, { unit: "s", sets: [{ reps: 30 }, { reps: 25 }] }] }) === 55, "Seconds held add up");
    const home = SP.DEFAULT_ROUTINES.flatMap(r => r.exercises.map(e => e.id));
    assert(home.includes("packrow") && !home.includes("pull") && !home.includes("row"), "Pulling with no bar: starter workouts use a backpack");
    assert(home.includes("beddip"), "Starter workouts have bed dips");

    // The full-body plan
    const kinds = ["push", "pull", "legs", "hinge", "core"];
    assert(SP.DEFAULT_ROUTINES.every(r => kinds.every(k => r.exercises.some(e => SP.patternOf(e.id) === k))),
        "Every starter workout trains pushing, pulling, legs, back of the hips and core");
    assert(SP.DEFAULT_ROUTINES.every(r => r.exercises.length >= 5 && r.exercises.length <= 7), "Starter workouts are 5 to 7 exercises");
    assert(SP.PRESETS.filter(p => p.group === "No equipment").every(p => SP.patternOf(p.id) !== "other" || ["burpee", "wallsit", "shortfoot", "toeyoga", "balance", "calftest"].includes(p.id)),
        "Home exercises count towards a movement in the weekly report");
    const newOnes = ["beddip", "pike", "towelrow", "stepup", "lunge", "legcurl", "deadbug", "copenhagen"];
    assert(newOnes.every(id => SP.PRESETS.find(p => p.id === id).ladder.every(v => SP.how(v))), "Every step of the new exercises says how to do it");

    // Saved workouts from before the plan
    const oldStarters = { progressId: "strength-routines", routines: [
        { id: "a", title: "Home A", exercises: ["push", "squat", "plank"].map(id => ({ id })) },
        { id: "b", title: "Home B", exercises: ["packrow", "back", "bridge", "sideplank"].map(id => ({ id })) },
    ] };
    const up1 = SP.upgradeRoutines(oldStarters);
    assert(up1 && up1.routines.map(r => r.id).join() === "fb-a,fb-b,fb-c" && up1.plan === SP.PLAN_VERSION, "Untouched old starters give way to the full-body plan");
    const edited = { routines: [{ id: "a", title: "Mine", exercises: ["push", "plank"].map(id => ({ id })) }, { id: "x", title: "Legs", exercises: [{ id: "squat" }] }] };
    const up2 = SP.upgradeRoutines(edited);
    assert(up2.routines.map(r => r.id).join() === "a,x,fb-a,fb-b,fb-c", "Workouts you changed or made stay, with the plan added after");
    assert(SP.upgradeRoutines(Object.assign({}, up2, { plan: SP.PLAN_VERSION })) === null, "Upgraded once only");
    assert(SP.upgradeRoutines({ routines: up2.routines }).routines.length === 5, "An older phone saving over it doesn't add the plan twice");

    // Up next: the one after the last you did
    const plan = SP.DEFAULT_ROUTINES;
    const did = (title, t) => ({ activity: "strength", title, startTime: t, endTime: t + 1 });
    assert(SP.upNext(plan, []) === 0, "Up next: A to begin with");
    assert(SP.upNext(plan, [did("Full body A", 1), did("Full body B", 2)]) === 2, "Up next: C after B");
    assert(SP.upNext(plan, [did("Full body C", 5), did("Full body A", 1)]) === 0, "Up next: back to A after C");
    const renamed = plan.map((r, i) => i === 1 ? Object.assign({}, r, { title: "Push day" }) : r);
    assert(SP.upNext(renamed, [Object.assign(did("Full body B", 2), { routine: plan[1].id })]) === 2, "Up next: renaming a workout doesn't lose your place");
    assert(SP.upNext(plan, [did("Something else", 9)]) === 0, "Up next: A after a workout not in the list");

    // What Stats shows
    const p = SP.progress([Object.assign(on(1, 3, 6, [6, 6, 6]), {}), (() => { const s = on(2, 4, 6, [6, 6, 6]); Object.assign(s.exercises[0], { variation: "Diamond push-up", levels: 6 }); return s; })()]);
    assert(p[0].variation === "Diamond push-up" && p[0].level === 4 && p[0].levels === 6 && p[0].sessions === 2, "Progress shows your latest variation and step");
})();

(function testOtherActivitiesStayOutOfRunningNumbers() {
    const { calcWeeklyVolume, findBestEfforts } = require("../performance.js");
    const now = Date.UTC(2026, 9, 1, 12);
    const walk = Object.assign(sampleRun(900, now - 86400000), { activity: "walk" });
    const session = gym(now / 86400000 - 1, 60, 8, [8, 8, 8]);
    Object.assign(session, { distance: 0, time: 1800, pace: 0 });
    const others = [walk, session];
    assert(calcPaceTrend(others).length === 0, "Walks and gym sessions aren't in the pace trend");
    assert(findBestEfforts(others, [1])[1] === null, "...or your PBs");
    assert(calcWeeklyVolume(others, 2, now).every(w => w.km === 0), "...or weekly running volume");
    assert(RunAnalysis.fiveKPace(others, now) === null && RunAnalysis.vo2max(others, now) === null, "...or your 5K prediction and VO2max");
    assert(RunAnalysis.groupRoutes(others).length === 0, "...or your routes");
    const fast = Array.from({ length: 5 }, (_, i) => Object.assign(sampleRun(900, now - (i + 1) * 86400000), { activity: "walk" }));
    assert(TuneInPlanner.plan(fast, now).ready === false, "...or Tune-In's learning");
})();

(function testMissedTwiceAtTheVeryBottom() {
    const SP = require("../strength-plan.js");
    const push = SP.PRESETS.find(p => p.id === "push");
    const on = (day, target, reps) => ({ activity: "strength", startTime: day, endTime: day + 1, exercises: [{ id: "push", level: 0, sets: reps.map(r => ({ weight: 0, reps: r, target })) }] });
    let t = SP.target(push, [on(1, 6, [4, 4, 4]), on(2, 6, [4, 4, 3])]);
    assert(t.level === 0 && t.reps === 6 && t.action === "hold" && !/fewer/.test(t.why), `Easiest step, fewest reps, missed twice: doesn't promise fewer (${t.why})`);
    t = SP.target(push, [on(1, 9, [8, 7, 7]), on(2, 9, [8, 7, 7])]);
    assert(t.reps === 7 && /fewer reps/.test(t.why), "...but does take reps off while there are some to take");
})();
