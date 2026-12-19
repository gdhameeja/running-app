// native-tracker.js — The bridge to the Android app's RunTracker plugin
// (RunTrackerPlugin.kt): the run service, voice, files, Health Connect,
// reminders and sensors. run-tracker.js drives the run with it. In a plain
// browser `available` is false and none of these can be called.

const NativeTracker = (() => {
    const cap = window.Capacitor;
    const available = !!(cap && cap.isNativePlatform && cap.isNativePlatform() &&
        (cap.PluginHeaders || []).some(p => p.name === "RunTracker"));
    const call = (method, options = {}) => cap.nativePromise("RunTracker", method, options);
    return {
        available,
        start: (config) => call("start", config),
        pause: () => call("pause"),
        resume: () => call("resume"),
        keepGoing: () => call("keepGoing"),
        stop: () => call("stop").then(r => r.run || null),
        getState: () => call("getState").then(r => r.run || null),
        clear: () => call("clear"),
        speak: (text) => call("speak", { text }),
        // Carries on with a run the app lost; resolves with its snapshot, paused
        continueRun: () => call("resumeInterrupted").then(r => r.run),
        // Backups and updates (sync.js): a file written a piece at a time, as
        // the whole history wouldn't fit in one message. Finish resolves with where it went.
        fileStart: (name) => call("fileStart", { name }),
        fileAppend: (text) => call("fileAppend", { text }),
        fileFinish: () => call("fileFinish").then(r => r.location),
        fileCancel: () => call("fileCancel"),
        openUrl: (url) => call("openUrl", { url }),
        appInfo: () => call("appInfo"),
        // Watch data through Health Connect (enrich.js)
        healthStatus: () => call("healthStatus"),
        healthRequest: () => call("healthRequest"),
        healthHeartRate: (start, end) => call("healthHeartRate", { start, end }).then(r => r.hr || []),
        healthDaily: (start, end) => call("healthDaily", { start, end }),
        isIgnoringBatteryOptimizations: () => call("isIgnoringBatteryOptimizations").then(r => r.value),
        requestBatteryExemption: () => call("requestBatteryExemption"),
        onUpdate: (cb) => cap.addListener("RunTracker", "update", cb),
        // Gym voice (strength.js): cues are [{ inMs, text }], replacing any still to come
        workoutStart: (title) => call("workoutStart", { title }),
        workoutCues: (cues, label) => call("workoutCues", { cues, label }),
        workoutStop: () => call("workoutStop"),
        // The Monday notification (weekly-report-ui.js)
        reportReminder: (at) => call("reportReminder", { at }),
        reportReminderOff: () => call("reportReminderOff"),
        // The plan-day reminder (today-ui.js)
        planReminder: (at, title, text) => call("planReminder", { at, title, text }),
        planReminderOff: () => call("planReminderOff"),
        // AR ghost view (ar-ghost.js)
        startOrientation: () => call("startOrientation"),
        stopOrientation: () => call("stopOrientation"),
        onOrientation: (cb) => cap.addListener("RunTracker", "orientation", cb),
        getArInfo: (options) => call("getArInfo", options),
    };
})();
