// storage-sync.test.js — Storage and sync: real IndexedDB (in memory), a fake Supabase (run-store.js, sync.js)

const { assert, assertApprox, fakeRuns, sampleRun, gym } = require("./helpers");

// ─── Storage and sync: real IndexedDB (in memory), a fake Supabase ───────────

require("fake-indexeddb/auto");
const { IDBFactory } = require("fake-indexeddb");
const Store = require("../run-store.js");

function fakeLocalStorage() {
    const m = new Map();
    return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}

// What sync.js expects around it. Each phone is its own database and settings.
Object.assign(global, Store, {
    isRunLive: () => false, currentRun: { id: null }, renderHomeRecent() {}, renderHistory() {}, showToast() {}, escapeHtml: s => s,
    Enrich: { healthState: () => ({}), init() {} },
    NativeTracker: { available: false },
    document: { getElementById: id => id === "tab-history" ? { classList: { contains: () => false } } : null, addEventListener() {}, createElement: () => ({ click() {} }) },
});
Object.defineProperty(global, "db", { get: Store.database });
const CloudSync = require("../sync.js");

function fakeServer({ refuseOlder = false } = {}) {
    const srv = { runs: new Map(), course_progress: new Map(), clock: 0, posts: [], failAfterPosts: null };
    const cols = { runs: "run_id", course_progress: "progress_id" };
    const reply = (status, body) => ({ ok: status < 400, status, text: async () => body == null ? "" : JSON.stringify(body) });
    srv.fetch = async (url, options = {}) => {
        const u = new URL(url), [, , , table] = u.pathname.split("/");
        if (u.pathname.endsWith("rpc/heartbeat")) return reply(200, "x");
        const col = cols[table], rows = srv[table];
        if (options.method === "POST") {
            if (srv.failAfterPosts != null && srv.posts.length >= srv.failAfterPosts) return reply(500, { message: "down" });
            const body = JSON.parse(options.body);
            srv.posts.push(body.map(r => r[col]));
            // One statement, one now(): rows written together share updated_at
            const at = new Date(++srv.clock * 1000).toISOString();
            body.forEach(r => {
                const had = rows.get(String(r[col]));
                if (refuseOlder && had && r.client_updated_at < had.client_updated_at) return;
                rows.set(String(r[col]), Object.assign({}, r, { updated_at: at }));
            });
            return reply(201, null);
        }
        // Ids compare as numbers for runs (bigint) and as text for course progress
        const idCmp = (a, b) => table === "runs" ? Number(a) - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
        const all = [...rows.values()].sort((a, b) => a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : idCmp(a[col], b[col]));
        const inList = u.searchParams.get(col);
        if (inList) {
            const ids = inList.slice(4, -1).split(",").map(x => x.replace(/"/g, ""));
            return reply(200, all.filter(r => ids.includes(String(r[col]))).map(r => ({ data: r.data })));
        }
        // or=(updated_at.gt."T",and(updated_at.eq."T",<col>.gt."ID")): after a page ending at (T, ID)
        const cursor = /^\(updated_at\.gt\."([^"]*)",and\(updated_at\.eq\."[^"]*",\w+\.gt\."([^"]*)"\)\)$/.exec(u.searchParams.get("or") || "");
        const [, op, since] = /^(gte?)\.(.*)$/.exec(u.searchParams.get("updated_at") || "") || [];
        return reply(200, all.filter(r => cursor ? r.updated_at > cursor[1] || (r.updated_at === cursor[1] && idCmp(r[col], cursor[2]) > 0)
            : !since || (op === "gte" ? r.updated_at >= since : r.updated_at > since))
            .slice(0, Number(u.searchParams.get("limit")) || undefined)
            .map(r => ({ [col]: r[col], client_updated_at: r.client_updated_at, updated_at: r.updated_at })));
    };
    return srv;
}

async function phone(srv) {
    const p = { idb: new IDBFactory(), storage: fakeLocalStorage() };
    p.use = async () => {
        global.indexedDB = p.idb;
        global.localStorage = p.storage;
        global.fetch = srv.fetch;
        await Store.initDB();
    };
    await p.use();
    p.storage.setItem("cloudSync", JSON.stringify({ url: "https://x.test", key: "k", session: { access: "a", refresh: "r", expiresAt: 9999999999, userId: "u" } }));
    return p;
}

const syncedRun = (id, updatedAt, extra = {}) => Object.assign(sampleRun(50, id), { updatedAt }, extra);
const summaryOf = (runs, id) => runs.find(r => r.runId === id);

async function testStorage() {
    console.log("\n=== Run Storage Tests ===\n");

    // Upgrading the database a phone already has
    global.indexedDB = new IDBFactory();
    const old = sampleRun();
    old.updatedAt = 12345;
    const unfinished = Object.assign(sampleRun(30, old.runId + 1), { endTime: null, updatedAt: 5 });
    const bare = { runId: old.runId + 2, startTime: old.startTime + 2, endTime: old.endTime, distance: 2000, time: 600, pace: 300, timeSeries: [], updatedAt: 7 };
    await new Promise((resolve, reject) => {
        const req = indexedDB.open("RunDB", 2);
        req.onupgradeneeded = e => {
            const d = e.target.result;
            d.createObjectStore("runs", { keyPath: "runId" }).createIndex("startTime", "startTime", { unique: false });
            const cp = d.createObjectStore("courseProgress", { keyPath: "progressId" });
            cp.createIndex("courseId", "courseId", { unique: false });
            cp.createIndex("status", "status", { unique: false });
        };
        req.onsuccess = e => {
            const tx = e.target.result.transaction(["runs", "courseProgress"], "readwrite");
            [old, unfinished, bare].forEach(r => tx.objectStore("runs").put(r));
            tx.objectStore("courseProgress").put({ progressId: "p", courseId: "c", status: "active" });
            tx.oncomplete = () => { e.target.result.close(); resolve(); };
            tx.onerror = reject;
        };
    });
    await Store.initDB();
    const list = await Store.getAllRuns();
    assert(list.length === 3, "Upgrade: every run survives");
    assert(list.every(r => r.track === undefined && r.raw === undefined && r.pathSegments === undefined), "Upgrade: lists no longer carry the GPS data");
    const back = await Store.getRunById(old.runId);
    assert(back.track.length === 600 && back.raw.length === 600 && back.pathSegments.length === 2, "Upgrade: the whole run still comes back by id");
    assert(back.updatedAt === 12345, "Upgrade: not counted as a change, so nothing re-uploads");
    assert(back.timeSeries.length === old.timeSeries.length && back.hr.max === 190, "Upgrade: the rest of the run is untouched");
    const s = summaryOf(list, old.runId);
    const direct = RunAnalysis.runBestEffort(old, 1000);
    assert(s.derived.dense && s.derived.efforts[1000].timeMs === direct.timeMs, "Upgrade: best efforts kept, from the full track");
    assert(RunAnalysis.runBestEffort(s, 1000).startM === direct.startM, "A summary answers best efforts as the full run would");
    assert(s.derived.routeSig.pts.length === RunAnalysis.routeSignature(old).pts.length, "Upgrade: route signature kept");
    assert(RunAnalysis.groupRoutes([s, Object.assign({}, s, { runId: 9, startTime: s.startTime + 1 })])[0].runs.length === 2, "Summaries group into routes");
    assert(!summaryOf(list, unfinished.runId).derived, "Unfinished runs get no summary until they're finished");
    assert((await Store.getRunById(unfinished.runId)).track.length === 30, "Upgrade: an unfinished run keeps its track for recovery");
    assert((await Store.getRunById(bare.runId)).distance === 2000, "Upgrade: a run with no GPS data is fine");

    // Enrolments in courses the app no longer has are closed; the rest stay
    const hadCourses = global.COURSES;
    global.COURSES = [{ id: "fat-burn" }, { id: "fun-run" }];
    for (const [id, courseId] of [["old-tune", "tune-in"], ["fb", "fat-burn"], ["fr", "fun-run"]]) await Store.saveRecord({ progressId: id, courseId, status: "active", updatedAt: 1 });
    await Store.saveRecord({ progressId: "profile", sex: "male" });
    const closed = await Store.closeGoneCourses();
    assert(closed === 2 && (await Store.getRecord("old-tune")).status === "abandoned" && (await Store.getRecord("p")).status === "abandoned",
        "The old Tune-In course (and any other gone course) is closed");
    assert((await Store.getRecord("old-tune")).updatedAt > 1, "...as a change, so it syncs");
    assert((await Store.getActiveCourses()).map(c => c.courseId).sort().join() === "fat-burn,fun-run" && (await Store.getRecord("profile")).sex === "male",
        "Fat Burn and Fun Run carry on; other records are untouched");
    assert(await Store.closeGoneCourses() === 0, "Nothing left to close the next time");
    global.COURSES = hadCourses;

    // Writes
    await Store.patchRun(old.runId, { rpe: 7, note: "tired" });
    let r = await Store.getRunById(old.runId);
    assert(r.rpe === 7 && r.track.length === 600 && r.updatedAt > 12345, "patchRun: changes the field, keeps the GPS data, counts as a change");
    await Store.patchRun(old.runId, { note: undefined });
    assert(!("note" in await Store.getRunById(old.runId)), "patchRun: undefined removes a field");
    assert(await Store.patchRun(424242, { rpe: 1 }) === null, "patchRun: a run that's gone stays gone");
    await Store.updateRun(summaryOf(await Store.getAllRuns(), old.runId));
    assert((await Store.getRunById(old.runId)).track.length === 600, "updateRun with a summary leaves the GPS data alone");

    await Store.saveLiveRun(unfinished.runId, { distance: 999, track: [[0, 0, 1, 2]], raw: [], pathSegments: [[[1, 2]]] });
    r = await Store.getRunById(unfinished.runId);
    assert(r.distance === 999 && r.track.length === 1 && r.updatedAt === 5, "Autosave: updates the live run without marking it changed");

    const trimmed = RunAnalysis.trimRun(await Store.getRunById(old.runId), 300000);
    await Store.updateRun(trimmed);
    r = await Store.getRunById(old.runId);
    assert(r.track.length === 301 && r.raw.length === 301, "Trimmed run saved");
    const after = summaryOf(await Store.getAllRuns(), old.runId);
    assert(after.distance === 900 && !after.derived.efforts[1000], "A trimmed run's summary drops the efforts it's too short for");

    await Store.deleteRun(old.runId, 777);
    assert(await Store.getRunById(old.runId) === null, "Delete: the run is gone");
    assert(!summaryOf(await Store.getAllRuns(), old.runId), "Delete: gone from lists");
    assert((await Store.getDeletedRuns())[0].updatedAt === 777, "Delete: leaves a record for sync");
    await Store.storeRemoteRun(Object.assign(sampleRun(10, old.runId), { updatedAt: 888 }));
    assert((await Store.getDeletedRuns()).length === 0, "A newer copy from another phone brings a deleted run back");
    await Store.forgetRun(unfinished.runId);
    assert(await Store.getRunById(unfinished.runId) === null && (await Store.getDeletedRuns()).length === 0, "Forgetting a run that never synced leaves no delete record");
}

async function testSync() {
    console.log("\n=== Cloud Sync Tests ===\n");
    const T = Date.UTC(2026, 0, 1);

    // A new phone gets everything back
    let srv = fakeServer();
    const a = await phone(srv);
    await Store.storeRemoteRun(syncedRun(T, 1000));
    await Store.storeRemoteRun(syncedRun(T + 1, 1001, { routeName: "River loop" }));
    let res = await CloudSync.sync();
    assert(res && res.pushed === 2, "First sync sends both runs");
    assert(srv.runs.get(String(T)).data.track.length === 50, "The cloud gets the whole run, GPS data included");
    assert(!("derived" in srv.runs.get(String(T)).data), "The phone's own summary stays on the phone");
    res = await CloudSync.sync();
    assert(res.pushed === 0 && res.pulled === 0, "Nothing changed: nothing sent or fetched");

    const b = await phone(srv);
    res = await CloudSync.sync();
    assert(res.pulled === 2 && res.pushed === 0, "New phone: downloads the runs and doesn't send them back");
    const restored = await Store.getRunById(T);
    assert(restored.track.length === 50 && restored.updatedAt === 1000, "New phone: whole run, with its own stamp");
    assert((await Store.getAllRuns()).every(r => r.derived && r.track === undefined), "New phone: runs are split and summarised");
    assert((await Store.getRunById(T + 1)).routeName === "River loop", "A route's name comes back with its run");

    // Deletes reach the other phone
    await a.use();
    await Store.deleteRun(T, Date.now());
    res = await CloudSync.sync();
    const row = srv.runs.get(String(T));
    assert(row.data.deleted === true && !row.data.track, "Delete: the cloud row loses its GPS data");
    await b.use();
    res = await CloudSync.sync();
    assert(await Store.getRunById(T) === null, "Delete: the other phone drops the run");
    assert(res.pushed === 0, "Delete: the other phone doesn't send it back");
    const c = await phone(srv);
    await CloudSync.sync();
    assert((await Store.getAllRuns()).length === 1, "Delete: a phone signing in later never sees the run");

    // A run deleted here and edited elsewhere: the later change wins
    await a.use();
    await Store.storeRemoteRun(syncedRun(T + 2, Date.now() + 1));
    await new Promise(r => setTimeout(r, 5));
    await CloudSync.sync();
    await b.use();
    await CloudSync.sync();
    await Store.deleteRun(T + 2, Date.now() + 2);
    await new Promise(r => setTimeout(r, 5));
    await a.use();
    await Store.updateRun(Object.assign(await Store.getRunById(T + 2), { note: "keep me" }));
    await new Promise(r => setTimeout(r, 5));
    await CloudSync.sync();
    await b.use();
    await CloudSync.sync();
    assert((await Store.getRunById(T + 2)).note === "keep me", "Deleted on one phone, edited later on another: the edit wins");
    assert((await Store.getDeletedRuns()).every(d => d.runId !== T + 2), "...and the delete record goes");

    // A phone that's behind
    srv = fakeServer();
    const p1 = await phone(srv);
    await Store.storeRemoteRun(syncedRun(T, 1000));
    await CloudSync.sync();
    const p2 = await phone(srv);
    await CloudSync.sync();
    await p1.use();
    await Store.storeRemoteRun(Object.assign(await Store.getRunById(T), { updatedAt: 2000, note: "newer" }));
    await CloudSync.sync();
    await p2.use();
    await Store.storeRemoteRun(Object.assign(await Store.getRunById(T), { updatedAt: 1500, note: "older" }));
    await CloudSync.sync();
    assert(srv.runs.get(String(T)).data.note === "newer", "A phone that's behind doesn't overwrite the newer copy");
    assert((await Store.getRunById(T)).note === "newer", "...and it takes the newer copy");

    // Unsent work survives a pull of something newer
    await p2.use();
    await Store.storeRemoteRun(syncedRun(T + 5, 2500, { note: "unsent" }));
    await p1.use();
    await Store.storeRemoteRun(syncedRun(T + 6, 2600));
    await CloudSync.sync();
    await p2.use();
    res = await CloudSync.sync();
    assert(res.pulled === 1 && srv.runs.get(String(T + 5)).data.note === "unsent", "Unsent changes still go up after pulling something newer");

    // Cut off halfway
    srv = fakeServer();
    const p3 = await phone(srv);
    for (let i = 0; i < 12; i++) await Store.storeRemoteRun(syncedRun(T + i, 1000 + i));
    srv.failAfterPosts = 1;
    res = await CloudSync.sync();
    assert(res === null && srv.runs.size === 5, "Sync cut off: reports failure with the first chunk up");
    assert(/down/.test(JSON.parse(localStorage.getItem("cloudSync")).lastError), "Sync cut off: remembers why");
    srv.failAfterPosts = null;
    srv.posts.length = 0;
    res = await CloudSync.sync();
    assert(res.pushed === 7 && !srv.posts.flat().includes(T) && srv.runs.size === 12, "Next sync carries on from there");

    // A big account: a page of the list can end between rows written together
    const bigSrv = fakeServer();
    for (let i = 0; i < 101; i++) {
        const at = new Date(++bigSrv.clock * 1000).toISOString();
        for (let j = 0; j < 5; j++) {
            const id = `p${i}-${j}`;
            bigSrv.course_progress.set(id, { progress_id: id, data: { progressId: id, updatedAt: 1000 }, client_updated_at: 1000, updated_at: at });
        }
    }
    // Shifted by three, so the page of 500 doesn't end on a chunk's edge
    ["a", "b", "c"].forEach(id => bigSrv.course_progress.set(id, { progress_id: id, data: { progressId: id, updatedAt: 1000 }, client_updated_at: 1000, updated_at: new Date(0).toISOString() }));
    const big = await phone(bigSrv);
    await CloudSync.sync();
    const bigGot = await new Promise(r => { Store.database().transaction(["courseProgress"]).objectStore("courseProgress").count().onsuccess = e => r(e.target.result); });
    assert(bigGot === 508, `Sync: a page ending between rows written together loses none of them (${bigGot} of 508)`);

    // One SQL update in the cloud (docs/SUPABASE_STORAGE.md) gives every row the same updated_at.
    // The limit only has to catch an endless loop; shared CI machines are slow, so it is generous
    const bulkSrv = fakeServer();
    const bulkAt = new Date(5000).toISOString();
    for (let i = 0; i < 600; i++) {
        const id = `q${String(i).padStart(3, "0")}`;
        bulkSrv.course_progress.set(id, { progress_id: id, data: { progressId: id, updatedAt: 1000 }, client_updated_at: 1000, updated_at: bulkAt });
    }
    await phone(bulkSrv);
    const bulkResult = await Promise.race([CloudSync.sync(), new Promise(r => setTimeout(() => r("hung"), 30000))]);
    const bulkGot = await new Promise(r => { Store.database().transaction(["courseProgress"]).objectStore("courseProgress").count().onsuccess = e => r(e.target.result); });
    assert(bulkResult !== "hung" && bulkGot === 600, `Sync: 600 rows sharing one updated_at don't loop forever (${bulkGot} of 600)`);

    // A download that stalls halfway must not hang this sync and every one after it
    const stalled = fakeServer();
    await phone(stalled);
    const realTimeout = global.setTimeout;
    global.setTimeout = (fn, ms, ...rest) => realTimeout(fn, ms >= 60000 ? 5 : ms, ...rest);
    global.fetch = async (url, options) => ({
        ok: true, status: 200,
        text: () => new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(Object.assign(new Error("gone"), { name: "AbortError" })))),
    });
    const stalledResult = await Promise.race([CloudSync.sync(), new Promise(r => realTimeout(() => r("hung"), 1000))]);
    global.setTimeout = realTimeout;
    assert(stalledResult === null && JSON.parse(localStorage.getItem("cloudSync")).lastError === "Timed out", "Sync: a stalled download times out and is reported");

    // Gym sessions and walks travel like runs
    srv = fakeServer();
    await phone(srv);
    await Store.saveRun(Object.assign({ runId: T, startTime: T, endTime: T + 1000, distance: 0, time: 1, pace: 0, timeSeries: [] }, gym(1, 60, 8, [8, 8, 8]), { startTime: T, endTime: T + 1000 }));
    await Store.storeRemoteRun(syncedRun(T + 1, Date.now(), { activity: "walk" }));
    await new Promise(r => setTimeout(r, 5));
    await CloudSync.sync();
    await phone(srv);
    await CloudSync.sync();
    const session = await Store.getRunById(T);
    assert(session.activity === "strength" && session.exercises[0].sets.length === 3, "A gym session reaches the other phone whole");
    assert((await Store.getRunById(T + 1)).activity === "walk", "A walk stays a walk");

    // Equal stamps either side of a chunk
    srv = fakeServer();
    await phone(srv);
    for (let i = 0; i < 7; i++) await Store.storeRemoteRun(syncedRun(T + i, 5000));
    srv.failAfterPosts = 1;
    await CloudSync.sync();
    srv.failAfterPosts = null;
    await CloudSync.sync();
    assert(srv.runs.size === 7, "Runs with the same stamp aren't skipped when a sync is cut off between them");

    // Watermark from before this version
    srv = fakeServer();
    await phone(srv);
    localStorage.setItem("cloudSync", JSON.stringify(Object.assign(JSON.parse(localStorage.getItem("cloudSync")), { lastPush: 5000 })));
    await Store.storeRemoteRun(syncedRun(T, 4000));
    await Store.storeRemoteRun(syncedRun(T + 1, 6000));
    res = await CloudSync.sync();
    assert(res.pushed === 1 && srv.runs.has(String(T + 1)), "Upgrading: picks up from the old watermark, no full re-upload");

    // Course records still sync
    srv = fakeServer();
    await phone(srv);
    await new Promise(r => { const t = db.transaction(["courseProgress"], "readwrite"); t.objectStore("courseProgress").put({ progressId: "c-beginner-1", courseId: "c", status: "active", updatedAt: 10 }); t.oncomplete = r; });
    await CloudSync.sync();
    await phone(srv);
    await CloudSync.sync();
    const cps = await new Promise(r => { const q = db.transaction(["courseProgress"]).objectStore("courseProgress").getAll(); q.onsuccess = () => r(q.result); });
    assert(cps.length === 1 && cps[0].progressId === "c-beginner-1", "Course progress reaches the new phone");

    // Backup file, written in pieces on Android
    srv = fakeServer();
    await phone(srv);
    await Store.storeRemoteRun(syncedRun(T, 100));
    await Store.storeRemoteRun(syncedRun(T + 1, 101, { note: 'quotes " and \\ survive' }));
    await Store.deleteRun(T + 2, 500);
    const pieces = [];
    let cancelled = 0;
    global.NativeTracker = {
        available: true,
        fileStart: async () => {}, fileAppend: async t => { pieces.push(t); },
        fileFinish: async () => "Downloads/x.json", fileCancel: async () => { cancelled++; },
    };
    const msg = await CloudSync.exportJson();
    const file = JSON.parse(pieces.join(""));
    assert(msg === "Saved 2 runs to Downloads/x.json", "Export: reports where it went");
    assert(file.app === "run-tracker" && file.runs.length === 2 && file.runs[0].track.length === 50, "Export: valid JSON with whole runs");
    assert(file.runs.every(r => !("derived" in r)), "Export: the phone's own summary stays out");
    await phone(srv);
    assert(/Imported 2 runs/.test(await CloudSync.importJson(pieces.join(""))), "Import: reads the file back");
    assert((await Store.getRunById(T + 1)).note === 'quotes " and \\ survive' && (await Store.getRunById(T)).track.length === 50, "Import: runs come back whole");
    await Store.deleteRun(T, Date.now());
    assert(/Imported 0 runs/.test(await CloudSync.importJson(pieces.join(""))), "Import: an old backup doesn't bring back a run you deleted");

    pieces.length = 0;
    global.NativeTracker.fileAppend = async () => { throw new Error("disk full"); };
    let failedMsg = "";
    await CloudSync.exportJson().catch(e => { failedMsg = e.message; });
    assert(failedMsg === "disk full" && cancelled === 1, "Export: a failed write is cancelled and reported");
    global.NativeTracker = { available: false };
}

module.exports = () => testStorage().then(testSync);
