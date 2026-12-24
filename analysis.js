// analysis.js — Pure run analysis shared by the ghost race, run detail page and
// guided-run report. No DOM or IndexedDB, so the tests load it in Node.
//
// A "series" is a list of { time, distance, lat?, lng? } sorted by time, where
// time is moving time in ms since the start. Runs recorded since the per-fix
// track was added give a dense series (one point per GPS fix); older runs only
// have the 100 m `timeSeries`.

const RunAnalysis = (() => {
    const DEG = Math.PI / 180;
    const EARTH_R = 6371000;
    // Seconds per km: about the world record for 5K
    const MIN_PACE = 150;

    // ─── Series ──────────────────────────────────────────────────────────────

    // Fixes are only recorded once you've moved ~3 m, so a stop is a long wait
    // between two fixes. Without help, interpolation would have the ghost creep
    // through it; instead it stands at the stop and moves on in the last second.
    function seriesFromTrack(track) {
        if (!track || track.length < 2) return null;
        const out = [];
        for (let i = 0; i < track.length; i++) {
            const p = track[i];
            if (i > 0) {
                const q = track[i - 1];
                if (p[0] - q[0] > 3000 && p[1] - q[1] < 20) {
                    out.push({ time: p[0] - 1000, distance: q[1], lat: q[2], lng: q[3] });
                }
            }
            out.push({ time: p[0], distance: p[1], lat: p[2], lng: p[3] });
        }
        return out;
    }

    // The best series a run has, or null if it has no timing data at all.
    function seriesForRun(run) {
        if (!run) return null;
        const dense = seriesFromTrack(run.track);
        if (dense) return dense;
        return run.timeSeries && run.timeSeries.length ? run.timeSeries : null;
    }

    // A ghost that runs `targetM` metres in `timeMs` at a perfectly even pace.
    function evenPaceSeries(targetM, timeMs) {
        const out = [];
        for (let d = 0; d < targetM; d += 100) out.push({ distance: d, time: timeMs * d / targetM });
        out.push({ distance: targetM, time: timeMs });
        return out;
    }

    // First index whose `key` is >= value (binary search), or ts.length.
    function lowerBound(ts, key, value) {
        let lo = 0, hi = ts.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (ts[mid][key] < value) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    // Same semantics as getGhostDistanceAtTime in performance.js.
    function distanceAtTime(ts, t) {
        if (!ts || ts.length === 0) return 0;
        const i = lowerBound(ts, "time", t);
        if (i >= ts.length) return ts[ts.length - 1].distance;
        if (i === 0) return ts[0].distance > 0 && ts[0].time > 0 ? Math.max(0, t / ts[0].time) * ts[0].distance : 0;
        const a = ts[i - 1], b = ts[i];
        return a.distance + (t - a.time) / (b.time - a.time) * (b.distance - a.distance);
    }

    // Same semantics as getGhostTimeAtDistance in performance.js.
    function timeAtDistance(ts, d) {
        if (!ts || ts.length === 0) return null;
        const i = lowerBound(ts, "distance", d);
        if (i >= ts.length) return null;
        if (i === 0) return ts[0].distance > 0 ? d / ts[0].distance * ts[0].time : ts[0].time;
        const a = ts[i - 1], b = ts[i];
        return a.time + (d - a.distance) / (b.distance - a.distance) * (b.time - a.time);
    }

    // Position at a distance along a series that has coordinates.
    function pointAtDistance(ts, d) {
        if (!ts || ts.length === 0) return null;
        let i = lowerBound(ts, "distance", d);
        if (i >= ts.length) i = ts.length - 1;
        let j = ts[i].distance > d ? i - 1 : i;
        while (j >= 0 && ts[j].lat == null) j--;
        let k = i;
        while (k < ts.length && ts[k].lat == null) k++;
        if (j < 0 && k >= ts.length) return null;
        if (j < 0) return [ts[k].lat, ts[k].lng];
        if (k >= ts.length || ts[k].distance === ts[j].distance) return [ts[j].lat, ts[j].lng];
        const f = Math.min(Math.max((d - ts[j].distance) / (ts[k].distance - ts[j].distance), 0), 1);
        return [ts[j].lat + (ts[k].lat - ts[j].lat) * f, ts[j].lng + (ts[k].lng - ts[j].lng) * f];
    }

    // Light copy of a dense series: a point every `step` metres, with coordinates.
    function sparseSeries(ts, step = 100) {
        if (!ts || ts.length === 0) return [];
        const end = ts[ts.length - 1].distance;
        const out = [];
        for (let d = step; d < end; d += step) {
            const p = pointAtDistance(ts, d);
            const pt = { distance: d, time: Math.round(timeAtDistance(ts, d)) };
            if (p) { pt.lat = p[0]; pt.lng = p[1]; }
            out.push(pt);
        }
        const last = ts[ts.length - 1];
        out.push({ distance: last.distance, time: last.time, lat: last.lat, lng: last.lng });
        return out;
    }

    // A run's series from the start line to the finish: older runs' splits
    // begin at 100 m and stop at the last 100 m, so add both ends.
    function completeSeries(run) {
        let ts = seriesForRun(run);
        if (!ts) return null;
        if (ts[0].distance > 0) ts = [{ distance: 0, time: 0 }].concat(ts);
        const last = ts[ts.length - 1];
        if (run.time > 0 && last.distance < run.distance - 1 && run.time * 1000 > last.time) {
            ts = ts.concat([{ distance: run.distance, time: run.time * 1000 }]);
        }
        return ts;
    }

    // [[start, end], ...] with the overlaps joined: two apps can each write the same night's sleep
    function mergeSpans(spans) {
        const out = [];
        [...spans].sort((a, b) => a[0] - b[0]).forEach(([a, b]) => {
            const last = out[out.length - 1];
            if (last && a < last[1]) last[1] = Math.max(last[1], b);
            else out.push([a, b]);
        });
        return out;
    }

    // The fastest stretch of `targetM` metres anywhere in a series, as
    // { startM, timeMs }, or null if the series is shorter than that.
    function bestEffort(ts, targetM) {
        if (!ts || ts.length < 2 || ts[ts.length - 1].distance < targetM) return null;
        let best = null;
        for (const p of ts) {
            const end = timeAtDistance(ts, p.distance + targetM);
            if (end == null) break;
            if (!best || end - p.time < best.timeMs) best = { startM: p.distance, timeMs: end - p.time };
        }
        return best;
    }

    // A run's best effort over `targetM`. Runs without timing data are assumed
    // to have been run at an even pace (`even: true`).
    function runBestEffort(run, targetM) {
        if (!run || !(run.distance >= targetM) || !(run.time > 0)) return null;
        // Worked out from the full track when the run was saved (run-store.js)
        const known = run.derived && run.derived.efforts && run.derived.efforts[targetM];
        if (known) return known;
        const best = bestEffort(completeSeries(run), targetM);
        return best || { startM: 0, timeMs: run.time * 1000 * targetM / run.distance, even: true };
    }

    // The part of a series from `startM` on, re-zeroed so it starts at 0 m, 0 ms.
    function sliceSeries(ts, startM) {
        let t0 = timeAtDistance(ts, startM);
        if (t0 == null) return null;
        // Stood still there (a pause): start as you moved off, as bestEffort does
        for (const p of ts) if (p.distance === startM) t0 = p.time;
        const first = { distance: 0, time: 0 };
        const p0 = pointAtDistance(ts, startM);
        if (p0) { first.lat = p0[0]; first.lng = p0[1]; }
        const out = [first];
        for (const p of ts) {
            if (p.distance <= startM) continue;
            out.push(Object.assign({}, p, { distance: p.distance - startM, time: p.time - t0 }));
        }
        return out;
    }

    // ─── Splits, stops and pace colouring ────────────────────────────────────

    // Time for each full kilometre, plus the final partial one.
    function kmSplits(ts, totalDistance, totalTimeMs) {
        if (!ts || totalDistance < 100) return [];
        const out = [];
        let prevT = 0;
        const fullKm = Math.floor(totalDistance / 1000);
        for (let k = 1; k <= fullKm; k++) {
            const t = timeAtDistance(ts, k * 1000);
            if (t == null) break;
            out.push({ km: k, distance: 1000, timeMs: t - prevT, paceSec: (t - prevT) / 1000 });
            prevT = t;
        }
        const rest = totalDistance - out.length * 1000;
        if (rest >= 50 && totalTimeMs > prevT) {
            out.push({ km: out.length + rest / 1000, distance: rest, timeMs: totalTimeMs - prevT,
                paceSec: (totalTimeMs - prevT) / 1000 / (rest / 1000), partial: true });
        }
        return out;
    }

    // Times you stood still. The trackers only record a fix once you've moved
    // ~3 m, so a stop shows up as a long wait between fixes with little distance.
    // A long wait with a lot of distance is a GPS gap (screen off) instead.
    function findStops(track, minMs = 10000, maxMoveM = 20) {
        const stops = [];
        if (!track) return stops;
        for (let i = 1; i < track.length; i++) {
            const dt = track[i][0] - track[i - 1][0];
            const dd = track[i][1] - track[i - 1][1];
            if (dt >= minMs && dd < maxMoveM) {
                stops.push({ timeMs: track[i - 1][0], distance: track[i - 1][1], durationMs: dt,
                    lat: track[i - 1][2], lng: track[i - 1][3] });
            }
        }
        return stops;
    }

    // The track as short pieces with a pace each, smoothed over a few fixes.
    // Pieces across a stop or GPS gap get pace null and a `kind`.
    function paceSegments(track, half = 3) {
        const out = [];
        if (!track || track.length < 2) return out;
        for (let i = 1; i < track.length; i++) {
            const a = track[i - 1], b = track[i];
            const from = [a[2], a[3]], to = [b[2], b[3]];
            const dt = b[0] - a[0], dd = b[1] - a[1];
            if (dt > 10000) { out.push({ from, to, paceSec: null, kind: dd < 20 ? "stop" : "gap" }); continue; }
            // Smooth over neighbouring fixes, but not across a stop or gap
            let lo = i - 1, hi = i;
            while (lo > 0 && i - 1 - lo < half && track[lo][0] - track[lo - 1][0] <= 10000) lo--;
            while (hi < track.length - 1 && hi - i < half && track[hi + 1][0] - track[hi][0] <= 10000) hi++;
            const sdt = (track[hi][0] - track[lo][0]) / 1000, sdd = track[hi][1] - track[lo][1];
            out.push({ from, to, paceSec: sdd > 1 ? sdt / (sdd / 1000) : null, kind: "run" });
        }
        return out;
    }

    function quantile(sorted, q) {
        if (!sorted.length) return null;
        const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }

    // ─── Routes ──────────────────────────────────────────────────────────────

    function enu(a, b) {
        return [(b[1] - a[1]) * DEG * EARTH_R * Math.cos(a[0] * DEG), (b[0] - a[0]) * DEG * EARTH_R];
    }

    function metres(a, b) {
        const v = enu(a, b);
        return Math.hypot(v[0], v[1]);
    }

    // Distance from p to segment a-b, in metres.
    function toSegment(p, a, b) {
        const ab = enu(a, b), ap = enu(a, p);
        const len2 = ab[0] * ab[0] + ab[1] * ab[1];
        const t = len2 > 0 ? Math.min(Math.max((ap[0] * ab[0] + ap[1] * ab[1]) / len2, 0), 1) : 0;
        return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t);
    }

    function geometryOf(run) {
        if (run.track && run.track.length > 1) return run.track.map(p => [p[2], p[3]]);
        if (run.pathSegments && run.pathSegments.length) {
            const pts = [].concat(...run.pathSegments).filter(p => p && p.length === 2);
            if (pts.length > 1) return pts;
        }
        const ts = (run.timeSeries || []).filter(p => p.lat != null);
        return ts.length > 1 ? ts.map(p => [p.lat, p.lng]) : null;
    }

    const SIG_STEP_M = 50;

    // The route resampled every 50 m, for comparing runs.
    function routeSignature(run) {
        const g = geometryOf(run);
        if (!g) return null;
        const pts = [g[0]];
        let carried = 0;
        for (let i = 1; i < g.length; i++) {
            const seg = metres(g[i - 1], g[i]);
            let along = SIG_STEP_M - carried;
            while (along <= seg) {
                const f = along / seg;
                pts.push([g[i - 1][0] + (g[i][0] - g[i - 1][0]) * f, g[i - 1][1] + (g[i][1] - g[i - 1][1]) * f]);
                along += SIG_STEP_M;
            }
            carried = seg - (along - SIG_STEP_M);
        }
        const last = g[g.length - 1];
        if (metres(pts[pts.length - 1], last) > 5) pts.push(last);
        const length = (pts.length - 1) * SIG_STEP_M;
        if (length < 400) return null;
        return { pts, length, start: g[0], end: last, loop: metres(g[0], last) < 150 };
    }

    // Share of a's samples lying within `tol` m of b's route, near the same
    // fraction of the way along (so direction and order matter).
    function coverage(a, b, tol = 40) {
        const na = a.pts.length, nb = b.pts.length;
        const w = Math.max(10, Math.round(nb * 0.2));
        let hits = 0;
        for (let i = 0; i < na; i++) {
            const je = Math.round(i * (nb - 1) / Math.max(1, na - 1));
            let best = Infinity;
            for (let j = Math.max(0, je - w); j < Math.min(nb - 1, je + w); j++) {
                best = Math.min(best, toSegment(a.pts[i], b.pts[j], b.pts[j + 1]));
                if (best <= tol) break;
            }
            if (best <= tol) hits++;
        }
        return hits / na;
    }

    function sameRoute(a, b) {
        if (!a || !b) return false;
        if (Math.abs(a.length - b.length) / Math.max(a.length, b.length) > 0.12) return false;
        if (metres(a.start, b.start) > 150 || metres(a.end, b.end) > 150) return false;
        return coverage(a, b) >= 0.85 && coverage(b, a) >= 0.85;
    }

    // Groups finished runs by route (oldest run first in each group). Pass a Map
    // to reuse signatures between calls.
    function groupRoutes(runs, cache) {
        const groups = [];
        const sorted = runs.filter(r => r.endTime && r.distance >= 500 && !r.activity).sort((a, b) => a.startTime - b.startTime);
        for (const run of sorted) {
            let sig = cache && cache.get(run.runId);
            if (sig === undefined) {
                sig = run.derived && run.derived.routeSig !== undefined ? run.derived.routeSig : routeSignature(run);
                if (cache) cache.set(run.runId, sig);
            }
            if (!sig) continue;
            const g = groups.find(gr => sameRoute(gr.sig, sig));
            if (g) g.runs.push(run); else groups.push({ id: run.runId, sig, runs: [run] });
        }
        return groups;
    }

    // Ranks a route's runs by time over the shortest of them, so GPS
    // differences in total distance don't decide it.
    function rankRoute(group) {
        const distance = Math.floor(Math.min(...group.runs.map(r => r.distance)) / 10) * 10;
        const entries = group.runs.map(run => {
            const t = timeAtDistance(seriesForRun(run), distance);
            return { run, timeMs: t != null ? t : run.time * 1000 * distance / run.distance };
        }).sort((a, b) => a.timeMs - b.timeMs);
        return { distance, entries };
    }

    // ─── Fitness and the guided-run report ───────────────────────────────────

    // Predicted 5K pace (s/km) from your recent runs, via Riegel's formula.
    // A run's speed (m/s) as if it were flat and cool
    function normalSpeed(r) {
        return r.distance * hillFactor(r) / r.time * (1 + heatSlowdown(r.weather));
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
        if (!(r.distance > 0) || !(r.time > 0)) return {};
        // Hills and weather arrive a while after the run (enrich.js), so what they
        // make of it is part of the key
        const flat = normalSpeed(r) / (r.distance / r.time);
        const key = `${r.runId}:${r.time}:${r.distance}:${flat}`;
        if (effortCache.has(key)) return effortCache.get(key);
        const series = seriesForRun(r);
        const out = {};
        if (series && series.length > 10) {
            const T = series[series.length - 1].time;
            for (const d of CURVE_S) {
                if (T < d * 1000) break;
                let best = Infinity;
                for (let t = 0; t + d * 1000 <= T; t += 2000) {
                    const m = distanceAtTime(series, t + d * 1000) - distanceAtTime(series, t);
                    const pace = m > 0 ? d / (m / 1000) : Infinity;
                    if (pace >= MIN_PACE && pace < best) best = pace;
                }
                if (best < Infinity) out[d] = best / flat;
            }
        }
        effortCache.set(key, out);
        return out;
    }

    // pace(seconds): the quickest pace (s/km, flat and cool) your recent runs say you
    // can hold that long, or null with fewer than 3 runs that have a GPS track
    function speedCurve(runs, now = Date.now(), windowDays = 120) {
        const recent = runs.filter(r => r.endTime && r.startTime < now && r.startTime > now - windowDays * 86400000 &&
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

    // Predicted 5K pace (s/km) from your best whole run counted as if flat and cool
    // (Riegel's 1.06; same runs as fiveKPace), or null
    function fiveKFromRuns(runs, now = Date.now(), windowDays = 120) {
        const ok = runs.filter(r => r.endTime && r.startTime < now && r.distance >= 1500 && r.time > 0 && !r.activity &&
            r.time / (r.distance / 1000) >= MIN_PACE);
        const recent = ok.filter(r => r.startTime > now - windowDays * 86400000);
        const use = recent.length ? recent : ok;
        if (!use.length) return null;
        return Math.min(...use.map(r => r.distance / normalSpeed(r) * Math.pow(5000 / r.distance, 1.06))) / 5;
    }

    // Your 5K pace (s/km) on a flat route on a cool day: from your speed curve (the
    // pace it gives for a run as long as that 5K would take), else from your best
    // whole run. fiveKPace is the same as you ran it, in that day's heat and hills.
    function fiveKFlat(runs, now = Date.now()) {
        return racePace(runs, 5000, now);
    }

    // The same for a race of any distance: { 5000, 10000, 21097.5 } metres
    function racePace(runs, metres, now = Date.now()) {
        const curve = speedCurve(runs, now);
        if (!curve) {
            const p5 = fiveKFromRuns(runs, now);
            return p5 && p5 * Math.pow(metres / 5000, 0.06);
        }
        let pace = 420;
        for (let i = 0; i < 6; i++) pace = curve(pace * metres / 1000);
        return pace;
    }

    function fiveKPace(runs, beforeTime, windowDays = 120) {
        // Quicker than 2:30 /km is a car you forgot to stop for, not a run
        const done = runs.filter(r => r.endTime && r.startTime < beforeTime && r.distance >= 1500 && r.time > 0 && !r.activity &&
            r.time / (r.distance / 1000) >= MIN_PACE);
        const recent = done.filter(r => r.startTime > beforeTime - windowDays * 86400000);
        const pool = recent.length ? recent : done;
        if (!pool.length) return null;
        const best = Math.min(...pool.map(r => r.time * Math.pow(5000 / r.distance, 1.06)));
        return best / 5;
    }

    // Your 5K pace (s/km) for judging a run: flat and cool from the runs before it,
    // slowed by that run's heat once. Null without runs to go on.
    function fiveKOnDay(runs, run) {
        const p = fiveKFlat(runs, run.startTime);
        return p ? p * (1 + heatSlowdown(run.weather)) : null;
    }

    // VO2max from your predicted 5K on a flat route on a cool day (fiveKFlat), by
    // Daniels and Gilbert's formula: the oxygen cost of that speed over the share
    // of VO2max a runner can hold for that long. Heat and hills slow you without
    // making you less fit, so they're taken out. Walks don't count; null without
    // a run to go on.
    function vo2max(runs, now = Date.now()) {
        const p5 = fiveKFlat(runs.filter(r => r.pace > 0 && r.pace <= 540), now);
        if (!p5) return null;
        const minutes = p5 * 5 / 60;
        const speed = 5000 / minutes;
        const cost = -4.6 + 0.182258 * speed + 0.000104 * speed * speed;
        const share = 0.8 + 0.1894393 * Math.exp(-0.012778 * minutes) + 0.2989558 * Math.exp(-0.1932605 * minutes);
        return Math.round(cost / share * 10) / 10;
    }

    // Fitness age: the age at which your VO2max would be the median for your sex in
    // the FRIEND registry's 2022 treadmill standards (Kaminsky et al., Mayo Clin Proc
    // 2022; 22,379 lab tests, US adults 20-89), by decade, read off between the
    // middles of each decade. { age, norm, vo2 }, or null. Rough: VO2max from your
    // running isn't a lab test, and if you rarely run hard it reads low.
    const FITNESS_NORM = {
        male: [45.4, 38.6, 34.8, 29.4, 24.4, 20.6, 17.7],
        female: [35.6, 28.3, 25.9, 23.1, 19.4, 17.1, 15.1],
    };
    const NORM_AGES = [25, 35, 45, 55, 65, 75, 85];
    function fitnessAge(vo2, age, sex) {
        const n = FITNESS_NORM[sex];
        if (!n || !(vo2 > 0) || !(age > 0)) return null;
        // The median at an age, and the age with a given median (both straight between decades)
        const lerp = (xs, ys, x) => {
            let i = 1;
            while (i < xs.length - 1 && x > xs[i]) i++;
            return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
        };
        const norm = lerp(NORM_AGES, n, Math.min(89, Math.max(20, age)));
        const at = lerp([...n].reverse(), [...NORM_AGES].reverse(), vo2);
        return { age: Math.round(Math.max(20, Math.min(89, at))), below20: at < 20, above90: at > 89, norm: Math.round(norm * 10) / 10, vo2 };
    }

    // What a segment asks for, as a pace range in multiples of 5K pace.
    function segmentTarget(seg) {
        // Tune-In segments carry their own pace; easy parts aren't judged
        if (seg.role) {
            if (seg.pace == null || ["warmup", "recover", "cooldown"].includes(seg.role)) return { kind: "feel", label: seg.label || "Easy" };
            return { kind: "pace", label: seg.label, absolute: [seg.pace * 0.96, seg.pace * 1.04] };
        }
        // Old Tune-In runs were coached by feel; Fun Run games and strides are never judged
        if (seg.target != null) return { kind: "feel", label: `Effort ${seg.target} of 5, by feel` };
        if (seg.type === "play" || seg.type === "stride") return { kind: "feel", label: seg.label || "Play" };
        const t = (seg.intensity || "").toLowerCase();
        if (seg.type === "rest") return { kind: "rest", label: "Rest" };
        if (seg.type === "walk") return { kind: "walk", label: "Brisk walk", absolute: [450, 780], open: true };
        if (seg.type === "sprint" || t.includes("all-out")) return { kind: "sprint", label: "Faster than 5K pace", range: [0, 0.97] };
        if (t.includes("fartlek") || t.includes("by feel")) return { kind: "feel", label: "By feel" };
        if (t.includes("marathon")) return { kind: "marathon", label: "Marathon pace", range: [1.1, 1.24] };
        if (t.includes("5k") || t.includes("vo2max")) return { kind: "5k", label: "5K pace", range: [0.96, 1.05] };
        if (/9\d%|85|\bhard\b|max effort/.test(t) && !t.includes("comfortably")) {
            // Short reps at 90% effort are run around 1500 m-3K pace; longer ones near 5K-10K pace
            return seg.duration <= 2
                ? { kind: "hard", label: "Hard", range: [0.85, 1.0] }
                : { kind: "hard", label: "Hard", range: [0.95, 1.08] };
        }
        if (t.includes("comfortably hard") || t.includes("tempo")) return { kind: "tempo", label: "Tempo", range: [1.03, 1.16] };
        // Warm-ups, cool-downs and recoveries may be walked, so they're never too slow (`open`)
        if (seg.type === "jog" || seg.type === "warmup" || seg.type === "cooldown") return { kind: "easy", label: "Easy jog", range: [1.2, 1.7], open: true };
        if (t.includes("zone 2") || t.includes("conversational") || t.includes("easy")) return { kind: "easy", label: "Easy", range: [1.18, 1.5] };
        return { kind: "unknown", label: seg.intensity || "" };
    }

    // "400 m" or "1 km" for a segment that goes by distance, else null
    function segmentMetres(seg) {
        if (!seg.distanceM) return null;
        const m = Math.round(seg.distanceM);
        return m < 1000 ? `${m} m` : `${Math.round(m / 100) / 10} km`;
    }

    // When each segment of a guided run began and ended, [start, end] in moving ms.
    // Ones by distance end when you've covered it, so those sessions keep the times
    // (`guidedMarks`); a segment you didn't finish ends when it should have.
    function segmentTimes(run, guided) {
        const marks = run.guidedMarks;
        let t = 5000;
        return guided.segments.map((seg, i) => {
            const start = marks ? (marks[i] != null ? marks[i] : Infinity) : t;
            const end = marks && marks[i + 1] != null ? marks[i + 1] : start + seg.duration * 60000;
            t = end;
            return [start, end];
        });
    }

    // The reps of a session by distance: { metres, of, secs: [s, ...], avg }, or null.
    // Only full ones: not cut short, nor ended by the clock because GPS was gone.
    function repTimes(run) {
        const g = run.guided, marks = run.guidedMarks;
        if (!g || !g.segments || !marks) return null;
        const reps = g.segments.map((seg, i) => ({ seg, i })).filter(({ seg }) => seg.distanceM && seg.role !== "race" && ["run", "sprint"].includes(seg.type));
        if (!reps.length) return null;
        const metres = reps[0].seg.distanceM, series = seriesForRun(run);
        const secs = reps.filter(({ i }) => marks[i + 1] != null &&
            (!series || distanceAtTime(series, marks[i + 1]) - distanceAtTime(series, marks[i]) > metres * 0.8))
            .map(({ i }) => (marks[i + 1] - marks[i]) / 1000);
        if (!secs.length) return null;
        return { metres, of: reps.length, secs, avg: secs.reduce((a, b) => a + b, 0) / secs.length };
    }

    // Your last session before this one with reps of the same distance: { run, reps } or null
    function lastSameReps(runs, run) {
        const now = repTimes(run);
        if (!now) return null;
        for (const r of runs.filter(r => r.endTime && r.startTime < run.startTime).sort((a, b) => b.startTime - a.startTime)) {
            const reps = repTimes(r);
            if (reps && reps.metres === now.metres) return { run: r, reps };
        }
        return null;
    }

    // How each segment of a guided session went. `guided.segments` as in
    // courses.js (duration in minutes); the trackers count down 5 s first.
    // Each part is measured REPORT_LAG_MS late: you change pace a few seconds
    // after the cue (it's still being said), so a 30 s walk after a burst would
    // otherwise carry the burst. The run's end stays the end.
    const REPORT_LAG_MS = 4000;
    function guidedReport(run, guided, p5) {
        const ts = seriesForRun(run);
        if (!ts || !guided || !guided.segments) return null;
        const total = run.time * 1000;
        const times = segmentTimes(run, guided);
        const rows = guided.segments.map((seg, i) => {
            const [start, end] = times[i];
            const target = segmentTarget(seg);
            const row = { index: i, seg, target, startMs: start, durationMs: end - start };
            if (!(start < total - 1000)) { row.durationMs = seg.duration * 60000; row.status = "skipped"; return row; }
            const stop = Math.min(end, total);
            row.partial = stop < end || !!(run.guidedMarks && run.guidedMarks[i + 1] == null);
            // A rep by distance is that distance in the time it took: no lag to allow for
            const lag = seg.distanceM ? 0 : REPORT_LAG_MS;
            const from = Math.min(start + lag, stop), to = Math.min(end + lag, total);
            row.distance = to > from ? distanceAtTime(ts, to) - distanceAtTime(ts, from) : 0;
            row.paceSec = row.distance > 10 ? (to - from) / 1000 / (row.distance / 1000) : null;
            row.shortForGps = end - start < 30000;
            let lo = null, hi = null;
            if (target.absolute) [lo, hi] = target.absolute;
            else if (target.range && p5) [lo, hi] = [target.range[0] * p5, target.range[1] * p5];
            row.lo = lo; row.hi = hi;
            if (target.kind === "rest") row.status = row.distance < 30 ? "ok" : "moved";
            else if (row.paceSec == null) row.status = "stood";
            else if (lo == null) row.status = "info";
            else row.status = row.paceSec < lo ? "fast" : row.paceSec > hi && !target.open ? "slow" : "ok";
            return row;
        });

        const judged = rows.filter(r => ["ok", "fast", "slow", "moved", "stood"].includes(r.status));
        const onTarget = judged.filter(r => r.status === "ok").length;
        // Repeated hard reps: did you fade?
        const reps = rows.filter(r => ["sprint", "hard", "5k"].includes(r.target.kind) && r.paceSec && !r.partial);
        let fade = null;
        if (reps.length >= 3) {
            const k = Math.max(1, Math.floor(reps.length / 3));
            const avg = (xs) => xs.reduce((s, r) => s + r.paceSec, 0) / xs.length;
            fade = avg(reps.slice(-k)) - avg(reps.slice(0, k));
        }
        return { rows, onTarget, judged: judged.length, fade, p5 };
    }

    // ─── Hills, heat, heart rate (data added by enrich.js) ───────────────────

    // Energy cost of running on a gradient relative to flat ground (Minetti et
    // al. 2002, J/kg/m). Uphill costs more; gentle downhill a little less;
    // steep downhill more again (braking). Gradients clamped to ±25%.
    function minettiFactor(grade) {
        const g = Math.max(-0.25, Math.min(0.25, grade));
        const cost = 155.4 * g ** 5 - 30.4 * g ** 4 - 43.3 * g ** 3 + 46.3 * g ** 2 + 19.5 * g + 3.6;
        return cost / 3.6;
    }

    // `run.elevation.points` ([[distance m, elevation m], ...] every ~100 m) as
    // flat-equivalent metres between two distances: the distance on flat ground
    // that would cost the same energy. Without elevation data it's just the distance.
    function flatMetres(run, fromM, toM) {
        const pts = run && run.elevation && run.elevation.points;
        if (!pts || pts.length < 2 || toM <= fromM) return Math.max(0, toM - fromM);
        let total = 0;
        for (let i = 1; i < pts.length; i++) {
            const [d0, e0] = pts[i - 1], [d1, e1] = pts[i];
            const lo = Math.max(d0, fromM), hi = Math.min(d1, toM);
            if (hi <= lo || d1 <= d0) continue;
            total += (hi - lo) * minettiFactor((e1 - e0) / (d1 - d0));
        }
        // Past the end of the profile, count it as flat
        const covered = Math.max(0, Math.min(toM, pts[pts.length - 1][0]) - Math.max(fromM, pts[0][0]));
        return total + (toM - fromM - covered);
    }

    // Hill factor of a stretch: flat-equivalent metres per metre (1 = flat).
    // `fromMs`/`toMs` are moving time; the whole run when omitted.
    function hillFactor(run, fromMs = 0, toMs = null) {
        const series = seriesForRun(run);
        if (!series || !run.elevation) return 1;
        const end = toMs == null ? run.time * 1000 : toMs;
        const a = distanceAtTime(series, fromMs), b = distanceAtTime(series, end);
        return b - a > 50 ? flatMetres(run, a, b) / (b - a) : 1;
    }

    // How much heat slows you, as a fraction of pace: ~0.4% per °C of
    // feels-like temperature above 18 °C, up to 10%. A rough rule of thumb from
    // race results in the heat (Ely et al. 2007), good enough to stop a hot
    // day counting as a bad run.
    function heatSlowdown(weather) {
        if (!weather) return 0;
        const t = weather.feelsC != null ? weather.feelsC : weather.tempC;
        if (t == null) return 0;
        return Math.min(0.1, Math.max(0, t - 18) * 0.004);
    }

    // Your usual time (s) for each kilometre of a run: [km 1, km 2, ...], the median
    // over your last 6 runs (not walks) that got that far, each counted as if run
    // in today's heat (`weather`; without it, as run). A kilometre fewer than 3
    // runs reached is null.
    function usualKmSplits(runs, now = Date.now(), weather = null) {
        const today = 1 + heatSlowdown(weather);
        const recent = runs.filter(r => r.endTime && !r.activity && r.startTime < now && r.distance >= 1000 && r.time > 0)
            .sort((a, b) => b.startTime - a.startTime).slice(0, 6);
        const per = recent.map(r => {
            const ts = seriesForRun(r);
            if (!ts) return [];
            // Without today's weather, as they were run
            const scale = weather ? today / (1 + heatSlowdown(r.weather)) : 1;
            const out = [];
            for (let km = 1; km * 1000 <= r.distance; km++) {
                const a = km === 1 ? 0 : timeAtDistance(ts, (km - 1) * 1000), b = timeAtDistance(ts, km * 1000);
                out.push(a != null && b != null ? (b - a) / 1000 * scale : null);
            }
            return out;
        });
        const splits = [];
        for (let i = 0; i < Math.max(0, ...per.map(p => p.length)); i++) {
            const xs = per.map(p => p[i]).filter(x => x != null).sort((a, b) => a - b);
            splits.push(xs.length >= 3 ? Math.round(xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2) : null);
        }
        while (splits.length && splits[splits.length - 1] == null) splits.pop();
        return splits;
    }

    // Moving ms into the run -> ms since `run.startTime` on the clock, using `run.pauses`.
    function wallOffset(run, movingMs) {
        let t = movingMs;
        (run.pauses || []).forEach(([at, ms]) => { if (at <= movingMs) t += ms; });
        return t;
    }

    // Heart rate over a stretch of moving time: { avg, max, n } or null
    function hrBetween(run, fromMs, toMs) {
        const samples = run.hr && run.hr.samples;
        if (!samples || !samples.length) return null;
        const a = wallOffset(run, fromMs), b = wallOffset(run, toMs);
        const xs = samples.filter(([t]) => t >= a && t <= b).map(x => x[1]);
        if (!xs.length) return null;
        return { avg: xs.reduce((s, x) => s + x, 0) / xs.length, max: Math.max(...xs), n: xs.length };
    }

    // Steps per minute over a stretch of moving time, from `run.steps`
    function cadenceBetween(run, fromMs, toMs) {
        const st = run.steps;
        if (!st || st.length < 2) return null;
        const inside = st.filter(([t]) => t >= fromMs && t <= toMs);
        if (inside.length < 2) return null;
        const first = inside[0], last = inside[inside.length - 1];
        return last[0] > first[0] ? (last[1] - first[1]) * 60000 / (last[0] - first[0]) : null;
    }

    // ─── Editing a run ───────────────────────────────────────────────────────

    // The run as if you'd finished `keepMs` of moving time in (you forgot to stop,
    // or got in a car). Needs the full run with a track. Snaps to the last fix
    // before the cut; null if that would leave nothing, or nothing would change.
    function trimRun(run, keepMs) {
        const track = run.track;
        if (!track || track.length < 2) return null;
        let n = lowerBound(track.map(p => ({ t: p[0] })), "t", keepMs + 1);
        if (n < 2 || n >= track.length) return null;
        const kept = track.slice(0, n);
        const last = kept[n - 1];
        const moving = last[0];
        const out = Object.assign({}, run, {
            track: kept,
            distance: last[1],
            time: moving / 1000,
            pace: last[1] > 0 ? moving / 1000 / (last[1] / 1000) : 0,
            endTime: run.startTime + wallOffset(run, moving),
            estimatedDistance: Math.min(run.estimatedDistance || 0, last[1]),
            timeSeries: (run.timeSeries || []).filter(p => p.time <= moving),
        });
        if (run.guidedMarks) out.guidedMarks = run.guidedMarks.filter(t => t <= moving);
        trimGames(run, out, moving);
        ["raw", "steps", "coachLog"].forEach(k => { if (run[k]) out[k] = run[k].filter(p => p[0] <= moving); });
        if (run.pauses) out.pauses = run.pauses.filter(p => p[0] <= moving);
        // Each track point is one point of the drawn path, in order
        if (run.pathSegments) {
            let left = n;
            out.pathSegments = run.pathSegments.map(seg => {
                const part = seg.slice(0, left);
                left -= part.length;
                return part;
            }).filter(seg => seg.length);
        }
        if (run.hr && run.hr.samples && run.hr.samples.length) {
            const wall = wallOffset(run, moving);
            const samples = run.hr.samples.filter(s => s[0] <= wall);
            const bpm = samples.map(s => s[1]);
            out.hr = samples.length
                ? Object.assign({}, run.hr, { samples, avg: Math.round(bpm.reduce((a, b) => a + b, 0) / bpm.length), max: Math.max(...bpm) })
                : { samples: [], none: true };
        }
        // The hill profile covers the old route; enrich.js fetches the new one
        delete out.elevation;
        delete out.derived;
        return out;
    }

    // The Fun Run games and coached parts that were over before the cut: one that ran
    // past it was measured on running that's no longer there
    function trimGames(run, out, moving) {
        if (!run.guided || !run.guided.segments || !(run.funResults || run.coachResults)) return;
        const times = segmentTimes(run, run.guided);
        const over = (i, after = 0) => !!times[i] && times[i][1] + after <= moving;
        if (run.coachResults) out.coachResults = Object.assign({}, run.coachResults, { parts: (run.coachResults.parts || []).filter(p => over(p[0])) });
        const f = run.funResults;
        if (!f) return;
        const segs = run.guided.segments;
        // Chases are only counted, not listed; what was said tells which came first
        const said = (text) => (run.coachLog || []).filter(([t, s]) => t <= moving && s.includes(text)).length;
        const chases = segs.filter((x, i) => x.game === "chase" && over(i)).length;
        const caught = Math.min(f.caught || 0, chases, said("caught you! Shake it off"));
        out.funResults = Object.assign({}, f, {
            // A burst is timed until 4 s into the walk after it (FunCoach.kt)
            bursts: (f.bursts || []).filter(b => over(b[0], REPORT_LAG_MS)),
            steps: (f.steps || []).filter(x => over(x[0])),
            finish: segs.some((x, i) => x.game === "finish" && over(i)) ? f.finish : null,
            caught, escaped: Math.min(f.escaped || 0, chases - caught),
        });
    }

    // ─── GPX ─────────────────────────────────────────────────────────────────

    // The run as a GPX 1.1 file, with heart rate and cadence where known
    // (Garmin's TrackPointExtension, which Strava reads). Null without a track.
    function toGpx(run) {
        const track = run && run.track;
        if (!track || track.length < 2) return null;
        const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
        const hr = (run.hr && run.hr.samples) || [];
        let h = 0;
        const hrAt = (wall) => {
            if (!hr.length) return null;
            while (h + 1 < hr.length && Math.abs(hr[h + 1][0] - wall) <= Math.abs(hr[h][0] - wall)) h++;
            return Math.abs(hr[h][0] - wall) <= 15000 ? hr[h][1] : null;
        };
        const points = track.map(p => {
            const wall = wallOffset(run, p[0]);
            const time = new Date(run.startTime + wall).toISOString();
            const bpm = hrAt(wall);
            const cad = cadenceBetween(run, p[0] - 15000, p[0]);
            const ext = bpm != null || cad != null
                ? `<extensions><gpxtpx:TrackPointExtension>${bpm != null ? `<gpxtpx:hr>${Math.round(bpm)}</gpxtpx:hr>` : ""}${cad != null ? `<gpxtpx:cad>${Math.round(cad / 2)}</gpxtpx:cad>` : ""}</gpxtpx:TrackPointExtension></extensions>` : "";
            return `<trkpt lat="${p[2]}" lon="${p[3]}">${p[6] != null ? `<ele>${p[6]}</ele>` : ""}<time>${time}</time>${ext}</trkpt>`;
        });
        const type = run.activity === "walk" ? "walking" : "running";
        const name = run.activity === "walk" ? "Walk" : (run.guided && run.guided.title) || "Run";
        return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Run Tracker" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
<metadata><time>${new Date(run.startTime).toISOString()}</time></metadata>
<trk><name>${esc(name)}</name><type>${type}</type><trkseg>
${points.join("\n")}
</trkseg></trk>
</gpx>
`;
    }

    // A course from a GPX file as a series, { distance, lat, lng } from its start, or null
    function fromGpx(text) {
        const out = [];
        for (const [, attrs] of String(text).matchAll(/<(?:\w+:)?(?:trkpt|rtept)\b([^>]*)>/g)) {
            const at = (name) => { const m = new RegExp(`\\b${name}\\s*=\\s*["']([-\\d.]+)["']`).exec(attrs); return m ? Number(m[1]) : NaN; };
            const lat = at("lat"), lng = at("lon");
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            const last = out[out.length - 1];
            const d = last ? metres([last.lat, last.lng], [lat, lng]) : 0;
            if (last && d < 0.5) continue;
            out.push({ distance: last ? last.distance + d : 0, time: 0, lat, lng });
        }
        return out.length > 1 ? out : null;
    }

    // ─── Formatting / parsing ────────────────────────────────────────────────

    // "24:59" or "1:05:00" to ms; null if it doesn't parse. Phone number pads
    // have no ":", so digits alone work too: "25" is 25:00, "2459" is 24:59,
    // "10500" is 1:05:00.
    function parseDuration(text) {
        const digits = /^\s*(\d{1,6})\s*$/.exec(text || "");
        if (digits) {
            const d = digits[1];
            if (d.length <= 2) return +d > 0 ? +d * 60000 : null;
            const s = +d.slice(-2), min = +d.slice(-4, -2), h = d.length > 4 ? +d.slice(0, -4) : 0;
            if (s >= 60 || (h && min >= 60)) return null;
            return ((h * 60 + min) * 60 + s) * 1000;
        }
        const m = /^\s*(?:(\d+):)?(\d{1,3}):(\d{2})\s*$/.exec(text || "");
        if (!m) return null;
        const h = +(m[1] || 0), min = +m[2], s = +m[3];
        if (s >= 60 || (m[1] && min >= 60)) return null;
        return ((h * 60 + min) * 60 + s) * 1000;
    }

    function formatDistance(m) {
        if (m % 1000 === 0) return `${m / 1000}K`;
        if (Math.abs(m - 21097.5) < 1) return "Half marathon";
        if (Math.abs(m - 42195) < 1) return "Marathon";
        return `${(m / 1000).toFixed(2)} km`;
    }

    return {
        seriesFromTrack, seriesForRun, evenPaceSeries, distanceAtTime, timeAtDistance, pointAtDistance,
        mergeSpans,
        sparseSeries, completeSeries, bestEffort, runBestEffort, sliceSeries, kmSplits, findStops, paceSegments, quantile, metres,
        routeSignature, coverage, sameRoute, groupRoutes, rankRoute,
        MIN_PACE, toGpx, fiveKPace, fiveKFlat, racePace, fiveKOnDay, fiveKFromRuns, speedCurve, normalSpeed, vo2max, fitnessAge, segmentTarget, segmentMetres, segmentTimes, repTimes, lastSameReps, fromGpx, guidedReport, parseDuration, formatDistance, trimRun,
        minettiFactor, flatMetres, hillFactor, heatSlowdown, usualKmSplits, wallOffset, hrBetween, cadenceBetween,
    };
})();

if (typeof module !== "undefined") module.exports = RunAnalysis;
