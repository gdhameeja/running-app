// ar-math.test.js — The AR ghost view's geometry (ar-math.js)

const { assert, assertApprox, fakeRuns, sampleRun } = require("./helpers");

// ─── AR Ghost Geometry Tests ─────────────────────────────────────────────────

console.log("\n=== AR Ghost Geometry Tests ===\n");

const ArMath = require("../ar-math.js");
const DEG_ = Math.PI / 180;

// Phone held upright (beta 90), camera facing north, portrait 400x800, focal 600px
(function testProjectAhead() {
    const R = ArMath.quatToMatrix(ArMath.quatFromEuler(0, 90, 0));
    assertApprox(ArMath.cameraHeading(R) / DEG_, 0, 0.01, "Upright phone facing north: camera heading 0°");
    const p = ArMath.project(R, [0, 20, 0], 0, 600, 400, 800);
    assertApprox(p.x, 200, 0.01, "Point straight ahead: horizontal centre");
    assertApprox(p.y, 400, 0.01, "Point straight ahead at eye level: vertical centre");
    const right = ArMath.project(R, [2, 20, 0], 0, 600, 400, 800);
    assertApprox(right.x, 260, 0.01, "2 m right at 20 m: 600 * 2/20 = 60 px right");
    const below = ArMath.project(R, [0, 20, -1], 0, 600, 400, 800);
    assert(below.y > 400, "Point below eye level: lower on screen");
    const behind = ArMath.project(R, [0, -20, 0], 0, 600, 400, 800);
    assert(behind.depth < 0, "Point behind: negative depth");
})();

(function testCompassDirections() {
    // W3C alpha grows counter-clockwise: alpha 90 faces west
    const R = ArMath.quatToMatrix(ArMath.quatFromEuler(90, 90, 0));
    assertApprox(ArMath.cameraHeading(R) / DEG_, -90, 0.01, "alpha 90 upright: camera faces west");
    const p = ArMath.project(R, [-15, 0, 0], 0, 600, 400, 800);
    assert(p.depth > 0 && Math.abs(p.x - 200) < 0.01, "Point to the west is centred when facing west");
})();

(function testLandscape() {
    // Rotated counter-clockwise (top edge to the left), camera facing north
    const R = [[0, -1, 0], [0, 0, -1], [1, 0, 0]];
    const p = ArMath.project(R, [1, 10, 0], 90, 600, 800, 400);
    assertApprox(p.x, 460, 0.01, "Landscape: point east of north is right of centre");
    assertApprox(p.y, 200, 0.01, "Landscape: eye-level point is vertically centred");
})();

(function testQuaternionEulerMatchesMatrix() {
    const q = ArMath.quatFromEuler(30, 70, -20);
    const R = ArMath.quatToMatrix(q);
    const a = 30 * DEG_, b = 70 * DEG_, g = -20 * DEG_;
    const expected02 = Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g);
    const expected21 = Math.sin(b);
    assertApprox(R[0][2], expected02, 1e-9, "Euler→quaternion→matrix matches W3C rotation matrix (R02)");
    assertApprox(R[2][1], expected21, 1e-9, "Euler→quaternion→matrix matches W3C rotation matrix (R21)");
})();

(function testDeclination() {
    // Magnetic north is 10° east of true north: true north reads as -10° on the sensor
    const v = ArMath.trueToSensor([0, 1, 0], 10 * DEG_);
    assertApprox(Math.atan2(v[0], v[1]) / DEG_, -10, 1e-9, "True north is 10° left of magnetic north with 10° E declination");
})();

(function testCameraOptics() {
    // 4.2 mm lens on a 5.6 x 4.2 mm 4:3 sensor, streaming 1280x720 (crops the short side)
    const f = ArMath.streamFocalPx(1280, 720, { focalMm: 4.2, sensorW: 5.6, sensorH: 4.2 });
    assertApprox(f, 960, 0.01, "Stream focal length: 4.2 mm * 1280/5.6 px/mm");
    assertApprox(ArMath.fovDeg(f, 1280), 67.38, 0.05, "Long-side FOV ~67°");
    // Portrait phone 400x870 CSS px showing a 720x1280 stream with object-fit: cover
    const F = ArMath.displayFocal(f, 720, 1280, 400, 870);
    assertApprox(F, 960 * 870 / 1280, 0.01, "Cover scaling uses the larger ratio");
    assert(ArMath.fovDeg(F, 400) < 40, "Portrait visible horizontal FOV is much narrower than the lens");
    const guess = ArMath.streamFocalPx(1280, 720, null);
    assertApprox(ArMath.fovDeg(guess, 1280), 66, 0.01, "Unknown optics: assume a 66° long side");
})();

const M_N = 1 / 111195; // degrees latitude per metre
(function testTrailWalkBack() {
    const lat0 = 12.97, lng0 = 77.59;
    const mE = M_N / Math.cos(lat0 * DEG_);
    // 40 m north, then (across a GPS gap) 30 m east
    const segs = [
        [[lat0, lng0], [lat0 + 20 * M_N, lng0], [lat0 + 40 * M_N, lng0]],
        [[lat0 + 40 * M_N, lng0 + 30 * mE]],
    ];
    const p = ArMath.trailPointBack(segs, 10);
    const v = ArMath.enu(segs[1][0], p);
    assertApprox(v[0], -10, 0.05, "10 m back along the trail: 10 m west of the end");
    assertApprox(v[1], 0, 0.05, "10 m back along the trail: same latitude");
    const q = ArMath.enu(segs[0][0], ArMath.trailPointBack(segs, 50));
    assertApprox(q[1], 20, 0.05, "50 m back: crosses the gap and 20 m down the first leg");
    const start = ArMath.trailPointBack(segs, 500);
    assert(start[0] === lat0 && start[1] === lng0, "Further back than the trail: clamps to its start");
    assertApprox(ArMath.trailHeading(segs, 15) / DEG_, 90, 0.5, "Heading over the last 15 m (all east leg): 90°");
    assert(ArMath.trailHeading([[[lat0, lng0], [lat0 + 3 * M_N, lng0]]]) === null, "Heading unknown after only 3 m");
    assert(ArMath.trailPointBack([], 10) === null, "Empty trail: no point");
})();

(function testGhostRoutePoint() {
    const ts = [
        { distance: 100, time: 30000, lat: 12.97 + 100 * M_N, lng: 77.59 },
        { distance: 200, time: 60000, lat: 12.97 + 200 * M_N, lng: 77.59 },
        { distance: 250, time: 75000 }, // no coordinates
    ];
    const p = ArMath.ghostRoutePointAt(ts, 150);
    assertApprox(ArMath.enu([12.97, 77.59], p)[1], 150, 0.05, "Ghost route at 150 m: interpolated");
    assert(ArMath.ghostRoutePointAt(ts, 240) === null, "Beyond the last coordinate: unknown");
    assert(ArMath.ghostRoutePointAt(ts, 20) === null, "Long before the first coordinate: unknown");
    assert(ArMath.ghostRoutePointAt([{ distance: 100, time: 1 }], 50) === null, "Simulated ghost (no coords): unknown");
})();

(function testEdgePoint() {
    const box = { left: 40, top: 300, right: 360, bottom: 600 };
    const p = ArMath.edgePoint(1, 0, 200, 400, box);
    assert(p.x === 360 && p.y === 400, "Edge arrow to the right sits on the right of the free area");
    const q = ArMath.edgePoint(0, -1, 200, 400, box);
    assert(q.x === 200 && q.y === 300, "Edge arrow up stops below the top HUD");
    const r = ArMath.edgePoint(-1, 1, 200, 400, box);
    assert(r.x === 40 && r.y === 560, "Diagonal arrow hits the nearer side first");
})();
