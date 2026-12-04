// Runs every test file: `npm test`, or `node tests/run.js stats coach` for some.
// A file is plain asserts; one with async tests exports a promise, or a function
// returning one, and the next file waits for it.
const fs = require("fs");
const path = require("path");
const { results } = require("./helpers");

const only = process.argv.slice(2);
const files = fs.readdirSync(__dirname).filter(f => f.endsWith(".test.js")).sort()
    // Storage and sync change globals (IndexedDB, NativeTracker): last
    .sort((a, b) => (a === "storage-sync.test.js") - (b === "storage-sync.test.js"))
    .filter(f => !only.length || only.some(o => f.startsWith(o)));

(async () => {
    for (const f of files) {
        console.log(`\n### ${f}`);
        try {
            const pending = require(path.join(__dirname, f));
            await (typeof pending === "function" ? pending() : pending);
        } catch (err) {
            results.failed++;
            console.log(`  FAIL: ${f} threw: ${err && err.stack || err}`);
        }
    }
    console.log(`\n=== Results: ${results.passed} passed, ${results.failed} failed ===\n`);
    process.exit(results.failed > 0 ? 1 : 0);
})();
