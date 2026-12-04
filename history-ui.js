// history-ui.js — Your sessions as cards: the History tab (filtered by kind,
// a page at a time) and the few most recent under Start on the Run tab.

const HISTORY_PAGE = 20;
const HISTORY_KINDS = { all: "All", run: "Runs", walk: "Walks", strength: "Gym" };
let historyShown = HISTORY_PAGE;
let historyKind = "all";

function runCardHtml(run) {
    if (run.activity === "strength") {
        const sets = (run.exercises || []).reduce((n, e) => n + e.sets.length, 0);
        const count = (run.exercises || []).length;
        return `
        <button class="run-card" data-id="${run.runId}">
            <div class="run-card-top">
                <span class="run-card-date">${formatRunDate(run.startTime)}</span>
                <span class="run-card-tag">${escapeHtml(run.title || "Gym")}</span>
            </div>
            <div class="run-card-stats">
                <span><b>${count}</b> exercise${count === 1 ? "" : "s"}</span>
                <span><b>${sets}</b> set${sets === 1 ? "" : "s"}</span>
                ${StrengthPlanner.volume(run) > 0 ? `<span><b>${Math.round(StrengthPlanner.volume(run)).toLocaleString()}</b> kg</span>`
                    : StrengthPlanner.totalReps(run) > 0 ? `<span><b>${StrengthPlanner.totalReps(run).toLocaleString()}</b> reps</span>`
                    : `<span><b>${StrengthPlanner.totalHeld(run)}</b> s held</span>`}
            </div>
        </button>`;
    }
    const tag = run.activity === "walk" ? "Walk" : run.guided ? run.guided.title : run.ghost ? `vs ${run.ghost.label || "ghost"}` : "";
    return `
        <button class="run-card" data-id="${run.runId}" ${run.endTime ? "" : "disabled"}>
            <div class="run-card-top">
                <span class="run-card-date">${formatRunDate(run.startTime)}</span>
                ${tag ? `<span class="run-card-tag">${escapeHtml(tag)}</span>` : ""}
                ${run.endTime ? "" : '<span class="run-card-tag warn">unfinished</span>'}
            </div>
            <div class="run-card-stats">
                <span><b>${(run.distance / 1000).toFixed(2)}</b> km</span>
                <span><b>${formatDuration(run.time || 0)}</b></span>
                <span><b>${run.distance > 0 && run.pace ? formatPace(run.pace) : "--:--"}</b> /km</span>
            </div>
        </button>`;
}

function bindRunCards(container) {
    container.querySelectorAll(".run-card").forEach(b =>
        b.addEventListener("click", () => openRunDetail(Number(b.dataset.id))));
}

function renderHistory() {
    const el = document.getElementById("history-list");
    loadAllRuns().then(all => {
        // The run in progress lives in the run bar, not here
        const everything = all.filter(r => !(isRunLive() && r.runId === currentRun.id));
        renderHistoryKinds(everything);
        const runs = historyKind === "all" ? everything : everything.filter(r => (r.activity || "run") === historyKind);
        if (!runs.length) {
            el.innerHTML = '<p class="empty-note">No runs yet. Your runs will show up here.</p>';
            return;
        }
        el.innerHTML = runs.slice(0, historyShown).map(runCardHtml).join("") +
            (runs.length > historyShown ? '<button class="btn-small history-more">Show more</button>' : "");
        bindRunCards(el);
        const more = el.querySelector(".history-more");
        if (more) more.addEventListener("click", () => { historyShown += HISTORY_PAGE; renderHistory(); });
    });
}

// All / Runs / Walks / Gym, once there's more than one kind to choose from
function renderHistoryKinds(runs) {
    const el = document.getElementById("history-kinds");
    const kinds = new Set(runs.map(r => r.activity || "run"));
    if (!kinds.has(historyKind)) historyKind = "all";
    el.innerHTML = kinds.size < 2 ? "" : Object.keys(HISTORY_KINDS).filter(k => k === "all" || kinds.has(k))
        .map(k => `<button class="feel-btn${k === historyKind ? " active" : ""}" data-kind="${k}">${HISTORY_KINDS[k]}</button>`).join("");
    el.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
        historyKind = b.dataset.kind;
        historyShown = HISTORY_PAGE;
        renderHistory();
    }));
}

// The week so far and the last few sessions, under the Start button
function renderHomeRecent() {
    const el = document.getElementById("home-recent");
    loadAllRuns().then(runs => {
        const done = runs.filter(r => r.endTime).slice(0, 3);
        if (!done.length) { el.innerHTML = ""; return; }
        const week = weekSoFar(runs);
        const count = (n, one) => `<b>${n}</b> ${one}${n === 1 ? "" : "s"}`;
        const parts = [
            week.runs && `<b>${week.runKm.toFixed(1)}</b> km run`,
            week.walks && `<b>${week.walkKm.toFixed(1)}</b> km walked`,
            week.workouts && count(week.workouts, "workout"),
        ].filter(Boolean);
        el.innerHTML = (parts.length ? `<p class="home-week">This week: ${parts.join(" · ")}</p>` : "") +
            `<div class="section-head"><h3>Recent</h3><button class="link-btn" id="home-all">See all</button></div>` +
            done.map(runCardHtml).join("");
        bindRunCards(el);
        document.getElementById("home-all").addEventListener("click", () => showTab("history"));
    });
}
