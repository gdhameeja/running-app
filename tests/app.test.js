// app.test.js — The page itself: works offline, and the APK gets every script

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");

(function testAppStartsOffline() {
    const fs = require("fs");
    const html = fs.readFileSync("./index.html", "utf8");
    const tags = html.match(/<(script|link)\b[^>]*>/g);
    assert(!tags.some(t => /(src|href)="(https?:)?\/\//.test(t)), "index.html loads nothing from the network (no signal must still start)");
    const local = tags.map(t => /(?:src|href)="([^"]+)"/.exec(t)[1]);
    assert(local.every(f => fs.existsSync(f)), "Everything index.html loads is in the repo");
    // The build reads its list from index.html, so a script can't be loaded but left out of the APK
    const built = require("../scripts/build-web.js").pageFiles();
    assert(local.every(f => f.startsWith("vendor/") || built.includes(f)), "The build copies everything index.html loads");
    const appScripts = fs.readdirSync(".").filter(f => f.endsWith(".js"));
    const unused = appScripts.filter(f => !built.includes(f));
    assert(!unused.length, `Every script in the app is loaded by the page${unused.length ? ` (not: ${unused.join(", ")})` : ""}`);
})();
