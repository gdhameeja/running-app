// tones.test.js — The tones setting and its sample (tones.js); Tones.kt plays them on runs

const { assert } = require("./helpers");

console.log("\n=== Tone Tests ===\n");

(function testTones() {
    const T = require("../tones.js");
    assert(T.durationMs(["km"]) === 70 && T.durationMs(["work", "km"]) === 310 + 120 + 70 && T.durationMs([]) === 0, "Tone lengths cover every note and gap");
    assert(T.play(["km"]) === 0, "No sound outside a browser");
})();
