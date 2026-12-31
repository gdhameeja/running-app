// run.js — Drives the real page in Chromium, as on a phone: taps, the Back button and
// moving between screens (`npm run test:screens`; docker/test-screens.sh on a laptop).
// Android is a stand-in (native.js) and nothing goes to the network. Each test gets
// its own empty phone, so they run a few at a time.
//   CHROME=/path/to/chrome node tests/screens/run.js [part of a test's name]

const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.join(__dirname, "../..");
const AT_ONCE = 3;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

const tests = [];
const test = (name, fn, options = {}) => tests.push({ name, fn, options });
function check(ok, message) { if (!ok) throw new Error(message); }

// ─── Helpers for a page ──────────────────────────────────────────────────────

const shown = (page, sel) => page.locator(sel).waitFor({ state: "visible" });
const hidden = (page, sel) => page.locator(sel).waitFor({ state: "hidden" });
const tab = (page, name) => page.click(`.tab[data-tab="${name}"]`);
const count = (page, method) => page.evaluate(m => window.fake.count(m), method);
const started = (page) => page.waitForFunction(() => window.fake.run && currentRun.native);
const back = (page) => page.evaluate(() => history.back());
// Long enough for a late history event to have closed something it shouldn't
const settle = (page) => page.waitForTimeout(400);

async function finish(page) {
    const before = await count(page, "stop");
    const box = await page.locator("#stop").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForFunction(n => window.fake.count("stop") > n, before);
    await page.mouse.up();
    await shown(page, "#rs-done-btn");
}

// Past runs: [[days ago, km, minutes], ...]
const seed = (page, runs) => page.evaluate(async (runs) => {
    for (const [days, km, min] of runs) {
        const start = new Date(); start.setDate(start.getDate() - days); start.setHours(7, 0, 0, 0);
        const track = [];
        for (let i = 0; i <= km * 100; i++) track.push([i * min * 600 / km, i * 10, 25.2 + i * 10 / 111195, 55.27, null, null, null]);
        const startTime = start.getTime();
        await updateRun({
            runId: startTime, startTime, endTime: startTime + min * 60000, distance: km * 1000, time: min * 60, pace: min * 60 / km, track,
            pathSegments: [track.map(p => [p[2], p[3]])], timeSeries: track.filter((p, i) => i && i % 10 === 0).map(p => ({ time: p[0], distance: p[1], lat: p[2], lng: p[3] })),
        });
    }
}, runs);

const plan = (page, changes) => page.evaluate(async (changes) => {
    await saveRecord(Object.assign(TrainingPlan.defaults(Date.now()), changes));
    await Today.render();
}, changes);

const planOpen = (page) => shown(page, "#plan-save");

// ─── Tests ───────────────────────────────────────────────────────────────────

test("every tab opens, empty and with runs", async (page) => {
    for (const round of ["empty", "with runs"]) {
        for (const name of ["history", "courses", "ghost", "stats", "track"]) {
            await tab(page, name);
            await shown(page, `#tab-${name}`);
            check(await page.locator(".tab-content.active").count() === 1, `${round}: one tab shows at a time`);
        }
        if (round === "empty") await seed(page, [[1, 5, 30], [3, 6, 37], [6, 5, 29]]);
    }
    await tab(page, "history");
    await page.locator("#history-list").getByText("6.0").first().waitFor();
    await tab(page, "stats");
    for (const b of await page.locator("#st-sections button").all()) await b.click();
    for (const b of await page.locator("#st-periods button").all()) await b.click();
});

test("a run: start, minimise, back to it, finish, details, delete", async (page) => {
    await page.click("#start");
    await started(page);
    await page.evaluate(() => fake.move(1200, 400));
    await page.waitForFunction(() => document.getElementById("distance").textContent === "1.20");
    await back(page);
    await hidden(page, "#run-screen");
    await shown(page, "#run-bar");
    check(await page.evaluate(() => isRunLive()), "Back only hides the run; it keeps going");
    await page.click("#run-bar");
    await shown(page, "#run-screen");
    await page.click("#pause");
    await page.waitForFunction(() => fake.run.status === "paused");
    await page.click("#pause");
    await page.waitForFunction(() => fake.run.status === "running");
    await finish(page);
    await page.click("#rs-details");
    await shown(page, "#rd-delete");
    await back(page);
    await hidden(page, "#rd-delete");
    check(await page.locator("#rs-done-btn").isVisible(), "Back from the details is the summary again");
    await page.click("#rs-done-btn");
    await hidden(page, "#run-screen");
    await settle(page);
    await tab(page, "history");
    await page.locator("#history-list").getByText("1.2").first().click();
    await page.click("#rd-delete");
    await hidden(page, "#rd-delete");
    await page.waitForFunction(() => getAllRuns().then(r => r.length === 0));
});

test("a stray tap on Finish doesn't end the run", async (page) => {
    await page.click("#start");
    await started(page);
    await page.click("#stop");
    await settle(page);
    check(await count(page, "stop") === 0 && await page.evaluate(() => isRunLive()), "Finishing needs a hold");
});

test("tapping Start twice starts one run", async (page) => {
    await page.evaluate(() => { fake.startDelay = 200; });
    await page.locator("#start").dblclick();
    await started(page);
    await settle(page);
    check(await count(page, "start") === 1, "One start");
    check(await page.evaluate(() => getAllRuns().then(r => r.length)) === 1, "One run saved");
});

test("a walk is saved as a walk", async (page) => {
    await page.click("#start-walk");
    await started(page);
    await page.evaluate(() => fake.move(900, 600));
    await finish(page);
    await page.click("#rs-done-btn");
    await hidden(page, "#run-screen");
    check(await page.evaluate(() => getAllRuns().then(r => r[0].activity)) === "walk", "It's a walk");
});

test("a course session tapped twice: one run, one enrolment, no old panel after", async (page) => {
    await tab(page, "courses");
    await page.locator("#course-grid > *").nth(1).click();
    await shown(page, "#course-detail");
    const button = page.locator("#session-list .guided-run-btn").first();
    await button.dblclick();
    await started(page);
    await settle(page);
    check(await count(page, "start") === 1, "One start");
    check(await page.evaluate(() => getActiveCourses().then(p => p.length)) === 1, "One enrolment");
    await shown(page, "#guided-run-panel");
    await page.evaluate(() => fake.move(600, 200, { index: 0, remainingMs: 60000, remainingM: null, completed: false }));
    check(await page.textContent("#gr-time-remaining") === "1:00", "Timed parts count down in time");
    // Finished from the notification, with the run screen minimised
    await back(page);
    await hidden(page, "#run-screen");
    await page.evaluate(() => { fake.run.status = "finished"; fake.move(10, 3); });
    await page.waitForFunction(() => fake.count("clear") > 0);
    await page.evaluate(() => { if (isRunScreenOpen()) document.getElementById("rs-done-btn").click(); });
    await settle(page);
    await tab(page, "track");
    await page.click("#start");
    await started(page);
    check(!await page.locator("#guided-run-panel").isVisible(), "The next plain run doesn't show the old workout");
});

test("the plan screen opens, closes with Back, and saves", async (page) => {
    await tab(page, "courses");
    await page.click("#today-setup");
    await planOpen(page);
    await back(page);
    await hidden(page, "#plan-screen");
    await page.click("#today-setup");
    await planOpen(page);
    await page.click('[data-goal="5k"]');
    await page.click('[data-rep="400"]');
    await page.click("#plan-save");
    await hidden(page, "#plan-screen");
    await shown(page, "#today-plan");
    const saved = await page.evaluate(() => getRecord("training-plan"));
    check(saved.goal === "5k" && saved.repM === 400, "The goal and the reps are saved");
    await settle(page);
    await page.click("#today-plan");
    await planOpen(page);
    await page.click("#plan-back");
    await hidden(page, "#plan-screen");
});

test("Change this week's days opens the plan, and it stays open", async (page) => {
    await seed(page, [[7, 5, 30], [8, 5, 30], [9, 6, 37]]);
    await plan(page, {});
    for (let i = 0; i < 3; i++) {
        await page.evaluate(() => WeekReport.open());
        // It asks how the week felt before it says anything, the first time
        if (i === 0) await page.click("#wr-skip");
        await page.locator("#wr-plan").first().click();
        await planOpen(page);
        await settle(page);
        check(await page.locator("#plan-save").isVisible(), "The plan stays open");
        check(!await page.locator("#report-screen").isVisible(), "The report is closed");
        await back(page);
        await hidden(page, "#plan-screen");
    }
});

test("race day: set up a race with a goal and a course, and run it", async (page) => {
    await seed(page, [[3, 5, 25], [6, 5, 25], [9, 5, 26], [12, 5, 26]]);
    await tab(page, "courses");
    await page.click("#today-setup");
    await page.click('[data-goal="5k"]');
    check(!await page.locator("#plan-goal-time").count(), "The race's details wait for its date");
    await page.fill("#plan-race", await page.evaluate(() => WeeklyReport.dayKey(Date.now())));
    await shown(page, "#plan-goal-time");
    await page.setInputFiles("#plan-gpx", { name: "City 5K.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(
        `<gpx><trk><trkseg>${Array.from({ length: 51 }, (_, i) => `<trkpt lat="${25 + i * 100 / 111195}" lon="55.2"></trkpt>`).join("")}</trkseg></trk></gpx>`) });
    await page.waitForFunction(() => document.querySelector("#plan-course").selectedOptions[0].textContent.startsWith("City 5K"));
    await page.fill("#plan-goal-time", "2400");
    await page.locator("#plan-goal-time").blur();
    check(await page.inputValue("#plan-goal-time") === "24:00", "Digits alone are a time");
    await page.click("#plan-save");
    await page.locator("#home-today").getByText("Your goal: 2").waitFor();
    await page.click("#today-start");
    await started(page);
    const guided = await page.evaluate(() => fake.last("start").guided);
    check(guided.length === 5 && guided.every(s => s.distanceM === 1000 && s.role === "race" && s.pace), "Five kilometres go to the service");
    check(guided[0].pace > guided[4].pace, "Slower up the hill, quicker down");
    await page.evaluate(() => fake.move(400, 118, { index: 0, remainingMs: 177000, remainingM: 600, completed: false }));
    await page.waitForFunction(() => document.getElementById("gr-time-remaining").textContent === "600 m");
    await page.evaluate(() => { fake.run.marks = [0, 290000, 580000, 870000, 1160000, 1430000]; fake.move(4650, 1330, { index: 5, remainingMs: 0, completed: true }); });
    await hidden(page, "#guided-run-panel");
    check(await page.evaluate(() => isRunLive()), "Past the distance, the run goes on until you stop it");
    await finish(page);
    await page.click("#rs-details");
    await page.locator("#rd-guided").getByText("the target of 2").waitFor();
    check(/Km 5/.test(await page.textContent("#rd-guided")), "The report goes kilometre by kilometre");
});

test("interval reps: metres on the screen, compared with last time after", async (page) => {
    const session = { title: "Reps", type: "plan", segments: [
        { type: "sprint", duration: 2, intensity: "Hard", label: "Rep 1", role: "cruise", pace: 300, distanceM: 400, say: "Rep 1" },
        { type: "jog", duration: 1.5, intensity: "Jog", label: "Easy", role: "recover", pace: null, say: "Jog" }] };
    for (const sec of [120, 110]) {
        await page.evaluate(s => { startGuidedSession(s, "plan", null, null); }, session);
        await started(page);
        check(/First: Rep 1/.test(await page.textContent("#gr-next-segment")), "The first part is named");
        await page.evaluate(() => fake.move(150, 40, { index: 0, remainingMs: 75000, remainingM: 250, completed: false }));
        await page.waitForFunction(() => document.getElementById("gr-time-remaining").textContent === "250 m");
        await page.evaluate(sec => { fake.run.marks = [0, sec * 1000, sec * 1000 + 90000]; fake.move(250, sec - 40); fake.move(200, 90, { index: 2, remainingMs: 0, completed: true }); }, sec);
        await finish(page);
        if (sec === 110) break;
        await page.click("#rs-done-btn");
        await hidden(page, "#run-screen");
        await settle(page);
    }
    await page.click("#rs-details");
    const text = await page.locator("#rd-guided").getByText("average").first().textContent();
    check(/1 of 1 × 400 m, average 1:50\..*Last time.*2:00.*10 s a rep quicker/.test(text), `Against last time: ${text}`);
});

test("settings and gym close with Back", async (page) => {
    await page.click("#open-settings");
    await shown(page, "#settings-back");
    await back(page);
    await hidden(page, "#settings-screen");
    await page.click("#open-gym");
    await shown(page, "#gym-screen");
    await back(page);
    await hidden(page, "#gym-screen");
    check(await page.locator("#tab-track").isVisible(), "Back on the Run tab");
});

test("nothing is wider than a small phone", async (page) => {
    await seed(page, [[1, 5, 30], [3, 6, 37], [6, 5, 29]]);
    await plan(page, { goal: "half", raceDate: Date.now() });
    const wide = async (where) => {
        const by = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll(".rd-body")].map(e => e.offsetParent ? e.scrollWidth - e.clientWidth + innerWidth : 0)) - innerWidth);
        check(by <= 1, `${where} is ${by} px too wide`);
    };
    for (const name of ["history", "courses", "ghost", "stats", "track"]) { await tab(page, name); await settle(page); await wide(name); }
    await page.evaluate(() => Today.openPlan());
    await planOpen(page);
    await wide("the plan");
}, { width: 340 });

test("an open course isn't covered by the active course's banner", async (page) => {
    await tab(page, "courses");
    await page.locator("#course-grid > *").nth(1).click();
    await shown(page, "#course-detail");
    await page.click("#start-course");
    await tab(page, "stats");
    await tab(page, "courses");
    await settle(page);
    check(await page.locator("#course-detail").isVisible(), "The course is still open");
    check(!await page.locator("#active-course-banner").isVisible(), "No banner on top of it");
    await page.click("#back-to-courses");
    await shown(page, "#active-course-banner");
});

test("a gym workout: start, log sets, finish, saved", async (page) => {
    await page.click("#open-gym");
    await shown(page, "#gym-add-routine");
    await page.locator(".gym-next .gym-start").click();
    await shown(page, "#gym-finish");
    check(await count(page, "workoutCues") > 0, "It says the first set");
    if (await page.locator("#gym-weight").count()) await page.fill("#gym-weight", "0");
    await page.click("#gym-done");
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("gymDraft")).items.some(i => i.done.length));
    await page.click("#gym-finish");
    await page.waitForFunction(() => getAllRuns().then(r => r.length === 1 && r[0].activity === "strength" && r[0].exercises.length === 1));
    check(await page.evaluate(() => localStorage.getItem("gymDraft")) === null, "Nothing left unfinished");
});

// A workout with one set done, as the app leaves it when it's killed
const draft = (page) => page.evaluate(() => {
    const r = StrengthPlanner.DEFAULT_ROUTINES[0];
    const items = r.exercises.map(ex => ({ ex, target: { sets: 2, reps: 8, weight: 0 }, done: [] }));
    items[0].done.push({ weight: 0, reps: 8, target: 8 });
    localStorage.setItem("gymDraft", JSON.stringify({ routine: r.id, title: r.title, startTime: Date.now() - 600000, lastSetAt: Date.now() - 300000, at: 0, restEndsAt: null, holdEndsAt: null, items }));
});

test("an unfinished workout is offered in the gym if a run was going at launch", async (page) => {
    await page.click("#start");
    await started(page);
    await draft(page);
    await page.evaluate(() => { fake.move(1000, 360); fake.keep(); });
    await page.reload();
    await started(page);
    check(!await page.evaluate(() => Gym.active()), "Not asked during the run");
    if (!await page.locator("#run-screen").isVisible()) await page.click("#run-bar");
    await finish(page);
    await page.click("#rs-done-btn");
    await hidden(page, "#run-screen");
    await settle(page);
    await page.click("#open-gym");
    await shown(page, "#gym-finish");
    check(await page.evaluate(() => JSON.parse(localStorage.getItem("gymDraft")).items[0].done.length) === 1, "The set done before is still there");
    await page.click("#gym-finish");
    await page.waitForFunction(() => getAllRuns().then(r => r.some(x => x.activity === "strength" && x.routine)));
});

test("Finish still ends the run if the service lost it", async (page) => {
    await page.click("#start");
    await started(page);
    await page.evaluate(() => { fake.move(1500, 540); fake.run = null; });
    await finish(page);
    check(!await page.evaluate(() => isRunLive()), "The run is over");
    check(Math.round(await page.evaluate(() => getAllRuns().then(r => r[0].distance))) === 1500, "Saved with its distance");
});

test("the Tune-In card is planned again when you come back to the app", async (page) => {
    await seed(page, [[1, 5, 30], [3, 5, 31], [5, 4, 25], [7, 5, 30], [9, 5, 32], [11, 4, 25]]);
    await tab(page, "courses");
    await page.locator("#tunein-start").waitFor();
    await page.evaluate(() => { document.getElementById("tunein-card").innerHTML = "yesterday"; document.dispatchEvent(new Event("visibilitychange")); });
    await page.locator("#tunein-start").waitFor();
});

// ─── Running them ────────────────────────────────────────────────────────────

function serve() {
    const server = http.createServer((req, res) => {
        const file = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/\/$/, "/index.html"));
        if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise(res => server.listen(0, "127.0.0.1", () => res(server)));
}

// Hills 1 km up and down again along the test course, a cool day; everything else is offline
function answer(route) {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/elevation")) {
        const lats = url.searchParams.get("latitude").split(",").map(Number);
        return route.fulfill({ json: { elevation: lats.map(l => { const m = (l - 25) * 111195; return m < 2500 ? m * 0.02 : Math.max(0, 100 - m * 0.02); }) } });
    }
    if (url.hostname === "api.open-meteo.com") {
        return route.fulfill({ json: { current: { temperature_2m: 15, apparent_temperature: 15, relative_humidity_2m: 50, wind_speed_10m: 5, precipitation: 0 } } });
    }
    return route.abort();
}

async function runOne(browser, origin, { name, fn, options }) {
    const context = await browser.newContext({ viewport: { width: options.width || 390, height: 800 }, hasTouch: true, serviceWorkers: "block" });
    const errors = [];
    try {
        await context.route(url => url.origin !== origin, answer);
        await context.addInitScript({ path: path.join(__dirname, "native.js") });
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        page.on("pageerror", e => errors.push(e.message));
        page.on("dialog", d => { if (d.type() === "alert") errors.push(`alert: ${d.message()}`); d.accept(); });
        await page.goto(origin);
        await page.waitForFunction(() => db && document.getElementById("course-grid").children.length > 0);
        await fn(page);
        check(!errors.length, `Errors on the page: ${errors.join("; ")}`);
        console.log(`  PASS: ${name}`);
        return true;
    } catch (err) {
        console.log(`  FAIL: ${name}\n        ${String(err && err.message || err).split("\n").slice(0, 6).join("\n        ")}${errors.length ? `\n        page: ${errors.join("; ")}` : ""}`);
        // Shown on the run's page on GitHub, without opening the log
        if (process.env.GITHUB_ACTIONS) console.log(`::error title=${name.replace(/[:,]/g, "")}::${[String(err && err.message || err).slice(0, 900), ...errors].join(" | ").replace(/\x1b\[\d+m/g, "").replace(/\s+/g, " ")}`);
        return false;
    } finally {
        await context.close();
    }
}

(async () => {
    const only = process.argv[2];
    const todo = tests.filter(t => !only || t.name.includes(only));
    const server = await serve();
    const origin = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ["--no-sandbox", "--disable-dev-shm-usage"] } : { channel: "chrome" });
    const queue = [...todo];
    let failed = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        while (queue.length) if (!await runOne(browser, origin, queue.shift())) failed++;
    }));
    await browser.close();
    server.close();
    console.log(`\n=== Screens: ${todo.length - failed} passed, ${failed} failed ===\n`);
    process.exit(failed || !todo.length ? 1 : 0);
})();
