// script.js — Start-up and the tabs. The rest lives in its own file:
//   run-tracker.js  the run in progress (currentRun) and the Android service
//   run-screen.js   the map, the run screen, its panels and the summary
//   history-ui.js   History tab and recent sessions on the Run tab
//   tunein-ui.js    how you feel today, and the Tune-In card
//   courses-ui.js   Courses tab
// index.html loads util.js first, then the rest; everything here waits for the page.

document.addEventListener("DOMContentLoaded", () => {
    initDB()
        .then(() => {
            initMap();
            initTabs();
            renderCourseGrid();
            renderTuneInCard();
            return NativeTracker.available ? resumeNativeSession() : null;
        })
        .then(() => {
            checkForInterruptedRun();
            migrateRouteNames().catch(err => console.warn("Route names not moved:", err));
            closeGoneCourses().then(n => { if (n) CloudSync.soon(); }).catch(err => console.warn("Old courses not closed:", err));
            if (!isRunLive()) Gym.init();
            WeekReport.init();
            Today.init();
            renderHomeRecent();
            renderFeelPicker();
            updateHomeGpsWatch();
            // Android keeps the app alive for days: the card may still hold yesterday's plan
            document.addEventListener("visibilitychange", () => { if (!document.hidden) renderTuneInCard(); });
        })
        .catch(error => {
            console.error("Failed to initialize database:", error);
            // Otherwise this looks like a phone with no runs on it
            if (!db) alert("Couldn't open your run history. Nothing has been deleted. Close the app and open it again.");
        });
});

// ─── Tabs ────────────────────────────────────────────────────────────────────

function initTabs() {
    document.querySelectorAll(".tab").forEach(tab => {
        tab.addEventListener("click", () => {
            document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
            document.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
            tab.classList.add("active");
            document.getElementById("tab-" + tab.dataset.tab).classList.add("active");

            if (tab.dataset.tab === "stats") renderStats();
            if (tab.dataset.tab === "ghost") renderGhostRaceTab();
            if (tab.dataset.tab === "courses") {
                refreshActiveBanner();
                renderTuneInCard();
                Today.render();
            }
            if (tab.dataset.tab === "history") renderHistory();
            if (tab.dataset.tab === "track") {
                setTimeout(() => map.invalidateSize(), 100);
                renderHomeRecent();
                renderFeelPicker();
                WeekReport.renderCards();
            }
            updateHomeGpsWatch();
        });
    });
}

function showTab(name) {
    const tab = document.querySelector(`.tab[data-tab="${name}"]`);
    if (tab && !tab.classList.contains("active")) tab.click();
}

// ─── Run tab buttons (Start is bound in run-screen.js) ───────────────────────

document.getElementById("start-walk").addEventListener("click", () => {
    if (isRunLive() || workoutInTheWay()) return;
    nextStart.activity = "walk";
    startRun();
});
document.getElementById("open-gym").addEventListener("click", () => Gym.open());
