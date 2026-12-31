// run-detail.js — One run in depth: the route coloured by pace, km splits,
// stops, a replay against the ghost you raced, and (for course sessions) how
// each interval compared with what the session asked for.

const RunDetail = (() => {
    // Fast → slow, five steps
    const PACE_COLORS = ["#c62828", "#ef6c00", "#f9a825", "#7cb342", "#1e88e5"];
    const SPEEDS = [10, 30, 60, 120];

    let el = null, map = null, current = null, replay = null;

    function ensureElement() {
        if (el) return el;
        el = document.createElement("div");
        el.id = "run-detail";
        el.style.display = "none";
        document.body.appendChild(el);
        window.addEventListener("popstate", () => { if (current) close(true); });
        return el;
    }

    function open(runId) {
        ensureElement();
        return Promise.all([getRunById(runId), getAllRuns()]).then(([run, runs]) => {
            if (!run) { alert("That run no longer exists."); return; }
            if (current) close(true);
            current = run;
            try { history.pushState({ runDetail: runId }, ""); } catch (e) { /* not allowed here */ }
            render(run, runs.filter(r => r.endTime));
        });
    }

    function close(fromHistory) {
        if (!current) return;
        stopReplay();
        if (map) { map.remove(); map = null; }
        el.style.display = "none";
        el.innerHTML = "";
        current = null;
        document.body.classList.remove("rd-open");
        if (!fromHistory && history.state && history.state.runDetail) history.back();
    }

    // A gym session: what you lifted, no map
    function renderStrength(run, runs) {
        el.innerHTML = `
            <div class="rd-bar">
                <button class="rd-back" aria-label="Back"><span class="material-icons">arrow_back</span></button>
                <div class="rd-title">${escapeHtml(run.title || "Gym")} · ${formatRunDate(run.startTime)}</div>
            </div>
            <div class="rd-body">
                <div class="rd-stats">
                    <div><span>${formatDuration(run.time)}</span><small>time</small></div>
                    ${StrengthPlanner.volume(run) > 0 ? `<div><span>${Math.round(StrengthPlanner.volume(run)).toLocaleString()}</span><small>kg lifted</small></div>` : ""}
                    <div><span>${StrengthPlanner.totalReps(run).toLocaleString()}</span><small>reps</small></div>
                </div>
                ${rpeHtml(run)}
                ${strengthDetailHtml(run)}
                <h3>Fix this session</h3>
                <div id="rd-edit"><button class="btn-small btn-danger" id="rd-delete"><span class="material-icons">delete</span> Delete session</button></div>
            </div>`;
        el.style.display = "flex";
        document.body.classList.add("rd-open");
        bindRpe(el);
        el.querySelector(".rd-back").addEventListener("click", () => close(false));
        el.querySelector("#rd-delete").addEventListener("click", () => removeRun(run, runs));
    }

    function render(run, runs) {
        if (run.activity === "strength") return renderStrength(run, runs);
        const noun = run.activity === "walk" ? "walk" : "run";
        const series = RunAnalysis.seriesForRun(run);
        const hasTrack = !!(run.track && run.track.length > 1);
        const stops = hasTrack ? RunAnalysis.findStops(run.track) : [];
        const stoppedMs = stops.reduce((s, x) => s + x.durationMs, 0);
        const splits = RunAnalysis.kmSplits(series, run.distance, run.time * 1000);

        el.innerHTML = `
            <div class="rd-bar">
                <button class="rd-back" aria-label="Back"><span class="material-icons">arrow_back</span></button>
                <div class="rd-title">${new Date(run.startTime).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>
            </div>
            <div class="rd-body">
                <div class="rd-stats">
                    <div><span>${(run.distance / 1000).toFixed(2)}</span><small>km</small></div>
                    <div><span>${formatDuration(Math.round(run.time))}</span><small>time</small></div>
                    <div><span>${formatPace(run.pace)}</span><small>/km</small></div>
                    ${hasTrack ? `<div><span>${formatDuration(Math.round(stoppedMs / 1000))}</span><small>stopped</small></div>` : ""}
                </div>
                <div id="rd-tags"></div>
                <div id="rd-conditions">${conditionsHtml(run)}</div>
                ${run.distance >= 300 && !run.activity ? `<button class="rd-race"><span class="material-icons">directions_run</span> Race this run</button>` : ""}
                <div id="rd-map"></div>
                <div class="rd-legend" id="rd-legend"></div>
                <div class="rd-replay" id="rd-replay" style="display:none;">
                    <button class="rd-play" id="rd-play" aria-label="Play"><span class="material-icons">play_arrow</span></button>
                    <input type="range" id="rd-scrub" min="0" max="1000" value="0">
                    <select id="rd-speed">${SPEEDS.map(s => `<option value="${s}">${s}×</option>`).join("")}</select>
                    <div class="rd-readout" id="rd-readout"></div>
                </div>
                <div id="rd-guided"></div>
                <h3>Splits</h3>
                <div id="rd-splits"></div>
                ${hasTrack ? `<h3>Stops</h3><div id="rd-stops"></div>` : ""}
                ${hasTrack ? "" : `<p class="gr-note">Runs recorded before this version only have 100 m splits: no pace colours, stops or smooth replay.</p>`}
                <h3>Fix this ${noun}</h3>
                <div id="rd-edit">
                    ${hasTrack ? `<button class="btn-small" id="rd-trim"><span class="material-icons">content_cut</span> Trim the end</button>
                    <div id="rd-trim-box" style="display:none;">
                        <p class="gr-note">Forgot to stop, or got a lift home? Drag to where the ${noun} really ended. Everything after it is removed for good.</p>
                        <input type="range" id="rd-trim-at" min="0" max="1000" value="1000">
                        <div class="rd-readout" id="rd-trim-readout"></div>
                        <div class="sp-row"><button class="btn-small" id="rd-trim-save" disabled>Save</button><button class="btn-small" id="rd-trim-cancel">Cancel</button></div>
                    </div>` : ""}
                    ${hasTrack ? `<button class="btn-small" id="rd-gpx"><span class="material-icons">download</span> Export GPX</button>` : ""}
                    ${shoePickerHtml(run)}
                    <button class="btn-small btn-danger" id="rd-delete"><span class="material-icons">delete</span> Delete ${noun}</button>
                </div>
            </div>`;
        el.style.display = "flex";
        document.body.classList.add("rd-open");
        bindRpe(el);
        el.querySelector(".rd-back").addEventListener("click", () => close(false));
        const raceBtn = el.querySelector(".rd-race");
        if (raceBtn) raceBtn.addEventListener("click", () => raceRun(run));

        el.querySelector("#rd-delete").addEventListener("click", () => removeRun(run, runs));
        renderTags(run, runs);
        renderMap(run, stops);
        renderSplits(splits);
        if (hasTrack) renderStops(stops);
        if (run.guided) renderGuided(run, runs);
        setupReplay(run, series);
        if (hasTrack) setupTrim(run, series, runs);
        const gpx = el.querySelector("#rd-gpx");
        if (gpx) gpx.addEventListener("click", () => exportGpx(run));
        const shoe = el.querySelector("#rd-shoe");
        if (shoe) shoe.addEventListener("change", () => patchRun(run.runId, { shoe: shoe.value || undefined }).then(() => {
            CloudSync.soon();
            showToast("Saved.", 1200);
        }));
    }

    // Closing pops history, so anything that touches the run screen waits until
    // that's done, or the run screen's history entry would be popped instead.
    function closeThen(go) {
        const popping = history.state && history.state.runDetail;
        if (popping) window.addEventListener("popstate", () => setTimeout(go, 0), { once: true });
        close(false);
        if (!popping) go();
    }

    // Race this run's ghost.
    function raceRun(run) {
        const spec = { type: "run", runId: run.runId, targetM: Math.floor(run.distance / 10) * 10, label: `Run of ${shortDate(run.startTime)}` };
        closeThen(() => startGhostRaceMode(spec));
    }

    // ─── Shoes and GPX ───────────────────────────────────────────────────────

    function shoePickerHtml(run) {
        const list = Today.shoeList().filter(s => !s.retired || s.id === run.shoe);
        if (!list.length) return "";
        return `<label class="rd-shoe">👟 Shoes <select id="rd-shoe"><option value="">None</option>${list.map(s =>
            `<option value="${escapeHtml(s.id)}" ${s.id === run.shoe ? "selected" : ""}>${escapeHtml(s.name)}</option>`).join("")}</select></label>`;
    }

    // A GPX file in Downloads, for Strava, Garmin Connect or any other app (upload it there)
    function exportGpx(summary) {
        getRunById(summary.runId).then(run => {
            const text = RunAnalysis.toGpx(run);
            if (!text) throw new Error("this run has no GPS track");
            const name = `run-${new Date(run.startTime).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.gpx`;
            if (NativeTracker.available) {
                return NativeTracker.fileStart(name).then(() => NativeTracker.fileAppend(text)).then(() => NativeTracker.fileFinish())
                    .catch(err => NativeTracker.fileCancel().catch(() => {}).then(() => { throw err; }))
                    .then(where => showToast(`Saved to ${where}. Upload it to Strava from strava.com/upload/select.`, 6000));
            }
            const a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([text], { type: "application/gpx+xml" }));
            a.download = name;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        }).catch(err => alert("Couldn't export that run: " + (err && err.message || err)));
    }

    // ─── Fixing a bad run ────────────────────────────────────────────────────

    function refreshLists() {
        routeSignatureCache.delete(current && current.runId);
        renderHomeRecent();
        if (document.getElementById("tab-history").classList.contains("active")) renderHistory();
        CloudSync.soon();
    }

    function removeRun(run, runs) {
        const what = run.activity === "strength" ? "gym session" : `${(run.distance / 1000).toFixed(2)} km ${run.activity === "walk" ? "walk" : "run"}`;
        if (!confirm(`Delete this ${what}? It goes from your history, PBs and plans, on all your phones. This can't be undone.`)) return;
        // A route's name lives on its oldest run: hand it on
        const named = run.routeName && routeFor(findRoutes(runs), run.runId);
        const heir = named && named.route.ranked.entries.map(e => e.run).filter(r => r.runId !== run.runId)
            .sort((a, b) => a.startTime - b.startTime)[0];
        Promise.resolve(heir ? patchRun(heir.runId, { routeName: run.routeName }) : null)
            .then(() => deleteRun(run.runId))
            .then(() => closeThen(() => {
                if (summaryRunId === run.runId) closeRunScreen();
                refreshLists();
                showToast("Deleted.", 2000);
            }))
            .catch(err => alert("Couldn't delete that run: " + (err && err.message || err)));
    }

    function setupTrim(run, series, runs) {
        const box = document.getElementById("rd-trim-box");
        const slider = document.getElementById("rd-trim-at");
        const readout = document.getElementById("rd-trim-readout");
        const save = document.getElementById("rd-trim-save");
        const total = run.track[run.track.length - 1][0];
        let marker = null, keepMs = total;
        const update = () => {
            keepMs = Math.round(slider.value / 1000 * total);
            const d = RunAnalysis.distanceAtTime(series, keepMs);
            readout.textContent = `Keep ${(d / 1000).toFixed(2)} km · ${formatDuration(keepMs / 1000)}`;
            save.disabled = !RunAnalysis.trimRun(run, keepMs);
            const p = RunAnalysis.pointAtDistance(series, d);
            if (p && marker) marker.setLatLng(p);
        };
        const hide = () => {
            box.style.display = "none";
            document.getElementById("rd-trim").style.display = "";
            if (marker) { marker.remove(); marker = null; }
        };
        document.getElementById("rd-trim").addEventListener("click", e => {
            e.currentTarget.style.display = "none";
            box.style.display = "";
            slider.value = 1000;
            if (map) marker = L.circleMarker([run.track[0][2], run.track[0][3]], { radius: 9, color: "#fff", weight: 3, fillColor: "#212121", fillOpacity: 1 }).addTo(map);
            update();
        });
        slider.addEventListener("input", update);
        document.getElementById("rd-trim-cancel").addEventListener("click", hide);
        save.addEventListener("click", () => {
            const preview = RunAnalysis.trimRun(run, keepMs);
            if (!preview) return;
            const cut = ((run.distance - preview.distance) / 1000).toFixed(2);
            if (!confirm(`Remove the last ${cut} km? This can't be undone.`)) return;
            save.disabled = true;
            // From the stored run: an effort rating or note may have changed since this page opened
            let trimmed = null;
            getRunById(run.runId).then(fresh => {
                trimmed = fresh && RunAnalysis.trimRun(fresh, keepMs);
                if (!trimmed) throw new Error("that run has changed");
                return updateRun(trimmed);
            }).then(() => {
                refreshLists();
                Enrich.afterRun();
                // Redraw in place: the history entry stays as it is
                stopReplay();
                if (map) { map.remove(); map = null; }
                current = trimmed;
                render(trimmed, runs.map(r => r.runId === trimmed.runId ? trimmed : r));
                showToast("Trimmed.", 2000);
            }).catch(err => alert("Couldn't save that: " + (err && err.message || err)));
        });
    }

    // ─── Header tags: ghost, guided session, route rank ─────────────────────

    function renderTags(run, runs) {
        const tags = document.getElementById("rd-tags");
        const add = (html) => { const d = document.createElement("div"); d.className = "rd-tag"; d.innerHTML = html; tags.appendChild(d); };
        if (run.ghost) {
            buildGhost(run.ghost).then(g => {
                if (current !== run) return;
                const series = RunAnalysis.seriesForRun(run);
                const yourT = RunAnalysis.timeAtDistance(series, g.targetM);
                const ghostT = RunAnalysis.timeAtDistance(g.series, g.targetM);
                let result = "didn't finish";
                if (yourT != null && run.distance >= g.targetM) {
                    const d = Math.round((ghostT - yourT) / 1000);
                    result = d > 0 ? `won by ${formatTime(d)}` : d < 0 ? `lost by ${formatTime(-d)}` : "dead heat";
                }
                add(`👻 Raced <b>${escapeHtml(g.label)}</b>: ${result}`);
            }).catch(() => add(`👻 Raced ${escapeHtml(run.ghost.label || "a ghost")}`));
        }
        if (run.guided) add(`🏃 Course session: <b>${escapeHtml(run.guided.title)}</b>`);
        const r = routeFor(findRoutes(runs), run.runId);
        if (r) {
            const n = r.route.ranked.entries.length;
            add(r.rank === 1 ? `🥇 Fastest of ${n} on <b>${escapeHtml(r.route.name)}</b>`
                : `${ordinal(r.rank)} of ${n} on <b>${escapeHtml(r.route.name)}</b>`);
        }
    }

    // ─── Map ─────────────────────────────────────────────────────────────────

    function renderMap(run, stops) {
        map = L.map("rd-map", { zoomControl: true, attributionControl: true });
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap contributors",
        }).addTo(map);
        const legend = document.getElementById("rd-legend");
        let bounds = null;

        const segs = RunAnalysis.paceSegments(run.track);
        const paces = segs.filter(s => s.kind === "run" && s.paceSec).map(s => s.paceSec).sort((a, b) => a - b);
        if (paces.length > 10) {
            let lo = RunAnalysis.quantile(paces, 0.1), hi = RunAnalysis.quantile(paces, 0.9);
            // An evenly paced run shouldn't flicker between colours on GPS noise
            if (hi - lo < 30) {
                const mid = RunAnalysis.quantile(paces, 0.5);
                lo = mid - 15; hi = mid + 15;
            }
            const bucket = (p) => hi > lo ? Math.min(4, Math.max(0, Math.floor((p - lo) / (hi - lo) * 5))) : 2;
            // Join neighbouring pieces of the same colour into one line
            let line = null, lineKey = null;
            const flush = () => {
                if (!line) return;
                const style = lineKey === "gap" ? { color: "#9e9e9e", weight: 3, dashArray: "6,8" }
                    : { color: PACE_COLORS[lineKey], weight: 5, opacity: 0.95 };
                L.polyline(line, style).addTo(map);
                line = null;
            };
            segs.forEach(s => {
                if (s.kind === "stop") return;
                const key = s.kind === "gap" ? "gap" : s.paceSec ? bucket(s.paceSec) : lineKey;
                if (key !== lineKey || !line) { flush(); line = [s.from]; lineKey = key; }
                line.push(s.to);
            });
            flush();
            legend.innerHTML = `<span>Faster ${formatPace(lo)}</span>
                <span class="rd-scale">${PACE_COLORS.map(c => `<i style="background:${c}"></i>`).join("")}</span>
                <span>${formatPace(hi)} Slower</span>`;
            bounds = L.latLngBounds(run.track.map(p => [p[2], p[3]]));
        } else {
            const path = (run.pathSegments || []).filter(s => s && s.length);
            const fallback = path.length ? path : [(run.timeSeries || []).filter(p => p.lat != null).map(p => [p.lat, p.lng])];
            const pts = [].concat(...fallback);
            if (pts.length) {
                L.polyline(fallback, { color: "#e53935", weight: 4 }).addTo(map);
                bounds = L.latLngBounds(pts);
            }
            legend.innerHTML = "";
        }

        stops.forEach(s => {
            L.circleMarker([s.lat, s.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#ff9800", fillOpacity: 1 })
                .bindTooltip(`Stopped ${formatDuration(Math.round(s.durationMs / 1000))} at ${(s.distance / 1000).toFixed(2)} km`)
                .addTo(map);
        });
        if (bounds) {
            const ends = run.track && run.track.length ? [[run.track[0][2], run.track[0][3]], [run.track[run.track.length - 1][2], run.track[run.track.length - 1][3]]] : null;
            if (ends) {
                L.circleMarker(ends[0], { radius: 6, color: "#fff", weight: 2, fillColor: "#43a047", fillOpacity: 1 }).bindTooltip("Start").addTo(map);
                L.circleMarker(ends[1], { radius: 6, color: "#fff", weight: 2, fillColor: "#212121", fillOpacity: 1 }).bindTooltip("Finish").addTo(map);
            }
            map.fitBounds(bounds, { padding: [20, 20] });
        } else {
            map.setView([0, 0], 2);
        }
        setTimeout(() => map && map.invalidateSize(), 100);
    }

    // ─── Splits and stops ────────────────────────────────────────────────────

    function renderSplits(splits) {
        const box = document.getElementById("rd-splits");
        if (!splits.length) { box.innerHTML = '<p class="gr-note">No timing data for splits.</p>'; return; }
        const full = splits.filter(s => !s.partial);
        const fastest = Math.min(...splits.map(s => s.paceSec));
        box.innerHTML = `<table class="rd-table">
            <tr><th>km</th><th>Time</th><th>Pace</th><th></th></tr>
            ${splits.map(s => {
                // Full bar for the fastest; 10% slower loses 40%
                const w = Math.max(20, 100 - (s.paceSec - fastest) / fastest * 400);
                const best = full.length > 1 && !s.partial && s.paceSec === Math.min(...full.map(f => f.paceSec));
                return `<tr${best ? ' class="rd-best"' : ""}>
                    <td>${s.partial ? (s.distance / 1000).toFixed(2) : s.km}</td>
                    <td>${formatTime(Math.round(s.timeMs / 1000))}</td>
                    <td>${formatPace(s.paceSec)}</td>
                    <td class="rd-bar-cell"><i style="width:${w}%"></i></td></tr>`;
            }).join("")}
        </table>`;
    }

    function renderStops(stops) {
        const box = document.getElementById("rd-stops");
        box.innerHTML = stops.length
            ? `<ul class="rd-stops">${stops.map(s => `<li>Stopped <b>${formatDuration(Math.round(s.durationMs / 1000))}</b> at ${(s.distance / 1000).toFixed(2)} km (${formatDuration(Math.round(s.timeMs / 1000))} in)</li>`).join("")}</ul>`
            : '<p class="gr-note">No stops longer than 10 seconds.</p>';
    }

    // ─── Guided-run report ───────────────────────────────────────────────────

    const VERDICT = {
        ok: ["✓ On target", "ok"], fast: ["Too fast", "fast"], slow: ["Too slow", "slow"],
        moved: ["Kept moving", "slow"], stood: ["Stood still", "slow"], info: ["", "info"], skipped: ["Not reached", "info"],
    };

    // Weather, hills, heart rate, cadence, how you felt and how hard it was
    function conditionsHtml(run) {
        const items = [];
        const w = run.weather;
        if (w && !w.none) {
            items.push(["thermostat", `${Math.round(w.tempC)}°C${w.feelsC != null && Math.abs(w.feelsC - w.tempC) >= 2 ? `, feels ${Math.round(w.feelsC)}°C` : ""}`,
                `${w.humidity}% humidity · wind ${Math.round(w.windKmh)} km/h${w.precipMm > 0 ? ` · ${w.precipMm} mm rain` : ""}`]);
        }
        const e = run.elevation;
        if (e && !e.none) {
            const hf = RunAnalysis.hillFactor(run);
            items.push(["terrain", `+${e.gain} m / −${e.loss} m`,
                hf > 1.01 ? `hills: like ${formatPace(run.pace / hf)} /km on the flat` : "flat enough"]);
        }
        if (run.hr && run.hr.samples && run.hr.samples.length) items.push(["favorite", `${run.hr.avg} bpm avg`, `max ${run.hr.max} · from your watch`]);
        const cad = RunAnalysis.cadenceBetween(run, 0, run.time * 1000);
        if (cad) items.push(["directions_walk", `${Math.round(cad)} steps/min`, "average cadence"]);
        const r = run.readiness;
        if (run.feel || r) {
            const sleep = r && r.sleepMin != null ? `${Math.floor(r.sleepMin / 60)}h ${r.sleepMin % 60}m sleep` : "";
            const rhr = r && r.restingHr != null ? `resting HR ${r.restingHr}` : "";
            items.push(["bedtime", run.feel ? `Felt ${run.feel}` : "Before the run", [sleep, rhr].filter(Boolean).join(" · ")]);
        }
        const grid = items.map(([icon, main, sub]) =>
            `<div class="rd-cond"><span class="material-icons">${icon}</span><div><b>${escapeHtml(main)}</b><small>${escapeHtml(sub || "")}</small></div></div>`).join("");
        return `${grid ? `<div class="rd-cond-grid">${grid}</div>` : ""}${rpeHtml(run)}`;
    }

    // "How hard was that?" 1-10 and a note; the same block sits on the run summary
    function rpeHtml(run) {
        return `<div class="rpe-box" data-run="${run.runId}">
            <div class="rpe-q">How hard was that?</div>
            <div class="rpe-row">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n =>
                `<button class="rpe-btn${run.rpe === n ? " on" : ""}" data-rpe="${n}">${n}</button>`).join("")}</div>
            <div class="rpe-scale"><span>1 very easy</span><span>3 moderate</span><span>5 hard</span><span>7 very hard</span><span>10 max</span></div>
            <textarea class="rpe-note" rows="2" placeholder="Notes: legs, sleep, shoes, how it felt…">${escapeHtml(run.note || "")}</textarea>
        </div>`;
    }

    // Where a Tune-In run's paces came from, and how the main set went
    function tuneInNote(run) {
        const t = run.guided.tuneIn;
        const res = TuneInPlanner.result(run);
        if (t.mode === "further") {
            const km = (m) => (Math.round(m / 100) / 10).toFixed(1);
            const nudge = t.nudge ? `, your usual ${formatPace(t.usualPace)} ${t.nudge > 0 ? "+" : "−"} ${Math.abs(t.nudge)} s` : ", your usual pace";
            const how = res && res.pace ? ` You covered <b>${km(res.metres)}</b> km of it at <b>${formatPace(res.pace)}</b> /km` +
                (res.fade ? `; the last third was ${Math.abs(Math.round((res.fade - 1) * 100))}% ${res.fade > 1 ? "slower" : "quicker"} than the first` : "") +
                (res.drift != null ? `, and your heart rate drifted ${(res.drift * 100).toFixed(1)}% for the pace` : "") +
                `. ${res.held ? "Held: the next one goes a little further." : "Not quite held: the next one keeps the distance."}` : "";
            return `<p class="gr-note">Further: ${km(t.targetM)} km planned at ${formatPace(t.anchorPace)} /km${nudge}.${how}</p>`;
        }
        if (t.reps) {
            const reps = res && res.pace ? ` You ran <b>${res.reps.done}</b> of them at <b>${formatPace(res.pace)}</b> /km on average.` : "";
            return `<p class="gr-note">Intervals: ${t.reps.n} × ${t.reps.repS / 60} min at ${formatPace(t.targetPace)} /km, your 5K pace that day (usual pace ${formatPace(t.usualPace)} /km).${reps}</p>`;
        }
        const how = res && res.pace ? ` You averaged <b>${formatPace(res.pace)}</b> /km in the main set.` : "";
        return `<p class="gr-note">Planned from your last ${t.runsUsed} runs: usual pace ${formatPace(t.usualPace)} /km, ` +
            `target ${formatPace(t.targetPace)} /km for the main set (${Math.round(t.step * 100)}% quicker).${how}</p>`;
    }

    // Reps by distance, against the last time you ran the same ones
    function repsNote(run, runs) {
        const reps = RunAnalysis.repTimes(run);
        if (!reps) return "";
        const time = (s) => formatTime(Math.round(s));
        const last = RunAnalysis.lastSameReps(runs, run);
        const diff = last && Math.round(last.reps.avg - reps.avg);
        const versus = !last ? "" : ` Last time (${formatRunDate(last.run.startTime).split(" · ")[0]}): ${last.reps.secs.length} at <b>${time(last.reps.avg)}</b>, so ` +
            (diff ? `<b>${Math.abs(diff)} s</b> a rep ${diff > 0 ? "quicker" : "slower"} today.` : "the same today.");
        return `<p class="gr-note">${reps.secs.length} of ${reps.of} × ${RunAnalysis.segmentMetres({ distanceM: reps.metres })}, average <b>${time(reps.avg)}</b>.${versus}</p>`;
    }

    // A race against its target, at the race distance by GPS
    function raceNote(run) {
        const { metres, targetS } = run.guided.race;
        const name = RunAnalysis.formatDistance(metres);
        const ms = RunAnalysis.timeAtDistance(RunAnalysis.completeSeries(run), metres);
        if (ms == null) return `<p class="gr-note">Race: the target was ${formatDuration(targetS)} for ${name}.</p>`;
        const diff = Math.round(ms / 1000 - targetS);
        return `<p class="gr-note">Race: ${name} by GPS in <b>${formatDuration(Math.round(ms / 1000))}</b>, ${diff
            ? `${formatDuration(Math.abs(diff))} ${diff < 0 ? "ahead of" : "behind"}` : "right on"} the target of ${formatDuration(targetS)}. Your official time may differ: GPS and the race rarely measure the same.</p>`;
    }

    // Old Tune-In check-ins: when you rated your effort and what you said
    function checkInsHtml(run) {
        if (!run.ratings || !run.ratings.length) return "";
        const avg = run.ratings.reduce((sum, x) => sum + x[1], 0) / run.ratings.length;
        return `
            <h3>Check-ins</h3>
            <p class="rd-guided-summary">You checked in <b>${run.ratings.length}</b> time${run.ratings.length > 1 ? "s" : ""}, average effort <b>${avg.toFixed(1)}</b> of 5.</p>
            <div class="rd-checkins">${run.ratings.map(([t, r]) =>
                `<span class="rd-checkin e${r}" title="${EFFORT_LABELS[r]}"><b>${r}</b><small>${formatDuration(Math.round(t / 1000))}</small></span>`).join("")}</div>`;
    }

    // Fun Run: no verdicts, just what you did and how quick the strides were
    function funSummaryHtml(rep, run) {
        const games = rep.rows.filter(r => r.seg.type === "play" || (r.seg.type === "run" && r.seg.label && r.seg.label !== "Easy cruise"));
        const strides = rep.rows.filter(r => r.seg.type === "stride" && r.paceSec);
        const done = games.filter(r => r.status !== "skipped").length;
        const f = run.funResults;
        if (f) {
            // What the FunCoach measured during the run
            const bursts = (f.bursts || []).map(([i, pace]) => ({ label: (run.guided.segments[i] || {}).label || "Burst", pace }));
            const best = bursts.length ? Math.min(...bursts.map(b => b.pace)) : null;
            const chases = (f.escaped || 0) + (f.caught || 0);
            const steps = f.steps || [];
            const lines = [`You played <b>${done}</b> game${done === 1 ? "" : "s"}`];
            if (chases) lines.push(`got away <b>${f.escaped}</b> of ${chases} time${chases === 1 ? "" : "s"}`);
            if (steps.length) lines.push(`took <b>${Math.max(...steps.map(x => x[1]))}</b> steps in your best quick-feet`);
            return `
                <h3>Fun report</h3>
                <p class="rd-guided-summary">${lines.join(", ")}.${f.finish ? ` Photo finish: <b>${formatPace(f.finish)}</b> /km.` : ""}</p>
                ${bursts.length ? `<div class="rd-checkins">${bursts.map(b =>
                    `<span class="rd-checkin stride${b.pace === best ? " best" : ""}"><b>${formatPace(b.pace)}</b><small>${escapeHtml(b.label)}</small></span>`).join("")}</div>
                <p class="gr-note">Burst paces per km${best ? `; your quickest was ${formatPace(best)}` : ""}. Bursts are short, so GPS pace is rough.</p>` : ""}`;
        }
        return `
            <h3>Fun report</h3>
            <p class="rd-guided-summary">You played <b>${done}</b> game${done === 1 ? "" : "s"}${strides.length ? ` and ran <b>${strides.length}</b> stride${strides.length > 1 ? "s" : ""}` : ""}.</p>
            ${strides.length ? `<div class="rd-checkins">${strides.map(r =>
                `<span class="rd-checkin stride"><b>${formatPace(r.paceSec)}</b><small>${escapeHtml(r.seg.label)}</small></span>`).join("")}</div>
            <p class="gr-note">Stride paces per km. Strides are short, so GPS pace is rough.</p>` : ""}`;
    }

    function renderGuided(run, runs) {
        const box = document.getElementById("rd-guided");
        const p5 = RunAnalysis.fiveKOnDay(runs, run);
        const rep = RunAnalysis.guidedReport(run, run.guided, p5);
        if (!rep) { box.innerHTML = checkInsHtml(run); return; }
        if (run.guided.segments.some(x => x.type === "play")) {
            box.innerHTML = funSummaryHtml(rep, run);
            return;
        }
        const hrText = (r) => {
            const hr = r.status !== "skipped" && RunAnalysis.hrBetween(run, r.startMs, r.startMs + r.durationMs);
            return hr ? `<br><small>♥ ${Math.round(hr.avg)} bpm</small>` : "";
        };
        const dur = (ms) => ms >= 60000 && ms % 60000 === 0 ? `${ms / 60000} min` : formatTime(Math.round(ms / 1000));
        const range = (r) => r.lo == null ? r.target.label
            : r.target.open ? `${r.target.label}: ${formatPace(r.lo)} or slower`
            : r.lo <= 0 ? `${r.target.label}: under ${formatPace(r.hi)}` : `${r.target.label}: ${formatPace(r.lo)}–${formatPace(r.hi)}`;
        let summary = rep.judged ? `<b>${rep.onTarget} of ${rep.judged}</b> segments on target.` : "";
        if (rep.fade != null && Math.abs(rep.fade) >= 5) {
            summary += rep.fade > 0
                ? ` Your hard reps slowed by ${formatPace(rep.fade)} /km from first to last.`
                : ` You got faster through the hard reps (by ${formatPace(-rep.fade)} /km). Strong finish.`;
        }
        box.innerHTML = `
            <h3>Workout report</h3>
            <p class="rd-guided-summary">${summary}</p>
            <table class="rd-table rd-guided">
                <tr><th>#</th><th>Asked</th><th>You</th><th></th></tr>
                ${rep.rows.map(r => {
                    const [text, cls] = VERDICT[r.status] || ["", "info"];
                    const you = r.status === "skipped" ? "—"
                        : r.target.kind === "rest" ? `${Math.round(r.distance)} m`
                        : !r.paceSec ? "—"
                        : `${r.seg.distanceM && !r.partial ? `<b>${formatTime(Math.round(r.durationMs / 1000))}</b><br>` : ""}${formatPace(r.paceSec)} /km`;
                    return `<tr>
                        <td>${r.index + 1}</td>
                        <td><b>${escapeHtml(segmentLabel(r.seg))}</b> ${RunAnalysis.segmentMetres(r.seg) || dur(r.durationMs)}<br><small>${escapeHtml(range(r))}</small></td>
                        <td>${you}${hrText(r)}${r.partial ? "<br><small>ended early</small>" : ""}${r.shortForGps && r.paceSec ? "<br><small>short: GPS pace is rough</small>" : ""}</td>
                        <td><span class="rd-verdict ${cls}">${text}</span></td></tr>`;
                }).join("")}
            </table>
            ${repsNote(run, runs)}
            ${run.ratings && run.ratings.length ? "" : run.guided && run.guided.race ? raceNote(run) : run.guided && run.guided.tuneIn ? tuneInNote(run) : `<p class="gr-note">${p5
                ? `Targets come from your predicted 5K pace of ${formatPace(p5)} /km that day (your best recent stretches, counted as if flat and cool, then slowed for that day's heat). Each part is measured from a few seconds after its cue. Without heart rate, effort is judged by pace.`
                : "Do a run of 1.5 km or more and pace targets will appear here."}</p>`}
            ${checkInsHtml(run)}`;
    }

    // ─── Replay ──────────────────────────────────────────────────────────────

    function setupReplay(run, series) {
        if (!series || !series.some(p => p.lat != null) || !map) return;
        const box = document.getElementById("rd-replay");
        box.style.display = "";
        const total = run.time * 1000;
        const speedSel = document.getElementById("rd-speed");
        // Aim for a replay of about a minute
        speedSel.value = String(SPEEDS.reduce((best, s) => Math.abs(total / s - 60000) < Math.abs(total / best - 60000) ? s : best, SPEEDS[0]));

        const you = L.circleMarker(RunAnalysis.pointAtDistance(series, 0), { radius: 8, color: "#fff", weight: 3, fillColor: "#e53935", fillOpacity: 1 }).addTo(map);
        replay = { t: 0, total, series, you, ghost: null, ghostSeries: null, playing: false, raf: 0, last: 0 };

        if (run.ghost) {
            buildGhost(run.ghost).then(g => {
                if (!replay || replay.series !== series) return;
                replay.ghostSeries = g.series;
                replay.targetM = g.targetM;
                replay.ghost = L.marker(RunAnalysis.pointAtDistance(series, 0), {
                    icon: L.divIcon({ className: "ghost-map-marker", html: '<span style="font-size:26px">👻</span>', iconSize: [30, 30], iconAnchor: [15, 15] }),
                }).addTo(map);
                draw();
            }).catch(() => {});
        }

        const scrub = document.getElementById("rd-scrub");
        scrub.addEventListener("input", () => { replay.t = scrub.value / 1000 * total; draw(); });
        document.getElementById("rd-play").addEventListener("click", () => replay.playing ? pause() : play());
        draw();
    }

    function play() {
        if (replay.t >= replay.total) replay.t = 0;
        replay.playing = true;
        replay.last = performance.now();
        document.getElementById("rd-play").innerHTML = '<span class="material-icons">pause</span>';
        replay.raf = requestAnimationFrame(step);
    }

    function pause() {
        replay.playing = false;
        cancelAnimationFrame(replay.raf);
        const btn = document.getElementById("rd-play");
        if (btn) btn.innerHTML = '<span class="material-icons">play_arrow</span>';
    }

    function step(now) {
        if (!replay || !replay.playing) return;
        const speed = Number(document.getElementById("rd-speed").value) || 30;
        replay.t = Math.min(replay.total, replay.t + (now - replay.last) * speed);
        replay.last = now;
        draw();
        if (replay.t >= replay.total) { pause(); return; }
        replay.raf = requestAnimationFrame(step);
    }

    function stopReplay() {
        if (!replay) return;
        pause();
        replay = null;
    }

    function draw() {
        const r = replay;
        const d = RunAnalysis.distanceAtTime(r.series, r.t);
        const p = RunAnalysis.pointAtDistance(r.series, d);
        if (p) r.you.setLatLng(p);
        document.getElementById("rd-scrub").value = String(Math.round(r.t / r.total * 1000));
        let text = `${formatDuration(Math.round(r.t / 1000))} · ${(d / 1000).toFixed(2)} km`;
        if (r.ghost) {
            // Like the AR view: the race is on distance, so the ghost runs along your route
            const gd = Math.min(RunAnalysis.distanceAtTime(r.ghostSeries, r.t), r.targetM);
            const gp = RunAnalysis.pointAtDistance(r.series, gd);
            if (gp) r.ghost.setLatLng(gp);
            const gap = Math.round(d - gd);
            text += Math.abs(gap) < 5 ? " · level with the ghost"
                : gap > 0 ? ` · ghost <b>${gap} m behind</b>` : ` · ghost <b>${-gap} m ahead</b>`;
        }
        document.getElementById("rd-readout").innerHTML = text;
    }

    // Saves the 1-10 answer and note from any .rpe-box inside `container`
    function bindRpe(container) {
        container.querySelectorAll(".rpe-box").forEach(box => {
            const id = Number(box.dataset.run);
            const save = (patch) => patchRun(id, patch).then(run => { CloudSync.soon(); return run; });
            box.querySelectorAll(".rpe-btn").forEach(b => b.addEventListener("click", () => {
                box.querySelectorAll(".rpe-btn").forEach(x => x.classList.toggle("on", x === b));
                save({ rpe: Number(b.dataset.rpe) }).then(() => showToast("Saved. Thanks!", 1200));
            }));
            box.querySelector(".rpe-note").addEventListener("change", e => save({ note: e.target.value.trim() || undefined }));
        });
    }

    return { open, close, rpeHtml, bindRpe };
})();

function openRunDetail(runId) {
    return RunDetail.open(runId);
}
