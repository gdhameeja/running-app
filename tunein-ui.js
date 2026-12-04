// tunein-ui.js — How you feel today (Tired / Normal / Fresh: on the Run tab,
// on the Tune-In card, and saved with each run), and the Tune-In run card on
// the Courses tab. A Tune-In run isn't a course: it's one run, planned from
// your recent runs every time you open it (TuneInPlanner in coach.js).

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

function renderTuneInCard() {
    const el = document.getElementById("tunein-card");
    Enrich.todayWeather().then(w => {
        const changed = JSON.stringify(w) !== JSON.stringify(tuneInWeather);
        tuneInWeather = w;
        if (changed && w) renderTuneInCard();
    });
    getAllRuns().then(runs => {
        const f = todayFeel();
        const plan = TuneInPlanner.plan(runs, Date.now(), f.feel || f.suggested || "normal", tuneInWeather);
        const head = `<div class="cc-header"><span class="cc-icon">🎚️</span><span class="cc-name">Tune-In Run</span></div>`;
        if (!plan.ready) {
            el.innerHTML = `<div class="tunein-card">${head}
                <p class="cc-desc">Learns your usual pace from your runs, then plans intervals that average just a little quicker: right outside your comfort zone.</p>
                <div class="progress-bar"><div class="progress-fill" style="width:${Math.round(plan.have / plan.need * 100)}%"></div></div>
                <p class="tunein-why">Learning: ${plan.have} of ${plan.need} runs (1.5 km or more, last 4 months). Any run counts.</p>
            </div>`;
            return;
        }
        const i = plan.info, sess = plan.session;
        const pct = Math.round((i.usualPace / i.targetPace - 1) * 100);
        let last = "";
        if (i.last && i.last.pace) {
            const how = !i.last.finished || i.last.ratio > 1.04 ? "a tough one, so today eases off a little"
                : i.last.ratio <= 1.01 ? "you hit it, so today steps up" : "close, so today holds steady";
            last = ` Last Tune-In: ${formatPace(i.last.pace)} vs ${formatPace(i.last.target)}, ${how}.`;
        }
        el.innerHTML = `<div class="tunein-card ready">${head}
            <div class="tunein-target"><b>${formatPace(i.targetPace)}</b> /km<small>average for the ${i.mainMin}-min main set</small></div>
            <p class="tunein-why">Your usual pace is ${formatPace(i.usualPace)} /km (last ${i.runsUsed} runs). Today: ${pct > 0 ? `${pct}% quicker` : pct < 0 ? `${-pct}% easier, as you're tired` : "your usual average"}${i.capped && i.feel !== "tired" ? `, held back by your 5K fitness${i.feel === "fresh" ? " (fresh can't go past it)" : ""}` : ""}.${last}</p>
            <div class="tunein-feel" role="group" aria-label="How do you feel today?">${feelButtonsHtml()}</div>
            ${!f.feel && f.suggested ? `<p class="tunein-why">Suggested from your watch: ${escapeHtml(f.why || "")}.</p>` : ""}
            ${i.heat > 0.005 ? `<p class="tunein-why">🌡️ ${Math.round(i.weather.feelsC ?? i.weather.tempC)}°C feels-like right now: target ${Math.round(i.heat * 100)}% easier for the heat.</p>` : ""}
            ${i.hillFactor > 1.02 ? `<p class="tunein-why">⛰️ Your usual routes are hilly; paces are set for them.</p>` : ""}
            <p class="tunein-why"><b>${escapeHtml(sess.title.replace("Tune-In: ", ""))}</b>: ${i.about}. ${i.totalMin} min with warm-up and cool-down.</p>
            <details class="tunein-plan"><summary>See the plan</summary>
                <ol>${sess.segments.map(x => `<li><span class="sc-segment seg-${x.type}">${x.label}</span>
                    <span>${tuneInDuration(Math.round(x.duration * 60))}</span>
                    <span>${x.pace == null ? "walk or jog" : x.role === "warmup" || x.role === "recover" ? `easy, ~${formatPace(x.pace)}` : formatPace(x.pace)}</span></li>`).join("")}</ol>
            </details>
            <button class="up-next-start" id="tunein-start"><span class="material-icons">play_arrow</span> Start Tune-In run</button>
        </div>`;
        bindFeelButtons(el, renderTuneInCard);
        document.getElementById("tunein-start").addEventListener("click", () => startGuidedSession(sess, TUNE_IN_ID, null, null));
    });
}
