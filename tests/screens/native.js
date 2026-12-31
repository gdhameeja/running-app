// native.js — Stands in for the Android app in the browser tests: a RunTracker plugin
// that keeps a run in memory. Tests move it along with `fake.move`.
// Runs in the page before any of its scripts.
(() => {
    const listeners = [];
    const fake = window.fake = { calls: [], run: null, startDelay: 0 };
    // A run that is still going after the page is loaded again
    fake.keep = () => sessionStorage.setItem("fakeRun", JSON.stringify(fake.run));
    try { fake.run = JSON.parse(sessionStorage.getItem("fakeRun")); sessionStorage.removeItem("fakeRun"); } catch (e) { /* none */ }
    const count = (name) => fake.calls.filter(c => c[0] === name).length;
    fake.count = count;
    fake.last = (name) => (fake.calls.filter(c => c[0] === name).pop() || [])[1];

    const summary = () => {
        const r = fake.run;
        const out = {
            runId: r.config.runId, status: r.status, startTime: r.startTime, elapsedMs: r.elapsedMs, distance: r.distance, estimatedDistance: 0,
            accuracy: 5, pointCount: r.track.length, segmentCount: 1, gapCount: 0, gpsLost: false,
            lastPoint: r.track.length ? r.track[r.track.length - 1].slice(2, 4) : null,
        };
        if (r.config.guided) out.guided = Object.assign({ index: -1, remainingMs: 0, remainingM: null, completed: false }, r.guided);
        return out;
    };
    const snapshot = () => Object.assign(summary(), {
        meta: fake.run.config.meta, endTime: fake.run.status === "finished" ? fake.run.startTime + fake.run.elapsedMs : null,
        pathSegments: [fake.run.track.map(p => [p[2], p[3]])], gapCoords: [], track: fake.run.track,
        timeSeries: fake.run.track.map(p => ({ time: p[0], distance: p[1], lat: p[2], lng: p[3] })),
        raw: [], steps: [], pauses: [], coachLog: [], guidedMarks: fake.run.marks,
    });
    const emit = () => listeners.forEach(cb => cb(summary()));

    // On by `metres` in `seconds`, in 10 m steps
    fake.move = (metres, seconds, guided) => {
        const r = fake.run, n = Math.max(1, Math.round(metres / 10)), d0 = r.distance, t0 = r.elapsedMs;
        for (let i = 1; i <= n; i++) {
            const d = d0 + metres * i / n;
            r.track.push([Math.round(t0 + seconds * 1000 * i / n), d, 25.2 + d / 111195, 55.27]);
        }
        r.distance = d0 + metres;
        r.elapsedMs = t0 + seconds * 1000;
        r.startTime = Date.now() - r.elapsedMs;
        if (guided) r.guided = guided;
        emit();
    };

    const methods = {
        start: async (config) => {
            if (fake.startDelay) await new Promise(res => setTimeout(res, fake.startDelay));
            if (fake.run) throw new Error("A run is already in progress");
            fake.run = { config, status: "running", startTime: Date.now(), elapsedMs: 0, distance: 0, track: [] };
        },
        pause: async () => { fake.run.status = "paused"; emit(); },
        resume: async () => { fake.run.status = "running"; emit(); },
        stop: async () => { if (!fake.run) return { run: null }; fake.run.status = "finished"; return { run: snapshot() }; },
        getState: async () => ({ run: fake.run ? snapshot() : null }),
        clear: async () => { fake.run = null; },
        isIgnoringBatteryOptimizations: async () => ({ value: true }),
        healthStatus: async () => ({ status: "unavailable", granted: false }),
        appInfo: async () => ({ versionName: "1.0", versionCode: 1 }),
    };
    window.Capacitor = {
        isNativePlatform: () => true,
        PluginHeaders: [{ name: "RunTracker" }],
        nativePromise: (plugin, method, options) => {
            fake.calls.push([method, options]);
            return methods[method] ? methods[method](options) : Promise.resolve({});
        },
        addListener: (plugin, event, cb) => { if (event === "update") listeners.push(cb); return { remove() {} }; },
    };
})();
