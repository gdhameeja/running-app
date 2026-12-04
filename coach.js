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
//    and capped by your speed curve (the quickest you've held each length of
//    time inside your runs) so no part asks for more than you've shown.
//  - Every fifth one is Intervals instead: 4-minute reps at your 5K pace with
//    3-minute jogs, judged on the reps alone and left out of the step.
// Adjusting today (the card's "Adjust today"): warm-up, main set and cool-down
// can be changed for one day. A longer main set eases the target the way
// Riegel's formula says pace slows with time, and a longer run you didn't
// manage never makes the next Tune-In easier.
//
// Further (the card's other mode): the same idea turned round. Your usual pace
// (nudged if you like) held for a little more distance each time: about 6% more
// after a run you held to the end without fading, the same again after one that
// faded, 10% less after two. Never more than 10% past your longest run of the
// last 30 days (Frandsen 2025: single runs past that came with more injuries).
// It has nothing to do with the training plan.
//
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

// 340 -> "5 40 per kilometre", 305 -> "5 oh 5 per kilometre", 360 -> "6 minutes per kilometre" (as PaceCoach.kt says it)
function spokenPace(sec) {
    const total = Math.round(sec);
    const m = Math.floor(total / 60), s = total % 60;
    if (s === 0) return `${m} minutes per kilometre`;
    return `${m} ${s < 10 ? "oh " + s : s} per kilometre`;
}

// 5500 -> "5.5 kilometres", 5000 -> "5 kilometres"
function spokenKm(m) {
    const km = Math.round(m / 100) / 10;
    return `${km} kilometre${km === 1 ? "" : "s"}`;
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
    // What "Adjust today" may choose (seconds; Further's main stretch in metres)
    const LIMITS = { warmupS: [180, 900], mainS: [600, 3600], cooldownS: [0, 600], mainM: [1000, 30000] };
    // Further: growth after a run you held, the cut after two that faded, and the
    // single-run ceiling against your longest run of the last 30 days
    const GROW = 1.06, SHRINK = 0.9, SPIKE = 1.1;
    // Further's main stretch is told in pieces of about this long, so the voice can count it down
    const PIECE_S = 300;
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
        {
            // Not an average to hit: 4-minute reps at your 5K pace with easy jogs
            // between, the best-studied way for runners to get quicker
            // (Helgerud 2007; Rosenblat 2021: longer reps, bigger gains)
            name: "Intervals", about: "4-minute reps at your 5K pace with 3-minute easy jogs between",
            intervals: { repS: 240, jogS: 180, maxReps: 5 },
        },
    ];

    function analysis() {
        return typeof RunAnalysis !== "undefined" ? RunAnalysis : require("./analysis.js");
    }

    const clamp = (x, [lo, hi]) => Math.max(lo, Math.min(hi, x));
    const median = (xs) => { const a = [...xs].sort((p, q) => p - q); return a[Math.floor(a.length / 2)]; };
    const modeOf = (r) => r.guided && r.guided.tuneIn ? r.guided.tuneIn.mode || "faster" : null;

    // One of today's adjustments, rounded and kept in its limits; else the plan's value
    function chosen(adjust, key, planned, unit) {
        const x = adjust && adjust[key];
        return Number.isFinite(x) ? clamp(Math.round(x / unit) * unit, LIMITS[key]) : planned;
    }

    // Holding a pace for longer is harder: Riegel's 1.06 exponent, as a pace factor (> 1 is slower)
    function longerEase(chosenS, plannedS) {
        return chosenS > plannedS ? Math.pow(chosenS / plannedS, 0.06 / 1.06) : 1;
    }

    // Your longest run of the 30 days before `now` (metres)
    function longest30(runs, now) {
        return Math.max(0, ...runs.filter(r => r.endTime && !r.activity && r.startTime < now && r.startTime >= now - 30 * DAY_MS).map(r => r.distance));
    }

    function segment(role, seconds, pace, extra = {}) {
        return Object.assign({
            type: ROLE_TYPES[role], duration: seconds / 60, role, pace,
            label: ROLE_LABELS[role],
            intensity: pace == null ? "Walk or jog" : `${ROLE_LABELS[role]} at ${coachPace(pace)} /km`,
        }, extra);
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

    // ─── Your speed curve: the quickest you've held each length of time ─────
    // Whole runs include warm-ups and cool-downs, so the best stretch inside a run
    // says more about what you can do. Each run's best 2, 4, 6, 10, 15, 20, 30
    // and 45 minutes, counted as if flat and cool like the run around it. Each
    // length takes your second-best run, so one GPS glitch or one run read as
    // hillier than it was can't set it. A part of a given length is then capped
    // at the best any nearby length predicts
    // (Riegel's 1.06 between them). The idea of Smyth & Muniz-Pumares 2020 and
    // Hunter et al. 2023: best efforts from training, not a test.
    const CURVE_S = [120, 240, 360, 600, 900, 1200, 1800, 2700];
    const CURVE_RUNS = 3;
    const effortCache = new Map();

    // { seconds: quickest pace (s/km) over any stretch that long } for one run, as if flat and cool
    function bestEfforts(r) {
        const key = `${r.runId}:${r.time}:${r.distance}`;
        if (effortCache.has(key)) return effortCache.get(key);
        const RA = analysis();
        const series = RA.seriesForRun(r);
        const out = {};
        if (series && series.length > 10 && r.distance > 0 && r.time > 0) {
            const flat = normalSpeed(r) / (r.distance / r.time);
            const T = series[series.length - 1].time;
            for (const d of CURVE_S) {
                if (T < d * 1000) break;
                let best = Infinity;
                for (let t = 0; t + d * 1000 <= T; t += 2000) {
                    const m = RA.distanceAtTime(series, t + d * 1000) - RA.distanceAtTime(series, t);
                    const pace = m > 0 ? d / (m / 1000) : Infinity;
                    if (pace >= RA.MIN_PACE && pace < best) best = pace;
                }
                if (best < Infinity) out[d] = best / flat;
            }
        }
        effortCache.set(key, out);
        return out;
    }

    // pace(seconds): the quickest pace (s/km, flat and cool) your recent runs say you
    // can hold that long, or null with fewer than 3 runs that have a GPS track
    function speedCurve(runs, now) {
        const recent = runs.filter(r => r.endTime && r.startTime < now && r.startTime > now - WINDOW_DAYS * DAY_MS &&
            !r.activity && r.distance >= 1000);
        const all = {};
        let used = 0;
        for (const r of recent) {
            const e = bestEfforts(r);
            if (!Object.keys(e).length) continue;
            used++;
            for (const d in e) (all[d] = all[d] || []).push(e[d]);
        }
        if (used < CURVE_RUNS) return null;
        const best = {};
        for (const d in all) if (all[d].length >= 2) best[d] = all[d].sort((a, b) => a - b)[1];
        const have = CURVE_S.filter(d => best[d]);
        if (!have.length) return null;
        return (seconds) => {
            const t = Math.max(seconds, 120);
            // From efforts within 3x either way; past them, from the longest
            let near = have.filter(d => d >= t / 3 && d <= t * 3);
            if (!near.length) near = [have[have.length - 1]];
            const pace = Math.min(...near.map(d => best[d] * Math.pow(t / d, 0.06)));
            // Under 2 minutes, as quick as the 2-minute best (30 s and less: 6% quicker)
            return seconds <= 30 ? pace * 0.94 : pace;
        };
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
        if (tune.mode === "further") return furtherResult(run);
        const RA = analysis();
        const series = RA.seriesForRun(run);
        const end = Math.min(tune.mainEndMs, run.time * 1000);
        const finished = run.time * 1000 >= tune.mainEndMs - 5000;
        if (!series || end - tune.mainStartMs < 60000) return { finished: false, pace: null, target: tune.targetPace, ratio: Infinity };
        const d = RA.distanceAtTime(series, end) - RA.distanceAtTime(series, tune.mainStartMs);
        const pace = d > 0 ? (end - tune.mainStartMs) / d : null;
        const hills = RA.hillFactor(run, tune.mainStartMs, end) / (tune.hillFactor || 1);
        const hr = RA.hrBetween(run, tune.mainStartMs, end);
        if (tune.reps) {
            // Intervals: your pace over the reps you ran, against the rep pace
            let ms = 0, m = 0, done = 0;
            for (const [a, b] of tune.reps.windows) {
                const e = Math.min(b, run.time * 1000);
                if (e - a < 60000) continue;
                ms += e - a;
                m += RA.distanceAtTime(series, e) - RA.distanceAtTime(series, a);
                if (e >= b - 5000) done++;
            }
            const repPace = m > 0 ? ms / m : null;
            return { finished, pace: repPace, target: tune.targetPace, ratio: repPace ? repPace / hills / tune.targetPace : Infinity,
                hills, hr, reps: { done, of: tune.reps.n } };
        }
        return { finished, pace, target: tune.targetPace, ratio: pace ? pace / hills / tune.targetPace : Infinity, hills, hr };
    }

    // Your max heart rate as your runs show it, or null before 3 runs with heart rate.
    // A wrist watch now and then reads one beat count far too high, so each run's
    // max needs 2 readings within 3 bpm of it (else its next-highest reading), and
    // the highest run max needs another run within 3% of it.
    function maxHeartRate(runs) {
        const runMax = (r) => {
            const bpm = (r.hr.samples || []).map(x => x[1]).sort((a, b) => b - a);
            if (bpm.length < 3) return r.hr.max;
            return bpm[1] >= bpm[0] - 3 ? bpm[0] : bpm[1];
        };
        const maxes = runs.filter(r => r.hr && r.hr.max).map(runMax).sort((a, b) => b - a);
        if (maxes.length < 3) return null;
        const i = maxes.findIndex((m, k) => k + 1 < maxes.length && maxes[k + 1] >= m * 0.97);
        return maxes[i < 0 ? 1 : i];
    }

    // The learned step: bigger after a Tune-In run you hit, smaller after one you missed
    function learnedStep(runs, now) {
        const last = runs.filter(r => r.endTime && r.startTime < now && modeOf(r) === "faster" && !r.guided.tuneIn.reps)
            .sort((a, b) => b.startTime - a.startTime)[0];
        if (!last) return { step: BASE_STEP, last: null };
        const prev = last.guided.tuneIn.baseStep;
        const res = result(last);
        // Heart rate says how hard it really was: near your max is too far outside comfort
        const maxHr = maxHeartRate(runs);
        res.hrShare = res.hr && maxHr ? res.hr.avg / maxHr : null;
        // Made longer by choice: not managing it says nothing about the step
        const t = last.guided.tuneIn;
        res.longer = !!(t.planned && t.mainEndMs - t.mainStartMs > t.planned.mainS * 1000 + 1000);
        let step = prev;
        if (!res.finished || res.ratio > 1.04 || res.hrShare > 0.92) step = res.longer ? prev : Math.max(MIN_STEP, prev - 0.015);
        else if (res.ratio <= 1.01) step = Math.min(MAX_STEP, prev + (res.hrShare != null && res.hrShare < 0.85 ? 0.01 : 0.005));
        return { step, last: res };
    }

    function mainSeconds(runs) {
        const times = runs.map(r => r.time).sort((a, b) => a - b);
        const median = times[Math.floor(times.length / 2)];
        return Math.max(12, Math.min(40, Math.round((median - WARMUP_S - COOLDOWN_S) / 60))) * 60;
    }

    // The main set as [role, seconds, factor] parts that fill `mainS`
    function layout(tpl, mainS, adjusted) {
        if (tpl.build) return tpl.build(mainS);
        if (tpl.intervals) {
            // As many reps as fit (one more allowed when you've made it longer),
            // whatever's left steady at the start
            const { repS, maxReps } = tpl.intervals;
            const n = clamp(Math.floor((mainS + tpl.intervals.jogS) / (repS + tpl.intervals.jogS)), [2, maxReps + (adjusted ? 1 : 0)]);
            // Two reps at least: in a short main set the jog shortens (not below 1.5 min)
            const jogS = n === 2 ? clamp(Math.floor((mainS - 2 * repS) / 30) * 30, [90, tpl.intervals.jogS]) : tpl.intervals.jogS;
            const parts = [];
            for (let k = 0; k < n; k++) parts.push(["push", repS, 1], ...(k < n - 1 ? [["recover", jogS]] : []));
            const used = n * repS + (n - 1) * jogS;
            if (mainS > used) parts.unshift(["settle", mainS - used, 1.0]);
            return parts;
        }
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

    // { ready: false, have, need } until there are enough runs, then
    // { ready: true, session, info }. `weather` is today's (enrich.js), if known.
    // `adjust`: today's choices, { warmupS, mainS, cooldownS }, any of them.
    function plan(runs, now = Date.now(), feel = "normal", weather = null, adjust = null) {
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
        const done = runs.filter(r => r.endTime && modeOf(r) === "faster").length;
        const tpl = TEMPLATES[done % TEMPLATES.length];
        const plannedMainS = mainSeconds(recent);
        const warmupS = chosen(adjust, "warmupS", WARMUP_S, 60);
        const mainS = chosen(adjust, "mainS", plannedMainS, 60);
        const cooldownS = chosen(adjust, "cooldownS", COOLDOWN_S, 60);
        const adjusted = warmupS !== WARMUP_S || mainS !== plannedMainS || cooldownS !== COOLDOWN_S;
        const ease = tpl.intervals ? 1 : longerEase(mainS, plannedMainS);
        const parts = layout(tpl, mainS, mainS > plannedMainS);
        const easyV = usual * 0.87;
        const p5 = analysis().fiveKPace(runs, now);
        // The cap on the same footing as `usual`: your 5K as if flat and cool, then
        // on your usual route in today's weather (a raw 5K from hot-weather runs
        // would sit below a heat-adjusted usual and flatten every target to it)
        const p5Today = fiveKToday(runs, now, hillFactor, heat) || p5;
        // The quickest a part this long may go (s/km, today): from your speed curve,
        // else from your predicted 5K (about 800 m race pace for 30 s, 3K up to 2 min)
        const curve = speedCurve(runs, now);
        const capPace = (seconds) => curve ? curve(seconds) * hillFactor * (1 + heat)
            : p5Today ? p5Today * (seconds <= 30 ? 0.9 : seconds <= 120 ? 0.96 : 1.0) : null;

        // The step you've earned, never past 5K pace nor below your usual; then how
        // you feel: tired eases off even when the cap is what's holding you back,
        // fresh adds a little but still never past 5K pace
        const capV = capPace(mainS) ? 1000 / (capPace(mainS) * AVG_CAP) : Infinity;
        const want = usual * (1 + learned.step + (FEEL_STEP[feel] || 0));
        const earned = Math.max(usual, Math.min(usual * (1 + learned.step), capV));
        const v = Math.min(earned * (1 + (FEEL_STEP[feel] || 0)), Math.max(capV, usual)) / ease;
        let paces, capped, repPace;
        if (tpl.intervals) {
            // Reps at the pace you could hold for all of them back to back (about your
            // 5K pace or a little quicker; tired: 3% easier), and at least 3% quicker
            // than your usual pace when the curve lags behind it
            const repsS = parts.filter(p => p[0] === "push").reduce((a, p) => a + p[1], 0);
            repPace = Math.min(capPace(repsS) || Infinity, 1000 / usual / 1.03) * (feel === "tired" ? 1.03 : 1);
            paces = parts.map(p => p[0] === "push" ? repPace : p[0] === "recover" ? 1000 / easyV : 1000 / usual);
            capped = false;
        } else {
            const solved = solve(parts, v, easyV, (seconds) => capPace(seconds) ? 1000 / capPace(seconds) : Infinity);
            paces = solved.speeds.map(x => 1000 / x);
            capped = solved.capped || v < want - 1e-9;
        }

        const round5 = (x) => Math.round(x / 5) * 5;
        const reps = parts.filter(p => p[0] === "push").length;
        let k = 0;
        const main = parts.map((p, i) => {
            if (!tpl.intervals || p[0] === "settle") return segment(p[0], p[1], round5(paces[i]));
            if (p[0] === "recover") return segment("recover", p[1], round5(paces[i]), { say: `Easy jog. Rep ${k + 1} in ${p[1] / 60} minutes.` });
            k++;
            const pace = round5(paces[i]);
            return segment("push", p[1], pace, {
                label: `Rep ${k}/${reps}`,
                say: `Rep ${k} of ${reps}. ${spokenPace(pace)} for ${p[1] / 60} minutes.${k === reps ? " Last one!" : " Go!"}`,
            });
        });
        const segments = [segment("warmup", warmupS, round5(1000 / easyV)), ...main];
        if (cooldownS > 0) segments.push(segment("cooldown", cooldownS, null));

        // The average the rounded paces actually add up to
        const metres = main.reduce((a, s) => a + s.duration * 60 / s.pace * 1000, 0);
        // Intervals are judged on the reps alone
        const targetPace = tpl.intervals ? round5(repPace) : mainS / (metres / 1000);
        let at = 5000 + warmupS * 1000;
        const windows = [];
        main.forEach(sg => { const ms = sg.duration * 60000; if (tpl.intervals && sg.role === "push") windows.push([at, at + ms]); at += ms; });
        const tuneIn = {
            mode: "faster", template: tpl.name, usualPace: 1000 / usual, targetPace, step, baseStep: learned.step, feel,
            capped: !!capped, runsUsed: recent.length, hillFactor, heat,
            weather: weather ? { tempC: weather.tempC, feelsC: weather.feelsC } : undefined,
            mainStartMs: 5000 + warmupS * 1000, mainEndMs: 5000 + (warmupS + mainS) * 1000,
            // What the app planned, when you changed it for today
            planned: adjusted ? { warmupS: WARMUP_S, mainS: plannedMainS, cooldownS: COOLDOWN_S } : undefined,
            eased: ease > 1 ? ease : undefined,
            reps: tpl.intervals ? { n: reps, repS: tpl.intervals.repS, windows } : undefined,
        };
        const total = Math.round((warmupS + mainS + cooldownS) / 60);
        // About how far it all is, against your longest run of the last 30 days
        const estM = warmupS * easyV + metres + cooldownS * easyV * 0.8;
        const longest = longest30(runs, now);
        return {
            ready: true,
            info: Object.assign({
                about: tpl.about, mainMin: mainS / 60, totalMin: total, last: learned.last, p5: p5Today,
                capPace: capPace(mainS), fromCurve: !!curve,
                warmupS, mainS, cooldownS, plannedMainS, adjusted, estKm: estM / 1000, longestKm: longest / 1000,
                spike: longest >= 1000 && estM > longest * SPIKE,
            }, tuneIn),
            session: {
                title: `Tune-In: ${tpl.name}`, type: "tune",
                description: tpl.intervals ? `${total} min · ${reps} × ${tpl.intervals.repS / 60} min at ${coachPace(targetPace)} /km`
                    : `${total} min · ${mainS / 60} min main set averaging ${coachPace(targetPace)} /km`,
                segments, tuneIn,
            },
        };
    }

    // ─── Further: your pace, a little more distance each time ────────────────

    // How a Further run went: the main stretch's distance and pace against the
    // plan, whether you faded (last third against the first), and, with heart
    // rate, how much it drifted for the same pace (aerobic decoupling)
    function furtherResult(run) {
        const t = run.guided.tuneIn;
        const RA = analysis();
        const series = RA.seriesForRun(run);
        const end = Math.min(t.mainEndMs, run.time * 1000);
        const finished = run.time * 1000 >= t.mainEndMs - 5000;
        const base = { mode: "further", finished, pace: null, target: t.anchorPace, ratio: Infinity, metres: 0, targetM: t.targetM, held: false };
        if (!series || end - t.mainStartMs < 60000) return Object.assign(base, { finished: false });
        const at = (ms) => RA.distanceAtTime(series, ms);
        const paceOf = (a, b) => { const d = at(b) - at(a); return d > 0 ? (b - a) / d : null; };
        const metres = at(end) - at(t.mainStartMs);
        const pace = paceOf(t.mainStartMs, end);
        const hills = RA.hillFactor(run, t.mainStartMs, end) / (t.hillFactor || 1);
        const ratio = pace ? pace / hills / t.anchorPace : Infinity;
        const third = (end - t.mainStartMs) / 3;
        const p1 = paceOf(t.mainStartMs, t.mainStartMs + third), p3 = paceOf(end - third, end);
        const fade = p1 && p3 ? p3 / p1 : null;
        const half = t.mainStartMs + (end - t.mainStartMs) / 2;
        const h1 = RA.hrBetween(run, t.mainStartMs, half), h2 = RA.hrBetween(run, half, end);
        const q1 = paceOf(t.mainStartMs, half), q2 = paceOf(half, end);
        // Speed per heartbeat, second half against the first: > 0 means it cost more
        const drift = h1 && h2 && q1 && q2 ? 1 - (q1 * h1.avg) / (q2 * h2.avg) : null;
        const held = finished && ratio <= 1.03 && (fade == null || fade <= 1.03) && (drift == null || drift < 0.05);
        return Object.assign(base, { pace, ratio, metres, fade, drift, held, hills, hr: RA.hrBetween(run, t.mainStartMs, end) });
    }

    // Today's main stretch from your last Further runs (null for the first),
    // with why: "held", "repeat", "shrink", "longer", "shorter", "tired"
    function furtherNext(runs, now, feel) {
        const past = runs.filter(r => r.endTime && r.startTime < now && modeOf(r) === "further")
            .sort((a, b) => b.startTime - a.startTime);
        if (!past.length) return { metres: null, why: "first", last: null };
        // A run made longer by choice isn't held against you; one made shorter doesn't move you on
        const longer = (r) => r.guided.tuneIn.targetM > (r.guided.tuneIn.plannedM || r.guided.tuneIn.targetM) + 50;
        const shorter = (r) => r.guided.tuneIn.targetM < (r.guided.tuneIn.plannedM || r.guided.tuneIn.targetM) - 50;
        const t = past[0].guided.tuneIn;
        const res = furtherResult(past[0]);
        const planned = t.plannedM || t.targetM;
        let metres, why;
        if (res.held && shorter(past[0])) { metres = planned; why = "shorter"; }
        else if (res.held) { metres = Math.max(planned, t.targetM) * GROW; why = "held"; }
        else if (longer(past[0])) { metres = planned; why = "longer"; }
        else if (past[1] && !furtherResult(past[1]).held && !longer(past[1])) { metres = planned * SHRINK; why = "shrink"; }
        else { metres = planned; why = "repeat"; }
        if (feel === "tired" && metres > planned) { metres = planned; why = "tired"; }
        return { metres, why, last: res };
    }

    // A run at your usual pace (moved by `nudge` s/km, + is easier), a little
    // further than last time. Same `adjust` as plan(), with mainM for the distance.
    function further(runs, now = Date.now(), { feel = "normal", weather = null, nudge = 0, adjust = null } = {}) {
        const recent = pool(runs, now);
        if (recent.length < NEED_RUNS) return { ready: false, have: recent.length, need: NEED_RUNS };
        const RA = analysis();
        const hillFactor = median(recent.map(r => RA.hillFactor(r)));
        const heat = RA.heatSlowdown(weather);
        const usual = usualSpeed(recent) / hillFactor / (1 + heat);
        const usualPace = 1000 / usual;
        nudge = clamp(Math.round(nudge || 0), [-60, 60]);
        const anchorPace = Math.round(usualPace + nudge);
        const easyV = usual * 0.87;
        const warmupS = chosen(adjust, "warmupS", WARMUP_S, 60);
        const cooldownS = chosen(adjust, "cooldownS", COOLDOWN_S, 60);
        // Warm-up and cool-down distance, so the whole run is what's checked
        const aroundM = warmupS * easyV + cooldownS * easyV * 0.8;

        const next = furtherNext(runs, now, feel);
        let plannedM = next.metres != null ? next.metres : Math.max(1500, median(recent.map(r => r.distance)) - aroundM);
        const longest = longest30(runs, now);
        const ceiling = longest >= 1000 ? longest * SPIKE - aroundM : Infinity;
        const capped = plannedM > ceiling;
        if (capped) plannedM = Math.max(1000, ceiling);
        plannedM = Math.round(plannedM / 100) * 100;
        const targetM = chosen(adjust, "mainM", plannedM, 100);
        const spike = longest >= 1000 && targetM + aroundM > longest * SPIKE + 1;

        // The main stretch in pieces of about 5 minutes, each with where you are
        const mainS = Math.round(targetM / 1000 * anchorPace);
        const n = Math.max(1, Math.round(mainS / PIECE_S));
        const pieceS = Math.floor(mainS / n);
        const pieces = [];
        for (let i = 0; i < n; i++) {
            const seconds = i < n - 1 ? pieceS : mainS - pieceS * (n - 1);
            const doneM = i * pieceS / anchorPace * 1000, leftM = targetM - doneM;
            const say = i === 0 ? `Further: ${spokenKm(targetM)} at ${spokenPace(anchorPace)}. Settle in and hold it.`
                : i === n - 1 ? `${spokenKm(doneM)} done. Last stretch: ${spokenKm(leftM)} to go.`
                : `${spokenKm(doneM)} done, ${spokenKm(leftM)} to go. Hold ${spokenPace(anchorPace)}.`;
            pieces.push(segment("cruise", seconds, anchorPace, { label: "Further", say, intensity: `Hold ${coachPace(anchorPace)} /km` }));
        }
        const segments = [segment("warmup", warmupS, Math.round(1000 / easyV / 5) * 5), ...pieces];
        if (cooldownS > 0) segments.push(segment("cooldown", cooldownS, null));

        const p5 = fiveKToday(runs, now, hillFactor, heat);
        const tuneIn = {
            mode: "further", usualPace, anchorPace, nudge, targetM, plannedM, capped, feel,
            runsUsed: recent.length, hillFactor, heat,
            weather: weather ? { tempC: weather.tempC, feelsC: weather.feelsC } : undefined,
            mainStartMs: 5000 + warmupS * 1000, mainEndMs: 5000 + (warmupS + mainS) * 1000,
            adjusted: warmupS !== WARMUP_S || cooldownS !== COOLDOWN_S || targetM !== plannedM || undefined,
        };
        const total = Math.round((warmupS + mainS + cooldownS) / 60);
        const km = Math.round(targetM / 100) / 10;
        return {
            ready: true,
            info: Object.assign({
                why: next.why, last: next.last, totalMin: total, warmupS, cooldownS, mainS,
                estKm: (targetM + aroundM) / 1000, longestKm: longest / 1000, spike,
                // Easy running starts about 28% slower than 5K pace (training-plan.js)
                easyFrom: p5 ? p5 * 1.28 : null,
            }, tuneIn),
            session: {
                title: "Tune-In: Further", type: "tune",
                description: `${total} min · ${km} km at ${coachPace(anchorPace)} /km`,
                segments, tuneIn,
            },
        };
    }

    return { plan, further, result, usualSpeed, maxHeartRate, NEED_RUNS, TEMPLATES, LIMITS };
})();

if (typeof module !== "undefined") module.exports = { TuneInPlanner, EFFORT_LABELS, coachPace, spokenPace, isFunRun };
