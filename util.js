// util.js — Small helpers every page script uses: time and date formatting,
// HTML escaping, the toast. Loaded first. No DOM at load, so the tests can
// require it.

// A fix less accurate than this doesn't count as GPS (RunEngine.kt uses the same)
const MAX_ACCURACY_M = 20;

function formatTime(seconds) {
    let mins = Math.floor(seconds / 60);
    let secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// 1:05:09 for an hour or more, otherwise 54:27
function formatDuration(seconds) {
    const s = Math.floor(seconds);
    if (s < 3600) return formatTime(s);
    return `${Math.floor(s / 3600)}:${formatTime(s % 3600).padStart(5, "0")}`;
}

// "Tue 4 Dec · 7:05 am"
function formatRunDate(t) {
    const d = new Date(t);
    return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) +
        " · " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function ordinal(n) {
    const s = ["th", "st", "nd", "rd"], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function showToast(text, ms = 10000) {
    const toast = document.getElementById("toast");
    toast.textContent = text;
    toast.style.display = "block";
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { toast.style.display = "none"; }, ms);
}

if (typeof module !== "undefined") {
    module.exports = { formatTime, formatDuration, formatRunDate, ordinal, escapeHtml, MAX_ACCURACY_M };
}
