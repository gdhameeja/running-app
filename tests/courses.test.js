// courses.test.js — The courses, Fun Runs included (courses.js)

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");

(function testFunRunCourse() {
    const { COURSES } = new Function(require("fs").readFileSync("./courses.js", "utf8") + "; return { COURSES };")();
    const fun = COURSES.find(c => c.id === "fun-run");
    assert(fun && !COURSES.some(c => c.id === "tune-in"), "Fun Run course exists; Tune-In is a run of its own now");
    const funSessions = Object.values(fun.levels).flatMap(l => l.sessions);
    const funSegs = funSessions.flatMap(s => s.segments);
    assert(funSegs.every(x => x.duration > 0 && x.intensity), "Every segment has a duration and intensity");
    assert(funSegs.every(x => x.say && x.label), "Every Fun Run segment has its own words and label");
    assert(funSessions.every(s => s.segments.every((x, i) => x.type !== "stride" ||
        (x.duration * 60 <= 20 && s.segments[i + 1].type === "walk"))), "Speed bursts are 20 s or less, each followed by a walk");
    // Longest easy cruise between two challenges
    const gaps = funSessions.map(s => Math.max(...s.segments.filter(x => x.label === "Easy cruise").map(x => x.duration * 60)));
    assert(Math.max(...gaps) <= 90, `Something happens at least every 90 s (longest easy stretch ${Math.max(...gaps)} s)`);
    assert(funSessions.every(s => s.segments[s.segments.length - 1].type === "cooldown" &&
        s.segments[s.segments.length - 2].label === "Victory!"), "Every Fun Run ends with a celebration, then an easy cool-down");
    const easyEnd = funSessions.map(s => {
        const total = s.segments.reduce((a, x) => a + x.duration * 60, 0);
        let t = 0, last = 0;
        s.segments.forEach(x => { t += x.duration * 60; if (x.type === "stride") last = t; });
        return total - last;
    });
    assert(Math.min(...easyEnd) >= 240, `At least 4 easy minutes after the last burst (shortest ${Math.round(Math.min(...easyEnd))} s)`);
    // The games (FunCoach)
    assert(funSessions.every(s => s.segments.some(x => x.game === "finish") && s.segments.some(x => x.game === "burst")), "Every Fun Run has timed bursts and a photo finish");
    assert(funSessions.every(s => s.segments.filter(x => x.game === "chase").every(x => x.duration * 60 <= 60 && x.chaser)), "Chases last a minute at most, and something is chasing");
    assert(funSessions.filter(s => s.segments.some(x => x.game === "chase")).length >= funSessions.length * 0.8, "Most Fun Runs have a chase");
    assert(funSessions.some(s => s.segments.some(x => x.game === "steps")), "Quick feet counts your steps");
    const beginner = fun.levels.beginner.sessions;
    assert([2, 5, 8, 11, 14, 17].every(i => /^Agent Runner \d/.test(beginner[i].title)) && /To be continued/.test(beginner[2].segments[beginner[2].segments.length - 1].say),
        "Every week's third run is the next Agent Runner episode, ending on a cliffhanger");
    const { mysteryFunRun, adaptFunRun } = new Function(require("fs").readFileSync("./courses.js", "utf8") + "; return { mysteryFunRun, adaptFunRun };")();
    const mystery = mysteryFunRun("beginner", 7);
    assert(mystery.mystery && mystery.segments.some(x => x.game === "burst") && JSON.stringify(mysteryFunRun("beginner", 7)) === JSON.stringify(mystery), "Surprise me: a mystery run, the same for the same seed");
    const plain = beginner[0];
    const hot = adaptFunRun(plain, { feelsC: 35 }, 9);
    assert(hot.session.segments.filter(x => x.game === "burst" || x.game === "finish").every(x => Math.round(x.duration * 60) === 10), "Hot day: bursts of 10 s");
    assert(hot.session.segments.filter(x => x.type === "walk").every((x, i) => x.duration > plain.segments.filter(y => y.type === "walk")[i].duration), "Hot day: longer walks");
    assert(hot.session.segments.some(x => x.label === "Shade hunt") && /hot today, 35 degrees/.test(hot.session.segments[0].say), "Hot day: shade, and it says why");
    assert(plain.segments.every(x => x.label !== "Shade hunt"), "...without changing the course itself");
    assert(adaptFunRun(plain, { feelsC: 20, precipMm: 2 }, 9).session.segments.some(x => x.label === "Puddle dodge"), "Rain: puddle dodging");
    assert(/Night run/.test(adaptFunRun(plain, null, 21).session.segments[0].say), "After dark: be seen");
    assert(adaptFunRun(plain, { feelsC: 20 }, 9).notes.length === 0, "A mild day changes nothing");
    const titles = funSessions.slice(0, 6).map(s => s.title);
    assert(new Set(titles).size === 6, "The first two weeks use six different themes");
    const said = funSegs.map(x => x.say).join(" ");
    assert(/Naruto run/.test(said) && /Shoulder taps/.test(said) && /best pace/.test(said), "Naruto runs, shoulder taps and best-pace bursts are in");
})();
