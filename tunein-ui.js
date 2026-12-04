// tunein-ui.js — How you feel today (Tired / Normal / Fresh: on the Run tab,
// on the Tune-In card, and saved with each run), and the Tune-In run card on
// the Courses tab. A Tune-In run isn't a course: it's one run, planned from
// your recent runs every time you open it (TuneInPlanner in coach.js), either
// a little quicker (Faster) or a little further at your pace (Further). Both
// can be adjusted for the day.

const TUNE_IN_ID = "tune-in";
const FEELS = { tired: "😮‍💨 Tired", normal: "🙂 Normal", fresh: "⚡ Fresh" };

// How you feel today: { feel: what you picked today or null, suggested: from your watch or null, why }
function todayFeel() {
    let picked = null;
    try {
        const saved = JSON.parse(localStorage.getItem("todayFeel") || "null");
        if (saved && saved.date === new Date().toDateString()) picked = saved.feel;
    } catch (e) { /* storage unavailable */ }
    const r = Enrich.readiness();
    return { feel: picked, suggested: r && r.feel, why: r && r.why };
}

function setTodayFeel(feel) {
    try { localStorage.setItem("todayFeel", JSON.stringify({ date: new Date().toDateString(), feel })); } catch (e) { /* storage unavailable */ }
    renderFeelPicker();
    // Tired turns today's hard session into an easy one
    if (typeof Today !== "undefined") Today.render();
}

// The Tired / Normal / Fresh chips; tap the chosen one again to clear it
function feelButtonsHtml() {
    const f = todayFeel();
    const current = f.feel || f.suggested;
    return Object.keys(FEELS).map(k =>
        `<button class="feel-btn${k === current ? " active" : ""}${!f.feel && k === f.suggested ? " suggested" : ""}" data-feel="${k}">${FEELS[k]}</button>`).join("");
}

function bindFeelButtons(container, after) {
    container.querySelectorAll(".feel-btn").forEach(b => b.addEventListener("click", () => {
        setTodayFeel(todayFeel().feel === b.dataset.feel ? null : b.dataset.feel);
        if (after) after();
    }));
}

function renderFeelPicker() {
    const el = document.getElementById("home-feel");
    if (!el) return;
    const f = todayFeel();
    el.innerHTML = `<div class="home-feel-q">How do you feel today?</div>
        <div class="tunein-feel">${feelButtonsHtml()}</div>
        ${!f.feel && f.suggested ? `<div class="home-feel-why">Suggested from your watch: ${escapeHtml(f.why || "")}</div>` : ""}`;
    bindFeelButtons(el);
}

function tuneInDuration(sec) {
    return sec >= 60 && sec % 60 === 0 ? `${sec / 60} min` : sec > 60 ? formatTime(sec) : `${sec} s`;
}

// Today's weather for the plan, fetched once the card is shown (Enrich caches it)
let tuneInWeather = null;

// ─── What you chose: the mode, Further's pace nudge, and today's adjustments ──
// The mode and the nudge stay until you change them; adjustments last today only.

const TUNE_MODE_KEY = "tuneInMode", NUDGE_KEY = "tuneInNudge", ADJUST_KEY = "tuneInAdjust";
let tuneAdjustOpen = false;

function loadSetting(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
}

function saveSetting(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
}

function tuneMode() {
    return loadSetting(TUNE_MODE_KEY, "faster") === "further" ? "further" : "faster";
}

// { warmupS, mainS | mainM, cooldownS } you chose for today in `mode`, or null
function todaysAdjust(mode) {
    const saved = loadSetting(ADJUST_KEY, null);
    return saved && saved.date === new Date().toDateString() ? saved[mode] || null : null;
}

function setTodaysAdjust(mode, values) {
    const saved = loadSetting(ADJUST_KEY, null);
    const today = saved && saved.date === new Date().toDateString() ? saved : { date: new Date().toDateString() };
    today[mode] = values || undefined;
    saveSetting(ADJUST_KEY, today);
}

// ─── The card ────────────────────────────────────────────────────────────────

function renderTuneInCard() {
    const el = document.getElementById("tunein-card");
    Enrich.todayWeather().then(w => {
        const changed = JSON.stringify(w) !== JSON.stringify(tuneInWeather);
        tuneInWeather = w;
        if (changed && w) renderTuneInCard();
    });
    getAllRuns().then(runs => {
        const f = todayFeel();
        const feel = f.feel || f.suggested || "normal";
        const mode = tuneMode();
        const adjust = todaysAdjust(mode);
        const plan = mode === "further"
            ? TuneInPlanner.further(runs, Date.now(), { feel, weather: tuneInWeather, nudge: loadSetting(NUDGE_KEY, 0), adjust })
            : TuneInPlanner.plan(runs, Date.now(), feel, tuneInWeather, adjust);
        const head = `<div class="cc-header"><span class="cc-icon">🎚️</span><span class="cc-name">Tune-In Run</span></div>`;
        if (!plan.ready) {
            el.innerHTML = `<div class="tunein-card">${head}
                <p class="cc-desc">Learns your usual pace from your runs, then plans a run just outside your comfort zone: a little quicker, or a little further.</p>
                <div class="progress-bar"><div class="progress-fill" style="width:${Math.round(plan.have / plan.need * 100)}%"></div></div>
                <p class="tunein-why">Learning: ${plan.have} of ${plan.need} runs (1.5 km or more, last 4 months). Any run counts.</p>
            </div>`;
            return;
        }
        const i = plan.info, sess = plan.session;
        const modes = `<div class="tunein-modes" role="group" aria-label="Tune-In kind">
            <button class="tunein-mode${mode === "faster" ? " active" : ""}" data-mode="faster">Faster</button>
            <button class="tunein-mode${mode === "further" ? " active" : ""}" data-mode="further">Further</button></div>`;
        const common = `
            <div class="tunein-feel" role="group" aria-label="How do you feel today?">${feelButtonsHtml()}</div>
            ${!f.feel && f.suggested ? `<p class="tunein-why">Suggested from your watch: ${escapeHtml(f.why || "")}.</p>` : ""}
            ${i.heat > 0.005 ? `<p class="tunein-why">🌡️ ${Math.round(i.weather.feelsC ?? i.weather.tempC)}°C feels-like right now: pace ${Math.round(i.heat * 100)}% easier for the heat.</p>` : ""}
            ${i.hillFactor > 1.02 ? `<p class="tunein-why">⛰️ Your usual routes are hilly; paces are set for them.</p>` : ""}`;
        const body = mode === "further" ? furtherCardHtml(i) + common : fasterCardHtml(i, sess) + common;
        el.innerHTML = `<div class="tunein-card ready">${head}${modes}${body}
            ${adjustHtml(mode, i)}
            ${i.spike ? `<p class="tunein-warn">⚠️ About ${i.estKm.toFixed(1)} km in all: more than 10% past your longest run of the last 30 days (${i.longestKm.toFixed(1)} km). In a study of 5,200 runners, single runs that jumped like that came with more injuries.</p>` : ""}
            <details class="tunein-plan"><summary>See the plan</summary>
                <ol>${sess.segments.map(x => `<li><span class="sc-segment seg-${x.type}">${x.label}</span>
                    <span>${tuneInDuration(Math.round(x.duration * 60))}</span>
                    <span>${x.pace == null ? "walk or jog" : x.role === "warmup" || x.role === "recover" ? `easy, ~${formatPace(x.pace)}` : formatPace(x.pace)}</span></li>`).join("")}</ol>
            </details>
            <button class="up-next-start" id="tunein-start"><span class="material-icons">play_arrow</span> Start ${mode === "further" ? "Further" : "Tune-In"} run</button>
        </div>`;
        bindTuneInCard(el, mode, i, sess);
    });
}

function fasterCardHtml(i, sess) {
    if (i.reps) return intervalsCardHtml(i);
    const pct = Math.round((i.usualPace / i.targetPace - 1) * 100);
    let last = "";
    if (i.last && i.last.pace) {
        const how = i.last.longer && (!i.last.finished || i.last.ratio > 1.04) ? "you'd made it longer, so the step stays"
            : !i.last.finished || i.last.ratio > 1.04 ? "a tough one, so today eases off a little"
            : i.last.ratio <= 1.01 ? "you hit it, so today steps up" : "close, so today holds steady";
        last = ` Last Tune-In: ${formatPace(i.last.pace)} vs ${formatPace(i.last.target)}, ${how}.`;
    }
    return `
        <div class="tunein-target"><b>${formatPace(i.targetPace)}</b> /km<small>average for the ${i.mainMin}-min main set</small></div>
        <p class="tunein-why">Your usual pace is ${formatPace(i.usualPace)} /km (last ${i.runsUsed} runs). Today: ${pct > 0 ? `${pct}% quicker` : pct < 0 ? `${-pct}% easier${i.eased ? "" : ", as you're tired"}` : "your usual average"}${i.capped && i.feel !== "tired" ? `, held at ${i.fromCurve ? `the quickest you've run for ${i.mainMin} min (${formatPace(i.capPace)})` : "your 5K fitness"}${i.feel === "fresh" ? " (fresh can't go past it)" : ""}` : ""}.${last}</p>
        ${i.eased ? `<p class="tunein-why">Longer main set than planned (${Math.round(i.plannedMainS / 60)} min): target eased ${((i.eased - 1) * 100).toFixed(1)}% for it.</p>` : ""}
        <p class="tunein-why"><b>${escapeHtml(sess.title.replace("Tune-In: ", ""))}</b>: ${i.about}. ${i.totalMin} min with warm-up and cool-down.</p>`;
}

// Intervals: the reps' pace is your 5K pace, not a step on your usual
function intervalsCardHtml(i) {
    const pct = Math.round((i.usualPace / i.targetPace - 1) * 100);
    return `
        <div class="tunein-target"><b>${formatPace(i.targetPace)}</b> /km<small>${i.reps.n} × ${i.reps.repS / 60} min, easy jogs between</small></div>
        <p class="tunein-why">${i.fromCurve ? "The quickest you've run for that long, from your best stretches" : "Your 5K pace today"}${i.feel === "tired" ? ", 3% easier as you're tired" : ""}: ${pct}% quicker than your usual ${formatPace(i.usualPace)} /km. Harder than any other Tune-In, but short.</p>
        <p class="tunein-why"><b>Intervals</b>: ${i.about}. Four-minute reps near 5K pace are the best-studied way to get quicker. ${i.totalMin} min with warm-up and cool-down.</p>`;
}

function furtherCardHtml(i) {
    const km = (m) => (Math.round(m / 100) / 10).toFixed(1);
    const l = i.last;
    const lastText = l && l.pace ? `Last time: ${km(l.metres)} of ${km(l.targetM)} km at ${formatPace(l.pace)} /km` : "Last time ended early";
    const why = {
        first: "First Further run: about your usual distance, at your usual pace.",
        held: `${lastText}, held to the end, so today goes about 6% further.`,
        repeat: `${lastText}${l && l.finished ? ", but it faded" : ""}, so today is the same distance again.`,
        shrink: "The last two faded, so today is 10% shorter to build back up.",
        longer: "Last time you went past the plan by choice; today picks up from the plan.",
        shorter: "Last time was shortened by choice, so today holds the distance.",
        tired: "You're tired, so today holds the distance instead of growing.",
    }[i.why] || "";
    const nudge = i.nudge ? ` (usual ${i.nudge > 0 ? "+" : "−"} ${Math.abs(i.nudge)} s)` : " (your usual)";
    return `
        <div class="tunein-target"><b>${km(i.targetM)}</b> km<small>at ${formatPace(i.anchorPace)} /km, then the cool-down</small></div>
        <div class="tunein-pace">
            <button class="tunein-nudge" data-by="-5" aria-label="5 seconds quicker">−5 s</button>
            <span>Pace <b>${formatPace(i.anchorPace)}</b> /km${nudge}</span>
            <button class="tunein-nudge" data-by="5" aria-label="5 seconds easier">+5 s</button>
        </div>
        <p class="tunein-why">${why}${i.capped ? ` Held to 10% past your longest run of the last 30 days (${i.longestKm.toFixed(1)} km).` : ""} ${i.totalMin} min with warm-up and cool-down.</p>
        ${i.easyFrom && i.anchorPace < i.easyFrom - 2 ? `<p class="tunein-why">This pace is quicker than easy running for you (easy starts around ${formatPace(i.easyFrom)} /km), so going further at it is real work: small steps.</p>` : ""}`;
}

// "Adjust today": warm-up, main set (minutes, or km for Further) and cool-down, for today only
function adjustHtml(mode, i) {
    const row = (key, label, value, by) => `<div class="tunein-step"><span>${label}</span>
        <button data-adj="${key}" data-by="${-by}" aria-label="Less ${label.toLowerCase()}">−</button><b>${value}</b>
        <button data-adj="${key}" data-by="${by}" aria-label="More ${label.toLowerCase()}">+</button></div>`;
    const main = mode === "further"
        ? row("mainM", "Main stretch", `${(i.targetM / 1000).toFixed(1)} km`, 500)
        : row("mainS", "Main set", `${Math.round(i.mainS / 60)} min`, 300);
    return `<details class="tunein-adjust"${tuneAdjustOpen ? " open" : ""}><summary>Adjust today${i.adjusted ? " · changed" : ""}</summary>
        ${row("warmupS", "Warm-up", `${Math.round(i.warmupS / 60)} min`, 60)}
        ${main}
        ${row("cooldownS", "Cool-down", `${Math.round(i.cooldownS / 60)} min`, 60)}
        <p class="tunein-why">Total ${i.totalMin} min · about ${i.estKm.toFixed(1)} km. Just for today: tomorrow the app plans it again.</p>
        ${i.adjusted ? `<button class="link-btn tunein-reset">Back to the app's plan</button>` : ""}
    </details>`;
}

function bindTuneInCard(el, mode, i, sess) {
    bindFeelButtons(el, renderTuneInCard);
    el.querySelectorAll(".tunein-mode").forEach(b => b.addEventListener("click", () => {
        saveSetting(TUNE_MODE_KEY, b.dataset.mode);
        renderTuneInCard();
    }));
    el.querySelectorAll(".tunein-nudge").forEach(b => b.addEventListener("click", () => {
        saveSetting(NUDGE_KEY, Math.max(-60, Math.min(60, loadSetting(NUDGE_KEY, 0) + Number(b.dataset.by))));
        renderTuneInCard();
    }));
    const details = el.querySelector(".tunein-adjust");
    details.addEventListener("toggle", () => { tuneAdjustOpen = details.open; });
    // Each change starts from what the card shows now, so the others stay as they are
    el.querySelectorAll("[data-adj]").forEach(b => b.addEventListener("click", () => {
        const now = { warmupS: i.warmupS, cooldownS: i.cooldownS };
        if (mode === "further") now.mainM = i.targetM; else now.mainS = i.mainS;
        now[b.dataset.adj] += Number(b.dataset.by);
        setTodaysAdjust(mode, now);
        renderTuneInCard();
    }));
    const reset = el.querySelector(".tunein-reset");
    if (reset) reset.addEventListener("click", () => { setTodaysAdjust(mode, null); renderTuneInCard(); });
    document.getElementById("tunein-start").addEventListener("click", () => startGuidedSession(sess, TUNE_IN_ID, null, null));
}
