// courses-ui.js — The Courses tab: the course cards, a course's sessions week
// by week with what's up next, enrolling, ticking sessions off, and the banner
// for the course you're on. Starting a session hands over to run-tracker.js.

let selectedCourseId = null;
let selectedLevel = "beginner";

function renderCourseGrid() {
    const grid = document.getElementById("course-grid");
    grid.innerHTML = "";
    COURSES.forEach(course => {
        const card = document.createElement("div");
        card.className = "course-card";
        card.innerHTML = `
            <div class="cc-header">
                <span class="cc-icon">${course.icon}</span>
                <span class="cc-name">${course.name}</span>
            </div>
            <p class="cc-desc">${course.shortDescription}</p>`;
        card.addEventListener("click", () => openCourseDetail(course.id));
        grid.appendChild(card);
    });
}

function openCourseDetail(courseId, level = "beginner") {
    selectedCourseId = courseId;
    selectedLevel = level;
    const course = COURSES.find(c => c.id === courseId);
    if (!course) return;

    // Android's Back button walks the page's history
    try { if (!(history.state && history.state.courseDetail)) history.pushState({ courseDetail: true }, ""); } catch (e) { /* not allowed here */ }
    document.getElementById("course-grid").style.display = "none";
    document.getElementById("active-course-banner").style.display = "none";
    document.getElementById("tunein-card").style.display = "none";
    document.getElementById("home-today").style.display = "none";
    document.getElementById("course-detail").style.display = "block";

    document.getElementById("cd-icon").textContent = course.icon;
    document.getElementById("cd-name").textContent = course.name;
    document.getElementById("cd-description").textContent = course.description;

    document.querySelectorAll(".level-btn").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.level === level);
    });

    updateLevelView();
}

function updateLevelView() {
    const course = COURSES.find(c => c.id === selectedCourseId);
    if (!course) return;
    const level = course.levels[selectedLevel];

    document.getElementById("cd-level-desc").textContent = level.description;
    document.getElementById("cd-level-info").textContent = `${level.duration} weeks · ${level.sessionsPerWeek} sessions/week · ${level.sessions.length} total sessions`;

    getCourseProgress(selectedCourseId).then(progress => {
        const startBtn = document.getElementById("start-course");
        startBtn.style.display = "";
        const active = progress && progress.status === "active";
        if (active && progress.level === selectedLevel) {
            // The "Up next" card takes over
            startBtn.style.display = "none";
        } else if (active) {
            startBtn.textContent = `Already enrolled at ${progress.level}`;
            startBtn.disabled = true;
        } else {
            startBtn.textContent = progress && progress.level === selectedLevel ? "Start again" : "Start Course";
            startBtn.disabled = false;
        }
        renderSessionList(course, selectedLevel, progress);
    });
}

function sessionMinutes(sess) {
    return Math.round((sess.segments || []).reduce((sum, seg) => sum + seg.duration, 0));
}

// The first session not done yet, or -1 when the course is finished.
function nextSessionIndex(level, progress) {
    const done = new Set((progress ? progress.completedSessions : []).map(s => s.sessionIndex));
    return level.sessions.findIndex((_, i) => !done.has(i));
}

// A card with one big button to start a session.
function upNextHtml(course, levelKey, idx) {
    const sess = course.levels[levelKey].sessions[idx];
    return `
        <div class="up-next-card">
            <div class="up-next-label">Up next · Week ${sess.week}, day ${sess.day}</div>
            <div class="up-next-title">${sess.title}</div>
            <div class="up-next-meta">${sessionMinutes(sess)} min · ${sess.description}</div>
            <button class="up-next-start guided-run-btn" data-idx="${idx}" data-course="${course.id}" data-level="${levelKey}">
                <span class="material-icons">play_arrow</span> Start guided run
            </button>
        </div>`;
}

function bindGuidedButtons(container) {
    container.querySelectorAll(".guided-run-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            startGuidedRun(btn.dataset.course, btn.dataset.level, parseInt(btn.dataset.idx));
        });
    });
}

function renderSessionList(course, levelKey, progress) {
    const level = course.levels[levelKey];
    const container = document.getElementById("session-list");
    container.innerHTML = "";
    // Fun Run: one you can't see coming, outside the course's own order
    if (course.id === "fun-run") {
        const box = document.createElement("div");
        box.className = "up-next-card fun-surprise";
        box.innerHTML = `<div class="up-next-title">🎲 Surprise me</div>
            <div class="up-next-meta">A random Fun Run at this level. You won't know what's coming until it happens. It doesn't count as a session of the course.</div>
            <button class="up-next-start" id="fun-surprise"><span class="material-icons">casino</span> Start a mystery run</button>`;
        container.appendChild(box);
        box.querySelector("#fun-surprise").addEventListener("click", () => startGuidedSession(mysteryFunRun(levelKey), "fun-mystery", null, null));
    }

    const enrolled = progress && progress.level === levelKey;
    const completedIndices = enrolled
        ? new Set(progress.completedSessions.map(s => s.sessionIndex))
        : new Set();
    const next = enrolled ? nextSessionIndex(level, progress) : -1;

    const upNext = document.getElementById("up-next");
    upNext.innerHTML = next >= 0 ? upNextHtml(course, levelKey, next)
        : enrolled ? '<div class="up-next-card done">🎉 Course complete!</div>' : "";
    bindGuidedButtons(upNext);

    // One collapsible block per week; the week you're on (or week 1) starts open
    const openWeek = next >= 0 ? level.sessions[next].week : 1;
    const weeks = new Map();
    level.sessions.forEach((sess, idx) => {
        if (!weeks.has(sess.week)) weeks.set(sess.week, []);
        weeks.get(sess.week).push(idx);
    });

    weeks.forEach((indices, week) => {
        const doneCount = indices.filter(i => completedIndices.has(i)).length;
        const block = document.createElement("details");
        block.className = "session-week";
        block.open = week === openWeek;
        block.innerHTML = `<summary class="session-week-header">
            <span>Week ${week}</span>
            <span class="week-progress">${doneCount === indices.length ? "✓ done" : enrolled ? `${doneCount}/${indices.length}` : `${indices.length} sessions`}</span>
        </summary>`;

        indices.forEach(idx => {
            const sess = level.sessions[idx];
            const isCompleted = completedIndices.has(idx);
            const card = document.createElement("div");
            card.className = `session-card type-${sess.type}${isCompleted ? " completed" : ""}${idx === next ? " is-next" : ""}`;

            let segmentsHtml = "";
            if (sess.segments && sess.segments.length > 0) {
                // Fun Runs have dozens of segments: show the games, not every easy stretch
                const shown = sess.type === "fun" ? sess.segments.filter(s => s.label !== "Easy cruise") : sess.segments;
                segmentsHtml = '<div class="sc-segments">' +
                    shown.map(s => {
                        const durStr = RunAnalysis.segmentMetres(s) || (s.duration >= 1
                            ? `${Math.round(s.duration)} min`
                            : `${Math.round(s.duration * 60)}s`);
                        return `<span class="sc-segment seg-${s.type}">${s.label || s.type} ${durStr}</span>`;
                    }).join("") + "</div>";
            }

            let actionHtml = "";
            if (isCompleted) {
                actionHtml = '<span class="completed-badge">✓ Done</span>';
            } else {
                actionHtml = `<button class="guided-run-btn" data-idx="${idx}" data-course="${course.id}" data-level="${levelKey}">▶ Guided Run</button>`;
                if (enrolled) {
                    actionHtml += ` <button class="mark-complete-btn" data-idx="${idx}">Mark Complete</button>`;
                }
            }

            card.innerHTML = `
                <div class="sc-header">
                    <span class="sc-title">Day ${sess.day}: ${sess.title}</span>
                    <span class="sc-type">${sessionMinutes(sess)} min · ${sess.type}</span>
                </div>
                <p class="sc-desc">${sess.description}</p>
                ${segmentsHtml}
                ${actionHtml}`;
            block.appendChild(card);
        });
        container.appendChild(block);
    });

    container.querySelectorAll(".mark-complete-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            markSessionComplete(parseInt(btn.dataset.idx));
        });
    });
    bindGuidedButtons(container);
}

function markSessionComplete(sessionIndex) {
    completeCourseSession(selectedCourseId, selectedLevel, sessionIndex).then(() => { updateLevelView(); CloudSync.soon(); });
}

// Ticks a session off (once); the last one finishes the course. Nothing when
// you're on that course at another level.
function completeCourseSession(courseId, level, sessionIndex) {
    return getCourseProgress(courseId).then(progress => {
        if (!progress || progress.level !== level) return;
        if (progress.completedSessions.find(s => s.sessionIndex === sessionIndex)) return;
        progress.completedSessions.push({ sessionIndex, date: Date.now() });
        const course = COURSES.find(c => c.id === courseId);
        const total = course.levels[progress.level].sessions.length;
        if (progress.completedSessions.length >= total) progress.status = "completed";
        return saveRecord(progress);
    });
}

// A session of a course, started from its card
function startGuidedRun(courseId, levelKey, sessionIndex) {
    const course = COURSES.find(c => c.id === courseId);
    if (!course) return;
    startGuidedSession(course.levels[levelKey].sessions[sessionIndex], courseId, levelKey, sessionIndex);
}

function closeCourseDetail() {
    document.getElementById("course-detail").style.display = "none";
    document.getElementById("course-grid").style.display = "grid";
    refreshActiveBanner();
    document.getElementById("tunein-card").style.display = "";
    document.getElementById("home-today").style.display = "";
    renderTuneInCard();
}

document.getElementById("back-to-courses").addEventListener("click", () => {
    if (history.state && history.state.courseDetail) history.back();
    else closeCourseDetail();
});

window.addEventListener("popstate", () => {
    // Only at the bottom of the history: other screens stack on top of this one
    if (!history.state && document.getElementById("course-detail").style.display === "block") closeCourseDetail();
});

document.querySelectorAll(".level-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        selectedLevel = btn.dataset.level;
        document.querySelectorAll(".level-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        updateLevelView();
    });
});

document.getElementById("start-course").addEventListener("click", () => {
    getCourseProgress(selectedCourseId).then(existing => {
        if (existing && existing.status === "active" && existing.level === selectedLevel) {
            // Already enrolled — just scroll to sessions
            document.getElementById("session-list").scrollIntoView({ behavior: "smooth" });
            return;
        }
        const progressData = {
            progressId: `${selectedCourseId}-${selectedLevel}-${Date.now()}`,
            courseId: selectedCourseId,
            level: selectedLevel,
            startDate: Date.now(),
            completedSessions: [],
            status: "active"
        };
        saveRecord(progressData).then(() => {
            CloudSync.soon();
            updateLevelView();
        });
    });
});

// ─── Active Course Banner ──────────────────────────────────────────────────────

function refreshActiveBanner() {
    getActiveCourses().then(active => {
        const banner = document.getElementById("active-course-banner");
        // Not on top of a course you have open (coming back to the tab)
        if (active.length === 0 || document.getElementById("course-detail").style.display === "block") {
            banner.style.display = "none";
            return;
        }
        const prog = active[0];
        const course = COURSES.find(c => c.id === prog.courseId);
        if (!course) { banner.style.display = "none"; return; }
        const level = course.levels[prog.level];
        const total = level.sessions.length;
        const done = prog.completedSessions.length;
        const pct = Math.round((done / total) * 100);

        document.getElementById("acb-icon").textContent = course.icon;
        document.getElementById("acb-name").textContent = course.name;
        document.getElementById("acb-level").textContent = prog.level;
        document.getElementById("acb-progress").style.width = pct + "%";
        document.getElementById("acb-detail").textContent = `${done}/${total} sessions · Week ${Math.ceil((done + 1) / level.sessionsPerWeek)} of ${level.duration}`;
        const next = nextSessionIndex(level, prog);
        const nextEl = document.getElementById("acb-next");
        nextEl.innerHTML = next >= 0 ? upNextHtml(course, prog.level, next) : "";
        bindGuidedButtons(nextEl);
        banner.style.display = "block";
    });
}

document.getElementById("acb-view").addEventListener("click", () => {
    getActiveCourses().then(active => {
        if (active.length > 0) {
            openCourseDetail(active[0].courseId, active[0].level);
        }
    });
});

document.getElementById("acb-abandon").addEventListener("click", () => {
    if (!confirm("Abandon this course? Progress will be lost.")) return;
    getActiveCourses().then(active => {
        if (active.length > 0) {
            active[0].status = "abandoned";
            saveRecord(active[0]).then(() => { CloudSync.soon(); refreshActiveBanner(); });
        }
    });
});
