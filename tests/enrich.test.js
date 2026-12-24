// enrich.test.js — Readiness and weather (enrich.js)

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");
const RA = RunAnalysis;

(function testReadinessSuggestion() {
    global.RunAnalysis = RA;
    const Enrich = require("../enrich.js");
    const now = Date.UTC(2026, 9, 21, 7);
    const H = 3600000, D = 86400000;
    const usualRhr = [2, 3, 4, 5, 6].map(d => [now - d * D, 55]);
    const short = Enrich.suggest([[now - 6 * H, now - 1 * H]], [...usualRhr, [now - 2 * H, 56]], now);
    assert(short.feel === "tired" && short.sleepMin === 300 && /5h 0m sleep/.test(short.why), "5 h of sleep: tired");
    const high = Enrich.suggest([[now - 9 * H, now - H]], [...usualRhr, [now - 2 * H, 62]], now);
    assert(high.feel === "tired" && high.baseline === 55, "Resting HR 7 above usual: tired, even after a full night");
    const good = Enrich.suggest([[now - 9 * H, now - H]], [...usualRhr, [now - 2 * H, 54]], now);
    assert(good.feel === "normal", "8 h sleep and normal resting HR: normal (the watch never suggests fresh)");
    assert(Enrich.suggest([], [], now).feel === null, "No watch data: no suggestion");
})();

const weatherTest = (async function testWeatherNearMidnight() {
    global.RunAnalysis = RA;
    const Enrich = require("../enrich.js");
    // Answers like Open-Meteo: only the hours of the day(s) that were asked for
    const realFetch = global.fetch;
    global.fetch = async (url) => {
        const day = /start_date=([\d-]+)/.exec(url)[1];
        const time = Array.from({ length: 24 }, (_, h) => `${day}T${String(h).padStart(2, "0")}:00`);
        const col = (v) => time.map(() => v);
        return { ok: true, json: async () => ({ hourly: {
            time, temperature_2m: col(20), apparent_temperature: col(21), relative_humidity_2m: col(50),
            dew_point_2m: col(9), wind_speed_10m: col(5), wind_direction_10m: col(90), precipitation: col(0),
        } }) };
    };
    const runAt = (startTime) => ({ startTime, distance: 1000, track: [[0, 0, 28.6, 77.2], [300000, 1000, 28.609, 77.2]] });
    // 23:40 GMT is 05:10 in India: rounds up to the next day's 00:00
    const late = await Enrich.weather(runAt(Date.UTC(2026, 9, 20, 23, 40)));
    assert(late && late.tempC === 20 && late.at === "2026-10-21T00:00Z", "A run at 23:40 GMT gets the next day's midnight weather");
    const noon = await Enrich.weather(runAt(Date.UTC(2026, 9, 20, 12, 10)));
    assert(noon && noon.at === "2026-10-20T12:00Z", "A midday run gets its own hour");
    global.fetch = realFetch;

    // Heart rate caught halfway through the watch's sync is asked for again
    const realNative = global.NativeTracker;
    let sent = 5;
    const end = Date.now() - 60000, start = end - 1200000;
    global.NativeTracker = {
        available: true, healthStatus: async () => ({ status: "available", granted: true }),
        healthHeartRate: async () => Array.from({ length: sent }, (_, i) => [start + (i + 1) * 60000, 140 + i]),
    };
    await Enrich.refreshHealth();
    const run = { startTime: start, endTime: end, time: 1200, distance: 3000, elevation: {}, weather: {} };
    run.hr = await Enrich.heartRate(run);
    assert(run.hr.partial && run.hr.samples.length === 5, "Heart rate that stops 15 min early is kept, but marked partial");
    assert(Enrich.missing(run).length === 1 && await Enrich.heartRate(run) === null, "It's asked for again, and nothing new changes nothing");
    sent = 20;
    run.hr = await Enrich.heartRate(run);
    assert(run.hr.samples.length === 20 && !run.hr.partial && !Enrich.missing(run).length, "Once the rest arrives it's complete");
    const old = Object.assign({}, run, { endTime: end - 4 * 86400000, hr: { samples: [[0, 140]], partial: true } });
    assert(!Enrich.missing(old).length, "After 3 days it stops asking");
    global.NativeTracker = realNative;
})();

// Async: the runner waits for it before the next file
module.exports = weatherTest;

(function testSleepFromTwoApps() {
    const Enrich = require("../enrich.js"), W = require("../weekly-report.js");
    const H = 3600000, now = new Date(2026, 11, 20, 9).getTime();
    const s = Enrich.suggest([[now - 6 * H, now - H], [now - 5.9 * H, now - 1.1 * H]], [], now);
    assert(s.sleepMin === 300 && s.feel === "tired", `The same night from two apps counts once (${s.sleepMin} min)`);
    const nap = Enrich.suggest([[now - 10 * H, now - 4 * H], [now - 2 * H, now - H]], [], now);
    assert(nap.sleepMin === 420, "A nap still adds up");
    const nights = [];
    for (let i = 0; i < 40; i++) { const end = now - i * 24 * H - 2 * H; nights.push([end - 8 * H, end]); if (i < 7) nights.push([end - 7 * H, end]); }
    const sum = W.sleepSummary(nights, now + 15 * H);
    assert(sum.known && sum.week === 480 && sum.change === 0, `Weekly report: counted once too (${sum.week} min)`);
})();
