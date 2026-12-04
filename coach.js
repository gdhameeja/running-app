// coach.js — Tune-In Runs: a run planned from your own recent runs, then
// coached by pace. TuneInPlanner runs here, before the run; the live half is
// PaceCoach.kt in the Android service (and FunCoach.kt for Fun Run games).
//
// Before the run (TuneInPlanner):
//  - Learns your usual pace from your last 10 runs (1.5 km+, last 120 days).
//    Recent runs count more, and runs far off the median (a walk, a race)
//    are left out. It needs 5 runs before it plans anything. Each run counts
//    as if it were flat and cool (hills and heat from enrich.js), and today's
//    target is turned back into your typical route and today's weather.
//  - Today's average is a few % quicker than usual: just outside your comfort
//    zone. The step grows after a Tune-In run you hit and shrinks after one
//    you missed (or hit with your heart rate near its max), and
//    "Tired"/"Fresh" nudge it for the day.
//  - It reaches that average with intervals (push, surge, float, recover):
//    the paces are solved so the time-weighted average speed is the target,
//    and capped by your predicted 5K pace so no part asks for more than
//    you've already shown you can do.
// During the run (PaceCoach.kt):
//  - Announces each part with its pace, and in steady parts of a minute or
//    more checks your pace over the last 20 s every 40 s.
//  - Two missed parts in a row make the rest of the run 4% gentler (at most
//    twice), so it never turns into a run you can't finish.

// Old Tune-In runs stored 1-5 effort check-ins; the run details still show them
const EFFORT_LABELS = { 1: "Too easy", 2: "Easy", 3: "Working", 4: "Hard", 5: "Maxed" };

const DAY_MS = 86400000;

function coachPace(sec) {
    const total = Math.round(sec);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const ROLE_LABELS = {
    warmup: "Warm up", settle: "Settle in", cruise: "Steady", push: "Push", surge: "Surge",
    float: "Float", recover: "Recover", cooldown: "Cool down",
};
// Run-screen colour for each role (styles.css .seg-*)
const ROLE_TYPES = {
    warmup: "warmup", settle: "run", cruise: "run", push: "sprint", surge: "sprint",
    float: "jog", recover: "jog", cooldown: "cooldown",
};

// Fun Run games are segments with a `game` (FunCoach.kt plays them)
function isFunRun(segments) {
    return (segments || []).some(s => s.game);
}

const TuneInPlanner = (() => {
    const NEED_RUNS = 5;
    const POOL = 10;
    const WINDOW_DAYS = 120;
    const BASE_STEP = 0.03, MIN_STEP = 0.01, MAX_STEP = 0.06;
    const FEEL_STEP = { tired: -0.02, normal: 0, fresh: 0.015 };
    const WARMUP_S = 300, COOLDOWN_S = 180;
    // Fastest average allowed, as a multiple of predicted 5K pace: a 12-40 min
    // main set at 5K pace is hard, but short of a race
    const AVG_CAP = 1.0;

    // [role, seconds, speed relative to the target average]; recover runs at your easy pace
    const TEMPLATES = [
        {
            name: "Waves", about: "steady running with one-minute pushes and floats",
            blocks: [[["cruise", 120, 1.0], ["push", 60, 1.07], ["float", 60, 0.95]]],
        },
        {
            name: "Surges", about: "short fast surges, each followed by an easy recovery",
            blocks: [[["cruise", 150, 1.0], ["surge", 20, 1.2], ["recover", 40]]],
        },
        {
            name: "Pyramid", about: "pushes of 30, 60 and 90 seconds and back down",
            blocks: [
                [["cruise", 90, 1.0], ["push", 30, 1.1], ["recover", 30]],
                [["cruise", 90, 1.0], ["push", 60, 1.08], ["recover", 45]],
                [["cruise", 90, 1.0], ["push", 90, 1.06], ["recover", 60]],
                [["cruise", 90, 1.0], ["push", 60, 1.08], ["recover", 45]],
            ],
        },
        {
            name: "Progression", about: "starts gentle and finishes strong",
            build: (mainS) => {
                const a = Math.round(mainS * 0.4 / 30) * 30, b = Math.round(mainS * 0.35 / 30) * 30;
                return [["cruise", a, 0.97], ["cruise", b, 1.0], ["push", mainS - a - b - 30, 1.03], ["surge", 30, 1.1]];
            },
        },
    ];

    function analysis() {
        return typeof RunAnalysis !== "undefined" ? RunAnalysis : require("./analysis.js");
    }

    function pool(runs, now) {
        return runs.filter(r => r.endTime && !r.activity && r.startTime < now && r.startTime > now - WINDOW_DAYS * DAY_MS &&
            r.distance >= 1500 && r.time >= 480 && r.pace >= 150 && r.pace <= 900)
            .sort((a, b) => b.startTime - a.startTime)
            .slice(0, POOL);
    }

    // A run's speed (m/s) as if it were flat and cool
    function normalSpeed(r) {
        const RA = analysis();
        return r.distance * RA.hillFactor(r) / r.time * (1 + RA.heatSlowdown(r.weather));
    }

    // Predicted 5K pace (s/km) from runs counted as if flat and cool (same window and
    // rules as RunAnalysis.fiveKPace), then put on a route with `hillFactor` in `heat`
    function fiveKToday(runs, now, hillFactor, heat) {
        const RA = analysis();
        const ok = runs.filter(r => r.endTime && r.startTime < now && r.distance >= 1500 && r.time > 0 && !r.activity &&
            r.time / (r.distance / 1000) >= RA.MIN_PACE);
        const recent = ok.filter(r => r.startTime > now - WINDOW_DAYS * DAY_MS);
        const use = recent.length ? recent : ok;
        if (!use.length) return null;
        const best = Math.min(...use.map(r => r.distance / normalSpeed(r) * Math.pow(5000 / r.distance, 1.06)));
        return best / 5 * hillFactor * (1 + heat);
    }

    // Usual speed (m/s, flat and cool): recency-weighted mean, leaving out runs 15%+ off the median
    function usualSpeed(runs) {
        const speeds = runs.map(normalSpeed);
        const sorted = [...speeds].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        let sum = 0, weights = 0;
        speeds.forEach((v, i) => {
            if (v < median * 0.85 || v > median * 1.15) return;
            const w = Math.pow(0.85, i);
            sum += w * v;
            weights += w;
        });
        return sum / weights;
    }

    // How a Tune-In run went: main-set pace against its target, judged on flat-
    // equivalent pace when the route's hills are known; plus heart rate if any
    function result(run) {
        const tune = run.guided && run.guided.tuneIn;
        if (!tune) return null;
        const RA = analysis();
        const series = RA.seriesForRun(run);
        const end = Math.min(tune.mainEndMs, run.time * 1000);
        const finished = run.time * 1000 >= tune.mainEndMs - 5000;
        if (!series || end - tune.mainStartMs < 60000) return { finished: false, pace: null, target: tune.targetPace, ratio: Infinity };
        const d = RA.distanceAtTime(series, end) - RA.distanceAtTime(series, tune.mainStartMs);
        const pace = d > 0 ? (end - tune.mainStartMs) / d : null;
        const hills = RA.hillFactor(run, tune.mainStartMs, end) / (tune.hillFactor || 1);
        const hr = RA.hrBetween(run, tune.mainStartMs, end);
        return { finished, pace, target: tune.targetPace, ratio: pace ? pace / hills / tune.targetPace : Infinity, hills, hr };
    }

    // Your highest heart rate seen across runs, once 3 runs have heart rate
    function maxHeartRate(runs) {
        const withHr = runs.filter(r => r.hr && r.hr.max);
        return withHr.length >= 3 ? Math.max(...withHr.map(r => r.hr.max)) : null;
    }

    // The learned step: bigger after a Tune-In run you hit, smaller after one you missed
    function learnedStep(runs, now) {
        const last = runs.filter(r => r.endTime && r.startTime < now && r.guided && r.guided.tuneIn)
            .sort((a, b) => b.startTime - a.startTime)[0];
        if (!last) return { step: BASE_STEP, last: null };
        const prev = last.guided.tuneIn.baseStep;
        const res = result(last);
        // Heart rate says how hard it really was: near your max is too far outside comfort
        const maxHr = maxHeartRate(runs);
        res.hrShare = res.hr && maxHr ? res.hr.avg / maxHr : null;
        let step = prev;
        if (!res.finished || res.ratio > 1.04 || res.hrShare > 0.92) step = Math.max(MIN_STEP, prev - 0.015);
        else if (res.ratio <= 1.01) step = Math.min(MAX_STEP, prev + (res.hrShare != null && res.hrShare < 0.85 ? 0.01 : 0.005));
        return { step, last: res };
    }

    function mainSeconds(runs) {
        const times = runs.map(r => r.time).sort((a, b) => a - b);
        const median = times[Math.floor(times.length / 2)];
        return Math.max(12, Math.min(40, Math.round((median - WARMUP_S - COOLDOWN_S) / 60))) * 60;
    }

    // The main set as [role, seconds, factor] parts that fill `mainS`
    function layout(tpl, mainS) {
        if (tpl.build) return tpl.build(mainS);
        const parts = [];
        let used = 0, i = 0;
        for (;;) {
            const block = tpl.blocks[i % tpl.blocks.length];
            const len = block.reduce((a, p) => a + p[1], 0);
            if (used + len > mainS) break;
            parts.push(...block);
            used += len;
            i++;
        }
        // Whatever's left is steady running at the start
        if (mainS > used) parts.unshift(["settle", mainS - used, 1.0]);
        return parts;
    }

    // Speeds (m/s) for the parts so the time-weighted average is `v`. Recovery
    // runs at your easy pace; a part that would go past its cap is held at the
    // cap and the others make up the difference.
    function solve(parts, v, easyV, capV) {
        const fixed = parts.map(p => p[0] === "recover" ? easyV : null);
        const total = parts.reduce((a, p) => a + p[1], 0);
        for (;;) {
            let fixedM = 0, weighted = 0;
            parts.forEach((p, j) => { if (fixed[j] != null) fixedM += fixed[j] * p[1]; else weighted += p[1] * p[2]; });
            const k = weighted > 0 ? (v * total - fixedM) / weighted : 0;
            const speeds = parts.map((p, j) => fixed[j] != null ? fixed[j] : k * p[2]);
            const over = parts.map((p, j) => fixed[j] == null && speeds[j] > capV(p[1]));
            if (!over.includes(true)) return { speeds, capped: fixed.some((f, j) => f != null && parts[j][0] !== "recover") };
            over.forEach((o, j) => { if (o) fixed[j] = capV(parts[j][1]); });
        }
    }

    // The fastest a part may go (m/s), from your predicted 5K pace and its length:
    // about 800 m race pace for 30 s, 3K pace up to 2 min, 5K pace beyond
    function capSpeed(p5, seconds) {
        if (!p5) return Infinity;
        return 1000 / (p5 * (seconds <= 30 ? 0.9 : seconds <= 120 ? 0.96 : 1.0));
    }

    // { ready: false, have, need } until there are enough runs, then
    // { ready: true, session, info }. `weather` is today's (enrich.js), if known.
    function plan(runs, now = Date.now(), feel = "normal", weather = null) {
        const recent = pool(runs, now);
        if (recent.length < NEED_RUNS) return { ready: false, have: recent.length, need: NEED_RUNS };

        // Your usual pace on your typical route, in today's weather
        const RA = analysis();
        const factors = recent.map(r => RA.hillFactor(r)).sort((a, b) => a - b);
        const hillFactor = factors[Math.floor(factors.length / 2)];
        const heat = RA.heatSlowdown(weather);
        const usual = usualSpeed(recent) / hillFactor / (1 + heat);
        const learned = learnedStep(runs, now);
        const step = Math.max(0, learned.step + (FEEL_STEP[feel] || 0));
        const done = runs.filter(r => r.endTime && r.guided && r.guided.tuneIn).length;
        const tpl = TEMPLATES[done % TEMPLATES.length];
        const mainS = mainSeconds(recent);
        const parts = layout(tpl, mainS);
        const easyV = usual * 0.87;
        const p5 = analysis().fiveKPace(runs, now);
        // The cap on the same footing as `usual`: your 5K as if flat and cool, then
        // on your usual route in today's weather (a raw 5K from hot-weather runs
        // would sit below a heat-adjusted usual and flatten every target to it)
        const p5Today = fiveKToday(runs, now, hillFactor, heat) || p5;

        // The step you've earned, never past 5K pace nor below your usual; then how
        // you feel: tired eases off even when the cap is what's holding you back,
        // fresh adds a little but still never past 5K pace
        const capV = p5Today ? 1000 / (p5Today * AVG_CAP) : Infinity;
        const want = usual * (1 + learned.step + (FEEL_STEP[feel] || 0));
        const earned = Math.max(usual, Math.min(usual * (1 + learned.step), capV));
        const v = Math.min(earned * (1 + (FEEL_STEP[feel] || 0)), Math.max(capV, usual));
        const solved = solve(parts, v, easyV, (seconds) => capSpeed(p5Today, seconds));
        const paces = solved.speeds.map(x => 1000 / x);
        const capped = solved.capped || v < want - 1e-9;

        const round5 = (x) => Math.round(x / 5) * 5;
        const seg = (role, seconds, pace) => ({
            type: ROLE_TYPES[role], duration: seconds / 60, role, pace,
            label: ROLE_LABELS[role],
            intensity: pace == null ? "Walk or jog" : `${ROLE_LABELS[role]} at ${coachPace(pace)} /km`,
        });
        const main = parts.map((p, i) => seg(p[0], p[1], round5(paces[i])));
        const segments = [seg("warmup", WARMUP_S, round5(1000 / easyV)), ...main, seg("cooldown", COOLDOWN_S, null)];

        // The average the rounded paces actually add up to
        const metres = main.reduce((a, s) => a + s.duration * 60 / s.pace * 1000, 0);
        const targetPace = mainS / (metres / 1000);
        const tuneIn = {
            template: tpl.name, usualPace: 1000 / usual, targetPace, step, baseStep: learned.step, feel,
            capped: !!capped, runsUsed: recent.length, hillFactor, heat,
            weather: weather ? { tempC: weather.tempC, feelsC: weather.feelsC } : undefined,
            mainStartMs: 5000 + WARMUP_S * 1000, mainEndMs: 5000 + (WARMUP_S + mainS) * 1000,
        };
        const total = Math.round((WARMUP_S + mainS + COOLDOWN_S) / 60);
        return {
            ready: true,
            info: Object.assign({ about: tpl.about, mainMin: mainS / 60, totalMin: total, last: learned.last, p5: p5Today }, tuneIn),
            session: {
                title: `Tune-In: ${tpl.name}`, type: "tune",
                description: `${total} min · ${mainS / 60} min main set averaging ${coachPace(targetPace)} /km`,
                segments, tuneIn,
            },
        };
    }

    return { plan, result, usualSpeed, maxHeartRate, NEED_RUNS, TEMPLATES };
})();

if (typeof module !== "undefined") module.exports = { TuneInPlanner, EFFORT_LABELS, coachPace, isFunRun };
