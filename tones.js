// tones.js — Short sounds before the voice, so you know what's coming with music
// loud and the phone in a pocket: rising for a harder part, falling for a
// recovery, two level notes for a steady part, a tick at each kilometre. No
// vibration. Same rules as Tones.kt in the Android service (TonesTest.kt mirrors
// the tests in tests.js). On by default; "Tones before voice cues" on the Run tab.

const RunTones = (() => {
    const WORK_ROLES = ["push", "surge", "hard", "tempo", "cruise", "race"];
    const RECOVER_ROLES = ["recover", "float"];
    const WORK_TYPES = ["sprint", "stride", "play"];
    const RECOVER_TYPES = ["jog", "walk", "rest"];
    const KEY = "runTones";

    // "work" | "steady" | "recover" for a guided segment
    function forSegment(seg) {
        if (seg.game === "burst" || seg.game === "chase") return "work";
        if (seg.role) {
            if (WORK_ROLES.includes(seg.role)) return "work";
            if (RECOVER_ROLES.includes(seg.role) || RECOVER_TYPES.includes(seg.type)) return "recover";
            return "steady";
        }
        if (WORK_TYPES.includes(seg.type)) return "work";
        if (RECOVER_TYPES.includes(seg.type)) return "recover";
        if (seg.type === "run" && /hard/i.test(seg.intensity || "")) return "work";
        return "steady";
    }

    // [Hz, ms] notes; 0 Hz is a gap
    const NOTES = {
        work: [[660, 110], [0, 40], [990, 160]],
        recover: [[880, 110], [0, 40], [550, 180]],
        steady: [[740, 110], [0, 60], [740, 110]],
        km: [[1320, 70]],
    };
    const GAP_MS = 120;

    function durationMs(kinds) {
        return kinds.reduce((a, k) => a + (NOTES[k] || []).reduce((b, n) => b + n[1], 0), 0) + GAP_MS * Math.max(0, kinds.length - 1);
    }

    function enabled() {
        try { return localStorage.getItem(KEY) !== "off"; } catch (e) { return true; }
    }

    function setEnabled(on) {
        try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (e) { /* storage unavailable */ }
    }

    let ctx = null;
    // Plays the tones (browser runs; the Android service plays its own). Ms until they end.
    function play(kinds) {
        if (!kinds.length || !enabled() || typeof window === "undefined") return 0;
        try {
            ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
            let t = ctx.currentTime + 0.02;
            kinds.forEach((k, i) => {
                if (i) t += GAP_MS / 1000;
                (NOTES[k] || []).forEach(([hz, ms]) => {
                    const end = t + ms / 1000;
                    if (hz) {
                        const osc = ctx.createOscillator(), gain = ctx.createGain();
                        osc.frequency.value = hz;
                        // 10 ms fades, so the notes don't click
                        gain.gain.setValueAtTime(0, t);
                        gain.gain.linearRampToValueAtTime(0.35, t + 0.01);
                        gain.gain.setValueAtTime(0.35, end - 0.01);
                        gain.gain.linearRampToValueAtTime(0, end);
                        osc.connect(gain).connect(ctx.destination);
                        osc.start(t);
                        osc.stop(end);
                    }
                    t = end;
                });
            });
            return durationMs(kinds) + 150;
        } catch (e) { return 0; }
    }

    return { forSegment, NOTES, durationMs, enabled, setEnabled, play };
})();

if (typeof module !== "undefined") module.exports = RunTones;
