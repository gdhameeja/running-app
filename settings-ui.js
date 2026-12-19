// ─── Settings (the gear in the tab bar) ──────────────────────────────────────
// One page for every switch: sound, reminders, and cloud backup, watch data and
// app updates (sync.js renders those into #sync-panel).

const Settings = (() => {
    const screen = () => document.getElementById("settings-screen");
    const shown = () => screen().style.display !== "none";

    function open() {
        try { if (!(history.state && history.state.settings)) history.pushState({ settings: true }, ""); } catch (e) { /* not allowed here */ }
        render();
        screen().style.display = "flex";
        screen().querySelector(".rd-body").scrollTop = 0;
    }

    function close(fromHistory) {
        screen().style.display = "none";
        if (!fromHistory && history.state && history.state.settings) history.back();
    }

    window.addEventListener("popstate", () => {
        if (shown() && !(history.state && history.state.settings)) close(true);
    });

    function render() {
        document.getElementById("run-tones").checked = RunTones.enabled();
        document.getElementById("run-keep-going").checked = KeepGoing.enabled();
        const remind = document.getElementById("settings-remind");
        remind.innerHTML = NativeTracker.available
            ? `<h4>Weekly report</h4><label class="set-check"><input type="checkbox" id="wr-remind" ${WeekReport.remindOn() ? "checked" : ""}> Tell me on Monday mornings</label>` : "";
        const box = remind.querySelector("#wr-remind");
        if (box) box.addEventListener("change", () => WeekReport.setRemind(box.checked));
    }

    // A dot on the gear while an app update is waiting (sync.js)
    function setUpdateDot(on) {
        const dot = document.getElementById("settings-dot");
        if (dot) dot.style.display = on ? "" : "none";
    }

    function init() {
        document.getElementById("open-settings").addEventListener("click", open);
        document.getElementById("settings-back").addEventListener("click", () => close(false));
        // Tones before voice cues (tones.js): on unless you turn them off. Read at the start of each run.
        const tones = document.getElementById("run-tones");
        tones.addEventListener("change", () => {
            RunTones.setEnabled(tones.checked);
            if (tones.checked) RunTones.play(["work"]); // a sample
        });
        // Keep going after a workout or race (run-tracker.js): off unless you turn it on
        const keep = document.getElementById("run-keep-going");
        keep.addEventListener("change", () => KeepGoing.setEnabled(keep.checked));
    }

    init();
    return { open, close, setUpdateDot };
})();
