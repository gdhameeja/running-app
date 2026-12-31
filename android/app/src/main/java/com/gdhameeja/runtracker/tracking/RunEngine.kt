package com.gdhameeja.runtracker.tracking

import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.roundToLong
import kotlin.math.sin
import kotlin.math.sqrt

// Pure-Kotlin run state machine: GPS filtering, distance, splits, guided-run
// segments and ghost race. It has no Android dependencies so it can be unit
// tested on the JVM; RunTrackerService feeds it fixes and clock ticks and
// speaks whatever it returns. The web layer (run-tracker.js) only shows what
// it reports; this is the one place the run's rules live.

data class LatLng(val lat: Double, val lng: Double)

data class TimePoint(
    val distance: Double,
    val time: Long,
    val lat: Double? = null,
    val lng: Double? = null,
    val pace: Double = 0.0,
)

/**
 * One accepted GPS fix: moving time since the start, cumulative distance, the
 * filtered position, and the receiver's own speed (m/s) and bearing (degrees
 * from true north) when it reported them. Dense enough to replay a run exactly.
 */
data class TrackPoint(
    val time: Long,
    val distance: Double,
    val lat: Double,
    val lng: Double,
    val speed: Double? = null,
    val bearing: Double? = null,
    val altitude: Double? = null,
)

/**
 * Every fix the receiver delivered while running, accepted or not, unfiltered:
 * moving time, position, reported accuracy and altitude. Lets a better filter
 * re-process the run later, and shows which runs had poor GPS.
 */
data class RawFix(
    val time: Long,
    val lat: Double,
    val lng: Double,
    val accuracy: Double?,
    val altitude: Double?,
    val speed: Double?,
    val bearing: Double?,
)

/**
 * One step of a guided session. `label`/`say` override the generic name and
 * announcement (Fun Run games); Tune-In segments have a `role` (warmup, push,
 * float, ...) and a target `pace` in s/km, and PaceCoach announces and coaches them.
 */
data class GuidedSegment(
    val type: String,
    val durationSec: Int,
    val intensity: String,
    val label: String? = null,
    val say: String? = null,
    val role: String? = null,
    val pace: Double? = null,
    /** Fun Run games, measured by [FunCoach]: "burst", "finish", "chase", "steps". */
    val game: String? = null,
    /** What's chasing you in a "chase": "zombie", "dog", "bus". */
    val chaser: String? = null,
    /** Ends after this many metres, not after [durationSec], which is then how long that should take. */
    val distanceM: Double? = null,
)

/** The ghost to race: finish line in metres and its run (moving time vs distance). */
data class GhostConfig(val targetMeters: Double, val timeSeries: List<TimePoint>)

data class RunConfig(
    val runId: Long,
    /** Your usual time (s) for kilometre 1, 2, ... (null where unknown), in today's heat. */
    val usualSplits: List<Double?>? = null,
    val ghost: GhostConfig? = null,
    val guided: List<GuidedSegment>? = null,
    /** Opaque JSON from the web layer (ghost/guided context), handed back on recovery. */
    val meta: String? = null,
    /** Fun Runs: your earlier bursts and easy pace, for the games to compare against. */
    val funRef: FunRef? = null,
    /** Short [Tones] before kilometre and segment cues. */
    val tones: Boolean = true,
    /** When the workout or race is over, ask whether to run on instead of ending the run. */
    val keepGoing: Boolean = false,
)

/**
 * Where a run had got to beyond what its lists hold, so that it can carry on
 * after the app was killed. Times are moving ms since the start, except
 * [pausedAt], the wall clock of a pause in progress (0 if none).
 */
data class EngineState(
    val nextMilestone: Double,
    val splitStartMs: Long,
    val lastTimeSeriesDistance: Double,
    val lastTimeSeriesMs: Long,
    val stepCount: Long,
    val guidedIndex: Int,
    val guidedStarted: Boolean,
    val guidedCompleted: Boolean,
    val ghostWon: Boolean?,
    val cueDistance: Double,
    val cueGap: Double,
    val cueAtMs: Long,
    val cueLeader: String?,
    val ghostDoneAnnounced: Boolean,
    val everFixed: Boolean,
    val pausedAt: Long,
    /** Where the current guided segment began; null in runs saved before segments could go by distance. */
    val guidedStartMs: Long? = null,
    val guidedStartDist: Double = 0.0,
)

/**
 * Constant-velocity Kalman filter in local metres, one [position, velocity]
 * filter per axis (east, north). Each fix updates it with the position,
 * weighted by its reported accuracy, and with the receiver's Doppler speed and
 * bearing when present. Summing distances between raw fixes overstates
 * distance because jitter adds length; this cuts that error from ~2-8% to ~1%
 * on synthetic runs.
 */
class GpsFilter {

    data class Estimate(val lat: Double, val lng: Double, val speed: Double)

    companion object {
        /** How hard a runner can change velocity (m/s²). */
        const val ACCEL_SIGMA = 1.0
        /** Doppler velocity noise per axis (m/s). */
        const val VELOCITY_SIGMA = 0.5
        /** Below this the bearing is meaningless, but the speed still says "standing still". */
        const val STILL_MPS = 0.5
        /** Squared Mahalanobis distance (2 dof, p < 0.001) beyond which a fix is a glitch... */
        const val GATE = 16.0
        /** ...unless this many come in a row, which means the filter is the one that's wrong. */
        const val MAX_REJECTS = 3
        private const val M_PER_DEG = 6371000.0 * Math.PI / 180

        /** Doppler speed/bearing as (east, north) m/s, or null if unusable. */
        fun velocity(speed: Double?, bearing: Double?): DoubleArray? {
            if (speed == null || !speed.isFinite()) return null
            if (bearing == null || !bearing.isFinite()) return if (speed < STILL_MPS) doubleArrayOf(0.0, 0.0) else null
            val b = Math.toRadians(bearing)
            return doubleArrayOf(speed * sin(b), speed * cos(b))
        }
    }

    private var originLat = 0.0
    private var originLng = 0.0
    private var cosLat = 1.0
    private var started = false
    private var time = 0L
    private var rejects = 0
    // Per axis: position, velocity, and covariance [p00, p01, p10, p11]
    private val pos = DoubleArray(2)
    private val vel = DoubleArray(2)
    private val cov = Array(2) { DoubleArray(4) }

    /** The filtered fix, or null if it was rejected as a glitch. */
    fun update(lat: Double, lng: Double, accuracy: Double, timeMs: Long, speed: Double? = null, bearing: Double? = null): Estimate? {
        if (!started) return reset(lat, lng, accuracy, timeMs, speed, bearing)
        val z = doubleArrayOf((lng - originLng) * M_PER_DEG * cosLat, (lat - originLat) * M_PER_DEG)
        val vz = velocity(speed, bearing)
        val dt = max(0L, timeMs - time) / 1000.0
        val q = ACCEL_SIGMA * ACCEL_SIGMA
        val rp = accuracy * accuracy
        val rv = VELOCITY_SIGMA * VELOCITY_SIGMA

        // Predict: x += v·dt, plus white-acceleration process noise
        val x = Array(2) { doubleArrayOf(pos[it] + vel[it] * dt, vel[it]) }
        val p = Array(2) {
            val (a, b, c, d) = cov[it]
            doubleArrayOf(
                a + dt * (b + c) + dt * dt * d + q * dt * dt * dt / 3,
                b + dt * d + q * dt * dt / 2,
                c + dt * d + q * dt * dt / 2,
                d + q * dt,
            )
        }

        var nis = 0.0
        for (i in 0..1) nis += (z[i] - x[i][0]).let { it * it } / (p[i][0] + rp)
        if (nis > GATE && ++rejects < MAX_REJECTS) return null
        if (nis > GATE) return reset(lat, lng, accuracy, timeMs, speed, bearing)
        rejects = 0

        for (i in 0..1) {
            // Position measurement
            var (a, b, c, d) = p[i]
            var s = a + rp
            var k0 = a / s
            var k1 = c / s
            var y = z[i] - x[i][0]
            x[i][0] += k0 * y; x[i][1] += k1 * y
            p[i] = doubleArrayOf((1 - k0) * a, (1 - k0) * b, c - k1 * a, d - k1 * b)
            // Velocity measurement
            if (vz != null) {
                a = p[i][0]; b = p[i][1]; c = p[i][2]; d = p[i][3]
                s = d + rv; k0 = b / s; k1 = d / s; y = vz[i] - x[i][1]
                x[i][0] += k0 * y; x[i][1] += k1 * y
                p[i] = doubleArrayOf(a - k0 * c, b - k0 * d, (1 - k1) * c, (1 - k1) * d)
            }
        }
        for (i in 0..1) { pos[i] = x[i][0]; vel[i] = x[i][1]; p[i].copyInto(cov[i]) }
        time = timeMs
        return estimate()
    }

    /** Starts over at this fix (first fix, after a pause or a GPS gap). */
    fun reset(lat: Double, lng: Double, accuracy: Double, timeMs: Long, speed: Double? = null, bearing: Double? = null): Estimate {
        originLat = lat; originLng = lng; cosLat = cos(Math.toRadians(lat))
        val known = velocity(speed, bearing)
        val v = known ?: doubleArrayOf(0.0, 0.0)
        val pv = accuracy * accuracy
        // Unknown velocity (no speed, or moving with no bearing) starts with a wide (5 m/s) uncertainty
        val vv = if (known == null) 25.0 else VELOCITY_SIGMA * VELOCITY_SIGMA
        for (i in 0..1) { pos[i] = 0.0; vel[i] = v[i]; doubleArrayOf(pv, 0.0, 0.0, vv).copyInto(cov[i]) }
        time = timeMs
        rejects = 0
        started = true
        return estimate()
    }

    private fun estimate() = Estimate(
        originLat + pos[1] / M_PER_DEG,
        originLng + pos[0] / (M_PER_DEG * cosLat),
        sqrt(vel[0] * vel[0] + vel[1] * vel[1]),
    )
}

class RunEngine(val config: RunConfig, now: Long) {

    enum class Status { RUNNING, PAUSED, FINISHED }

    companion object {
        const val GAP_THRESHOLD_MS = 10_000L
        const val MAX_SPEED_MPS = 12.5
        const val MAX_ACCURACY_M = 20.0
        const val TIME_SERIES_INTERVAL_M = 100.0
        const val GUIDED_COUNTDOWN_MS = 5_000L
        const val STEP_SAMPLE_MS = 5_000L
        const val CADENCE_WINDOW_MS = 30_000L

        // Spoken ghost updates; same rules as ghostCue in analysis.js
        const val CUE_EVERY_M = 250.0
        const val CUE_MIN_INTERVAL_MS = 30_000L
        const val LEAD_HYSTERESIS_M = 5.0

        // GPS warnings
        const val GPS_LOST_MS = 30_000L
        const val GPS_FIRST_FIX_MS = 60_000L
        const val GPS_REMIND_MS = 300_000L

        /** How long "Want to keep going?" waits for an answer (moving time, so a pause holds it). */
        const val OFFER_MS = 15_000L

        fun spokenMetres(metres: Double): String {
            val m = abs(metres)
            if (m >= 1000) {
                val km = Math.round(m / 100) / 10.0
                val text = if (km % 1 == 0.0) km.toLong().toString() else km.toString()
                return "$text kilometre${if (km == 1.0) "" else "s"}"
            }
            val r = if (m < 100) Math.round(m / 5) * 5 else Math.round(m / 10) * 10
            return "${max(r, 5L)} metres"
        }

        val SEGMENT_NAMES = mapOf(
            "warmup" to "Warm up", "cooldown" to "Cool down", "run" to "Run",
            "sprint" to "Sprint", "jog" to "Jog", "walk" to "Walk", "rest" to "Rest",
            "play" to "Play", "stride" to "Stride",
        )

        fun segmentName(type: String) = SEGMENT_NAMES[type] ?: type

        fun segmentName(seg: GuidedSegment) = seg.label ?: segmentName(seg.type)

        fun distance(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
            val r = 6371000.0
            val dLat = Math.toRadians(lat2 - lat1)
            val dLon = Math.toRadians(lon2 - lon1)
            val a = sin(dLat / 2) * sin(dLat / 2) +
                cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2) * sin(dLon / 2)
            return r * 2 * atan2(sqrt(a), sqrt(1 - a))
        }

        fun formatTime(seconds: Long): String = "${seconds / 60}:${(seconds % 60).toString().padStart(2, '0')}"

        /** 1:05:09 for an hour or more, otherwise 54:27. */
        fun formatDuration(seconds: Long): String =
            if (seconds < 3600) formatTime(seconds) else "${seconds / 3600}:${formatTime(seconds % 3600).padStart(5, '0')}"

        fun ghostDistanceAtTime(ts: List<TimePoint>, elapsedMs: Long): Double {
            if (ts.isEmpty()) return 0.0
            for (i in ts.indices) {
                if (ts[i].time >= elapsedMs) {
                    if (i == 0) return if (ts[0].distance > 0) (elapsedMs.toDouble() / ts[0].time) * ts[0].distance else 0.0
                    val prev = ts[i - 1]
                    val next = ts[i]
                    val ratio = (elapsedMs - prev.time).toDouble() / (next.time - prev.time)
                    return prev.distance + ratio * (next.distance - prev.distance)
                }
            }
            return ts.last().distance
        }

        fun ghostTimeAtDistance(ts: List<TimePoint>, distance: Double): Double? {
            if (ts.isEmpty()) return null
            for (i in ts.indices) {
                if (ts[i].distance >= distance) {
                    if (i == 0) return if (ts[0].distance > 0) (distance / ts[0].distance) * ts[0].time else null
                    val prev = ts[i - 1]
                    val next = ts[i]
                    val ratio = (distance - prev.distance) / (next.distance - prev.distance)
                    return prev.time + ratio * (next.time - prev.time)
                }
            }
            return null
        }

        /** A kilometre's time against your usual for it: "8 seconds quicker than usual." */
        fun versusUsual(diffSec: Double): String {
            val s = abs(diffSec).roundToLong()
            if (s < 3) return "Right on your usual."
            val amount = if (s < 60) "$s seconds" else formatTime(s)
            return "$amount ${if (diffSec < 0) "quicker" else "slower"} than usual."
        }
    }

    var status = Status.RUNNING
        private set

    val startedAt = now

    /** Wall-clock start, shifted forward by every pause so `now - startTime` is moving time. */
    var startTime = now
        private set
    private var pausedAt = 0L
    var endTime: Long? = null
        private set

    var totalDistance = 0.0
        private set
    var estimatedDistance = 0.0
        private set
    var lastAccuracy: Double? = null
        private set

    /** The last element is the segment currently being drawn. */
    val pathSegments: MutableList<MutableList<LatLng>> = mutableListOf(mutableListOf())
    val gapCoords: MutableList<Pair<LatLng, LatLng>> = mutableListOf()
    val timeSeries: MutableList<TimePoint> = mutableListOf()
    val track: MutableList<TrackPoint> = mutableListOf()
    val raw: MutableList<RawFix> = mutableListOf()
    /** Steps taken since the start, sampled every [STEP_SAMPLE_MS]: (moving ms, steps). */
    val steps: MutableList<Pair<Long, Long>> = mutableListOf()
    private var stepBase: Long? = null
    private var stepCount = 0L
    /** Each pause: (moving ms when it started, how long it lasted in ms). */
    val pauses: MutableList<Pair<Long, Long>> = mutableListOf()
    /** Everything said during the run: (moving ms, phrase). */
    val coachLog: MutableList<Pair<Long, String>> = mutableListOf()

    // Latest speed/bearing straight from the GPS receiver (Doppler), for the AR view's direction of travel
    var lastSpeed: Double? = null
        private set
    var lastBearing: Double? = null
        private set
    var lastMotionAt: Long? = null
        private set

    // Smoothed speed (m/s) from the GPS filter and when it was last updated, for the live pace readout
    var currentSpeed: Double? = null
        private set
    var currentSpeedAt: Long? = null
        private set
    private var lastAltitude: Double? = null

    private var prevPosition: LatLng? = null
    private var lastFixTime = 0L
    private var lastRawFixTime: Long? = null
    private var filter: GpsFilter? = null
    private var nextMilestone = 1000.0
    private var lastMilestoneTime = now
    private var lastTimeSeriesDistance = 0.0
    private var lastTimeSeriesTime = 0L

    // Guided run: -1 while counting down, then the index of the current segment.
    var guidedIndex = -1
        private set
    var guidedCompleted = false
        private set
    private var guidedStarted = false
    private val announcedWarnings = mutableSetOf<Int>()
    // A session that opens with a distance (a race) counts from the off, with no countdown
    private var guidedStartMs = if (config.guided?.firstOrNull()?.distanceM != null) 0L else GUIDED_COUNTDOWN_MS
    private var guidedStartDist = 0.0
    /**
     * When each guided segment began (moving ms), then when the last one ended. Segments
     * by distance end whenever you've covered it, so the run's report needs these.
     */
    val guidedMarks: MutableList<Long> = mutableListOf()
    val guidedByDistance = config.guided.orEmpty().any { it.distanceM != null }
    /** Race day: kilometre by kilometre against a target, until you stop it yourself at the line. */
    private val racing = config.guided?.lastOrNull()?.role == "race"

    /** Tune-In runs: coaches each segment's target pace (null for other runs). */
    val coach: PaceCoach? = if (PaceCoach.isCoached(config.guided)) PaceCoach(config.guided!!) else null

    /** Fun Runs: measures the games (null for other runs). */
    val funCoach: FunCoach? = if (FunCoach.isFun(config.guided)) FunCoach(config.guided!!, config.funRef ?: FunRef()) else null

    /** Where the run stood when its workout or race ended, while [OFFER_MS] runs: what's kept if you don't run on. */
    private class Ending(
        val elapsedMs: Long, val at: Long, val distance: Double, val estimated: Double,
        val segments: Int, val lastSegmentPoints: Int, val gaps: Int,
    )

    private var ending: Ending? = null

    /** Ms left to say you want to keep going, or null when that isn't being asked. */
    fun offerRemainingMs(now: Long): Long? = ending?.let { max(0L, it.elapsedMs + OFFER_MS - elapsedMs(now)) }

    private val stepsOrNull get() = if (stepBase != null) stepCount else null

    // Ghost race result: null while racing, true/false once you cross the target.
    var ghostWon: Boolean? = null
        private set

    // Spoken ghost update state
    private var cueDistance = 0.0
    private var cueGap = 0.0
    private var cueAt = now
    private var cueLeader: String? = null
    private var ghostDoneAnnounced = false

    /** No usable fix for a while: the distance has stopped counting. */
    var gpsLost = false
        private set
    private var lastUsableFixAt = now
    private var everFixed = false
    private var gpsSaidAt = 0L
    /** Fixes were too poor to use since the last point drawn, so the next stretch is an estimate. */
    private var blindSincePoint = false
    private var gpsBackPending = false

    val pointCount get() = pathSegments.sumOf { it.size }
    val lastPoint get() = pathSegments.lastOrNull { it.isNotEmpty() }?.last()

    fun elapsedMs(now: Long): Long = when (status) {
        Status.RUNNING -> now - startTime
        Status.PAUSED -> pausedAt - startTime
        Status.FINISHED -> (endTime ?: now) - startTime
    }

    fun pause(now: Long) {
        if (status != Status.RUNNING) return
        pausedAt = now
        status = Status.PAUSED
    }

    fun resume(now: Long) {
        if (status != Status.PAUSED) return
        pauses.add((pausedAt - startTime) to (now - pausedAt))
        startTime += now - pausedAt
        lastMilestoneTime += now - pausedAt
        prevPosition = null
        filter = null
        lastRawFixTime = null
        // The wait for GPS starts over
        lastUsableFixAt = now
        gpsLost = false
        gpsBackPending = false
        status = Status.RUNNING
    }

    /** What [restore] needs, alongside the lists. */
    fun state() = EngineState(
        nextMilestone, lastMilestoneTime - startTime, lastTimeSeriesDistance, lastTimeSeriesTime, stepCount,
        guidedIndex, guidedStarted, guidedCompleted, ghostWon, cueDistance, cueGap, cueAt - startTime, cueLeader,
        ghostDoneAnnounced, everFixed, if (status == Status.PAUSED) pausedAt else 0L, guidedStartMs, guidedStartDist,
    )

    /**
     * Carries on with a run the app lost, [elapsedMs] of moving time in, last saved
     * at [savedAt]. It comes back paused from that moment, so the time the app was
     * gone counts as a pause, and the next fix after resuming starts a new segment.
     * The lists are filled by the caller (RunJson.restore).
     */
    fun restore(s: EngineState, elapsedMs: Long, savedAt: Long, distance: Double, estimated: Double) {
        pausedAt = if (s.pausedAt > 0) s.pausedAt else savedAt
        startTime = pausedAt - elapsedMs
        status = Status.PAUSED
        totalDistance = distance
        estimatedDistance = estimated
        nextMilestone = s.nextMilestone
        lastMilestoneTime = startTime + s.splitStartMs
        lastTimeSeriesDistance = s.lastTimeSeriesDistance
        lastTimeSeriesTime = s.lastTimeSeriesMs
        stepCount = s.stepCount
        guidedIndex = s.guidedIndex
        guidedStarted = s.guidedStarted
        guidedCompleted = s.guidedCompleted
        guidedStartMs = s.guidedStartMs
            ?: (GUIDED_COUNTDOWN_MS + config.guided.orEmpty().take(max(0, s.guidedIndex)).sumOf { it.durationSec * 1000L })
        guidedStartDist = s.guidedStartDist
        ghostWon = s.ghostWon
        cueDistance = s.cueDistance
        cueGap = s.cueGap
        cueAt = startTime + s.cueAtMs
        cueLeader = s.cueLeader
        ghostDoneAnnounced = s.ghostDoneAnnounced
        everFixed = s.everFixed
    }

    /** The workout or race is over: ends the run, or asks whether to run on. Returns what to say. */
    private fun workoutOver(now: Long): List<String> {
        if (!config.keepGoing) {
            finish(now)
            return emptyList()
        }
        ending = Ending(
            elapsedMs(now), now, totalDistance, estimatedDistance,
            pathSegments.size, pathSegments.last().size, gapCoords.size,
        )
        return listOf("Want to keep going? You have ${OFFER_MS / 1000} seconds to tap Keep going.")
    }

    /** Runs on after the workout, uncoached. Returns what to say; empty if it wasn't being asked. */
    fun keepGoing(now: Long): List<String> {
        if (ending == null || status == Status.FINISHED) return emptyList()
        ending = null
        return logged(listOf("Keep going. It's just you now."), now)
    }

    /** Ends the run where its workout ended, dropping what was recorded while asking. */
    private fun finishAt(end: Ending) {
        ending = null
        val ms = end.elapsedMs
        while (pathSegments.size > end.segments) pathSegments.removeAt(pathSegments.size - 1)
        pathSegments.last().let { while (it.size > end.lastSegmentPoints) it.removeAt(it.size - 1) }
        while (gapCoords.size > end.gaps) gapCoords.removeAt(gapCoords.size - 1)
        timeSeries.removeAll { it.time > ms }
        track.removeAll { it.time > ms }
        raw.removeAll { it.time > ms }
        steps.removeAll { it.first > ms }
        pauses.removeAll { it.first >= ms }
        coachLog.removeAll { it.first > ms }
        totalDistance = end.distance
        estimatedDistance = end.estimated
        startTime = end.at - ms
        endTime = end.at
        status = Status.FINISHED
    }

    fun finish(now: Long) {
        if (status == Status.FINISHED) return
        ending?.let { return finishAt(it) }
        if (status == Status.PAUSED) {
            pauses.add((pausedAt - startTime) to (now - pausedAt))
            startTime += now - pausedAt
        }
        // A run stopped early still records how its last part went
        coach?.finish(now - startTime, totalDistance)
        funCoach?.finish(now - startTime, totalDistance, stepsOrNull)
        endTime = now
        status = Status.FINISHED
    }

    /**
     * Feeds one raw GPS fix, with the receiver's speed (m/s) and bearing (degrees)
     * when it has them. Returns phrases to speak.
     */
    fun onLocation(
        rawLat: Double, rawLon: Double, accuracy: Double, now: Long,
        speed: Double? = null, bearing: Double? = null, altitude: Double? = null,
    ): List<String> {
        if (status != Status.RUNNING) return emptyList()
        raw.add(RawFix(now - startTime, rawLat, rawLon, accuracy.takeIf { it.isFinite() && it < 1e6 }, altitude, speed, bearing))
        lastAltitude = altitude
        val rawGapStart = lastRawFixTime
        lastRawFixTime = now
        lastAccuracy = accuracy
        if (accuracy > MAX_ACCURACY_M) return emptyList()
        // No fix good enough for a while: the filter carries on, but the line across is a guess
        if (everFixed && now - lastUsableFixAt > GAP_THRESHOLD_MS) blindSincePoint = true
        lastUsableFixAt = now
        everFixed = true
        if (gpsLost) {
            gpsLost = false
            gpsBackPending = true // said on the next tick, whatever becomes of this fix
        }
        lastSpeed = speed
        lastBearing = bearing
        lastMotionAt = now

        // After a GPS gap the old velocity says nothing about where you are now
        val f = filter?.takeUnless { rawGapStart != null && now - rawGapStart > GAP_THRESHOLD_MS }
            ?: GpsFilter().also { filter = it }
        val filtered = f.update(rawLat, rawLon, accuracy, now, speed, bearing)
            ?: return emptyList() // a glitch, far from where the filter expects you
        val lat = filtered.lat
        val lon = filtered.lng
        currentSpeed = filtered.speed
        currentSpeedAt = now
        val point = LatLng(lat, lon)
        val current = pathSegments.last()

        val prev = prevPosition
        if (prev == null) {
            // First fix of the run, or first fix after resuming from pause
            blindSincePoint = false
            lastFixTime = now
            if (current.isNotEmpty()) pathSegments.add(mutableListOf())
            pathSegments.last().add(point)
            prevPosition = point
            addTrackPoint(now, point, speed, bearing)
            return emptyList()
        }

        val dist = distance(prev.lat, prev.lng, lat, lon)
        val dt = (now - lastFixTime) / 1000.0
        val isGap = now - (rawGapStart ?: lastFixTime) > GAP_THRESHOLD_MS

        if (dt > 0 && dist / dt > MAX_SPEED_MPS) {
            // After a long gap a bad first fix could otherwise poison every later
            // one; start a fresh segment without counting distance.
            if (isGap) {
                pathSegments.add(mutableListOf(point))
                blindSincePoint = false
                prevPosition = point
                lastFixTime = now
                addTrackPoint(now, point, speed, bearing)
            }
            return emptyList()
        }
        if (!isGap && dist < 3) return emptyList()

        lastFixTime = now
        if ((isGap || blindSincePoint) && current.isNotEmpty()) {
            blindSincePoint = false
            gapCoords.add(current.last() to point)
            pathSegments.add(mutableListOf(point))
            estimatedDistance += dist
        } else {
            current.add(point)
        }
        prevPosition = point
        totalDistance += dist
        addTrackPoint(now, point, speed, bearing)

        val currentTimeMs = now - startTime
        val instantPace = if (dt > 0 && dist > 0) dt / (dist / 1000) else 0.0

        if (totalDistance - lastTimeSeriesDistance >= TIME_SERIES_INTERVAL_M) {
            val bucket = floor(totalDistance / TIME_SERIES_INTERVAL_M) * TIME_SERIES_INTERVAL_M
            timeSeries.add(TimePoint(bucket, currentTimeMs, lat, lon, instantPace))
            lastTimeSeriesDistance = bucket
        }
        if (currentTimeMs - lastTimeSeriesTime >= 60_000) {
            val alreadyRecorded = timeSeries.isNotEmpty() && abs(timeSeries.last().time - currentTimeMs) < 5000
            if (!alreadyRecorded) timeSeries.add(TimePoint(totalDistance, currentTimeMs, lat, lon, instantPace))
            lastTimeSeriesTime = currentTimeMs
        }

        val speech = mutableListOf<String>()
        if (totalDistance >= nextMilestone) { tone(Tones.KM); speech += milestoneMessage(now) }
        speech += checkGhost(now)
        ghostCue(now)?.let { speech += it }
        return logged(speech, now)
    }

    /**
     * The phone's step counter (steps since boot). Keeps steps since the start,
     * sampled every few seconds, for cadence.
     */
    fun onSteps(sinceBoot: Long, now: Long) {
        val base = stepBase
        if (base == null || sinceBoot < base) {
            // First reading, or the counter reset (reboot): carry on from where we were
            stepBase = sinceBoot - stepCount
            return
        }
        if (status != Status.RUNNING) {
            // Steps while paused don't count
            stepBase = sinceBoot - stepCount
            return
        }
        stepCount = sinceBoot - base
        val t = now - startTime
        if (steps.isEmpty() || t - steps.last().first >= STEP_SAMPLE_MS) steps.add(t to stepCount)
    }

    /** Steps per minute over the last 30 s, or null without a step counter. */
    fun cadence(now: Long): Double? {
        if (steps.size < 2) return null
        val last = steps.last()
        if (elapsedMs(now) - last.first > 15_000) return null
        val from = steps.lastOrNull { it.first <= last.first - CADENCE_WINDOW_MS } ?: steps.first()
        val dt = last.first - from.first
        return if (dt >= 15_000) (last.second - from.second) * 60_000.0 / dt else null
    }

    private fun logged(speech: List<String>, now: Long): List<String> {
        val t = elapsedMs(now)
        speech.forEach { coachLog.add(t to it) }
        return speech
    }

    /** Called on a timer (~500 ms) to drive guided segments and the ghost finish. */
    fun tick(now: Long): List<String> {
        if (status == Status.FINISHED) return emptyList()
        val speech = mutableListOf<String>()
        speech += checkGhost(now)
        if (status == Status.RUNNING && offerRemainingMs(now) == 0L) {
            finish(now)
            speech += "Run finished."
        }
        if (status == Status.RUNNING) speech += tickGuided(now)
        if (status == Status.RUNNING) gpsCue(now)?.let { speech += it }
        return logged(speech, now)
    }

    private fun gpsCue(now: Long): String? {
        if (gpsBackPending) {
            gpsBackPending = false
            return "GPS is back."
        }
        if (gpsLost) {
            if (now - gpsSaidAt < GPS_REMIND_MS) return null
        } else if (now - lastUsableFixAt < (if (everFixed) GPS_LOST_MS else GPS_FIRST_FIX_MS)) {
            return null
        }
        gpsLost = true
        gpsSaidAt = now
        return if (everFixed) "GPS signal lost. Distance isn't counting." else "Still no GPS. Distance isn't counting yet."
    }

    /** Location was switched off on the phone. Returns what to say. */
    fun onGpsOff(now: Long): List<String> {
        if (status != Status.RUNNING) return emptyList()
        gpsLost = true
        gpsSaidAt = now
        gpsBackPending = false
        return logged(listOf("Location is switched off. Turn it on to keep tracking your distance."), now)
    }

    /** Whether the pace coach is running right now. */
    val coachActive get() = coach?.active == true && status != Status.FINISHED && !guidedCompleted

    /** Guided-run display state: segment index (-1 = get ready) and ms left in it. */
    fun guidedRemainingMs(now: Long): Long {
        val segments = config.guided ?: return 0
        val elapsed = elapsedMs(now)
        if (guidedIndex < 0) return max(0, guidedStartMs - elapsed)
        val seg = segments.getOrNull(guidedIndex) ?: return 0
        val metres = guidedRemainingM() ?: return max(0, guidedStartMs + seg.durationSec * 1000L - elapsed)
        // By distance: about how long the rest should take
        return (metres / seg.distanceM!! * seg.durationSec * 1000).roundToLong()
    }

    /** Metres left in the current segment, or null when it goes by time. */
    fun guidedRemainingM(): Double? {
        val metres = config.guided?.getOrNull(guidedIndex)?.distanceM ?: return null
        return max(0.0, guidedStartDist + metres - totalDistance)
    }

    /** What's left of the current segment, to show: "240 m" or "1:25". */
    fun guidedLeft(now: Long): String =
        guidedRemainingM()?.let { "${(it / 10).roundToLong() * 10} m" } ?: formatTime(guidedRemainingMs(now) / 1000)

    /** When and where (moving ms, metres) the segment being run ended, or null if it hasn't. */
    private fun segmentEnd(seg: GuidedSegment, elapsed: Long): Pair<Long, Double>? {
        val timeUp = guidedStartMs + seg.durationSec * 1000L
        val metres = seg.distanceM ?: return if (elapsed >= timeUp) timeUp to totalDistance else null
        val end = guidedStartDist + metres
        if (totalDistance >= end) return crossedAt(end, elapsed) to end
        // No GPS to measure it by: go by the time it should take. A race waits for the signal instead
        return if (gpsLost && seg.role != "race" && elapsed >= timeUp) elapsed to totalDistance else null
    }

    /** The moment you passed [metres], between the two fixes either side of it. */
    private fun crossedAt(metres: Double, elapsed: Long): Long {
        val i = track.indexOfLast { it.distance < metres }
        val a = track.getOrNull(i) ?: return elapsed
        val b = track.getOrNull(i + 1) ?: return elapsed
        return (a.time + (b.time - a.time) * (metres - a.distance) / (b.distance - a.distance)).roundToLong().coerceIn(guidedStartMs, elapsed)
    }

    /** When a race at its target paces passes [metres], in ms. */
    private fun raceTargetAt(metres: Double): Double {
        var left = metres
        var ms = 0.0
        for (s in config.guided.orEmpty()) {
            val d = minOf(left, s.distanceM ?: return ms)
            ms += d * (s.pace ?: return ms)
            left -= d
        }
        return ms
    }

    private fun raceFinished(elapsed: Long): String {
        val metres = config.guided.orEmpty().sumOf { it.distanceM ?: 0.0 }
        return "That's ${spokenMetres(metres)} by GPS, in ${PaceCoach.spokenSeconds((elapsed / 1000.0).roundToLong().toInt())}. " +
            "Keep going to the line, then hold Finish."
    }

    private fun tickGuided(now: Long): List<String> {
        val segments = config.guided ?: return emptyList()
        if (guidedCompleted || segments.isEmpty()) return emptyList()
        val speech = mutableListOf<String>()
        if (!guidedStarted) {
            guidedStarted = true
            if (guidedStartMs > 0) speech += "Get ready. Starting in 5 seconds."
        }

        val elapsed = elapsedMs(now)
        var index = guidedIndex
        if (index < 0 && elapsed >= guidedStartMs) {
            index = 0
            guidedMarks += guidedStartMs
        }
        while (index in segments.indices) {
            val (endMs, endDist) = segmentEnd(segments[index], elapsed) ?: break
            guidedStartMs = endMs
            guidedStartDist = endDist
            guidedMarks += endMs
            index++
        }
        if (index >= segments.size) {
            guidedIndex = segments.size
            guidedCompleted = true
            coach?.finish(elapsed, totalDistance)
            funCoach?.finish(elapsed, totalDistance, stepsOrNull)?.let { speech += it }
            // GPS seldom agrees with a race's own measuring: the run goes on until you stop it at the line
            if (racing) {
                speech += raceFinished(guidedStartMs)
                return speech
            }
            speech += "Workout complete! Great job!"
            speech += workoutOver(now)
            return speech
        }
        if (index != guidedIndex) {
            guidedIndex = index
            announcedWarnings.clear()
            if (index >= 0) {
                // The pace coach announces its own segments, with their pace
                val coached = coach?.startSegment(index, elapsed, totalDistance).orEmpty()
                val game = funCoach?.startSegment(index, elapsed, totalDistance, stepsOrNull)
                // In a race the kilometre's own tone has just played
                if (!racing || index == 0) tone(Tones.forSegment(segments[index]))
                game?.first?.let { speech += it }
                speech += coached.ifEmpty { listOf(segmentAnnouncement(segments[index])) }
                game?.second?.let { speech += it }
            }
        }
        if (index < 0) return speech
        coach?.let { speech += it.tick(elapsed, totalDistance, cadence(now)) }
        funCoach?.let { speech += it.tick(elapsed, totalDistance) }

        val seg = segments[index]
        val metresLeft = guidedRemainingM()
        if (metresLeft != null) {
            val at = if (!racing) 100 else if (index == segments.lastIndex) 400 else return speech
            if (metresLeft <= at && seg.distanceM!! >= 3 * at.coerceAtMost(100) && announcedWarnings.add(at)) {
                speech += if (racing) "400 metres to go. Everything you've got." else "100 metres to go."
            }
            return speech
        }
        val remaining = (guidedStartMs + seg.durationSec * 1000L - elapsed) / 1000.0
        val warnings = listOf(10 to 20, 3 to 10, 2 to 10, 1 to 10)
        for ((at, minDuration) in warnings) {
            if (remaining <= at && remaining > at - 1 && seg.durationSec > minDuration && announcedWarnings.add(at)) {
                speech += if (at == 10) "10 seconds" else "$at"
            }
        }
        return speech
    }

    private val tones = mutableListOf<String>()

    private fun tone(kind: String) { if (config.tones) tones += kind }

    /** Tones queued since the last call, to play before the speech that came with them. */
    fun takeTones(): List<String> = tones.toList().also { tones.clear() }

    private fun segmentAnnouncement(seg: GuidedSegment): String {
        seg.say?.let { return it }
        val d = seg.durationSec
        val durStr = if (seg.distanceM != null) spokenMetres(seg.distanceM) else if (d >= 60) {
            val mins = d / 60
            val secs = d % 60
            "$mins minute${if (mins > 1) "s" else ""}" + if (secs > 0) " $secs seconds" else ""
        } else "$d seconds"
        return "${segmentName(seg.type)}. ${seg.intensity}. $durStr."
    }

    private fun milestoneMessage(now: Long): String {
        // A gap can cross several kilometres at once; announce only the latest.
        val km = floor(totalDistance / 1000).toInt()
        val splitSec = ((now - lastMilestoneTime) / 1000.0).roundToLong()
        val kmCovered = km - (nextMilestone / 1000).toInt() + 1
        val elapsed = now - startTime
        var msg = if (kmCovered > 1) {
            "$km kilometers. ${formatTime((elapsed / 1000.0).roundToLong())} elapsed."
        } else {
            "You've completed $km kilometer${if (km > 1) "s" else ""} in ${formatTime(splitSec)}."
        }

        val ghost = config.ghost
        if (ghost != null && ghostWon == null) {
            val ghostTime = ghostTimeAtDistance(ghost.timeSeries, km * 1000.0)
            if (ghostTime != null) {
                val diffStr = formatTime((abs(ghostTime - elapsed) / 1000).roundToLong())
                if (elapsed < ghostTime) msg += " $diffStr ahead of your ghost."
                else if (elapsed > ghostTime) msg += " $diffStr behind your ghost."
            }
        } else if (racing && !guidedCompleted) {
            val diff = (elapsed - raceTargetAt(km * 1000.0)) / 1000
            msg += when {
                abs(diff) < 3 -> " Right on target."
                diff < 0 -> " ${PaceCoach.spokenSeconds(abs(diff).roundToLong().toInt())} ahead of target."
                else -> " ${PaceCoach.spokenSeconds(diff.roundToLong().toInt())} behind target."
            }
        } else if ((coach == null || guidedCompleted) && kmCovered == 1) {
            // Against your usual for this kilometre; not while the coach is giving you paces
            config.usualSplits?.getOrNull(km - 1)?.let { msg += " " + versusUsual(splitSec - it) }
        }

        nextMilestone = (km + 1) * 1000.0
        lastMilestoneTime = now
        return msg
    }

    private fun checkGhost(now: Long): List<String> {
        val ghost = config.ghost ?: return emptyList()
        if (ghostWon != null || status != Status.RUNNING) return emptyList()
        val target = ghost.targetMeters
        if (totalDistance < target) return emptyList()
        val ghostTime = ghostTimeAtDistance(ghost.timeSeries, target)
        val won = ghostTime != null && elapsedMs(now) < ghostTime
        ghostWon = won
        return listOf(if (won) "You beat your ghost!" else "Ghost wins. Great effort, keep training!") + workoutOver(now)
    }

    /** A spoken update on the ghost every ~250 m, and at once when the lead changes. */
    private fun ghostCue(now: Long): String? {
        val ghost = config.ghost ?: return null
        val target = ghost.targetMeters
        if (totalDistance >= target) return null
        val ghostDist = ghostDistanceAtTime(ghost.timeSeries, elapsedMs(now))
        if (ghostDist >= target) {
            if (ghostDoneAnnounced) return null
            ghostDoneAnnounced = true
            cueAt = now
            return "Your ghost has finished. ${spokenMetres(target - totalDistance)} to go."
        }
        val gap = totalDistance - ghostDist // > 0: you're ahead
        val leader = when {
            gap > LEAD_HYSTERESIS_M -> "you"
            gap < -LEAD_HYSTERESIS_M -> "ghost"
            else -> cueLeader
        }
        val changed = cueLeader != null && leader != cueLeader && totalDistance > 50
        cueLeader = leader
        if (changed) {
            cueDistance = totalDistance; cueGap = gap; cueAt = now
            return if (leader == "you") "You've overtaken your ghost!" else "Your ghost has overtaken you."
        }
        if (totalDistance - cueDistance < CUE_EVERY_M || now - cueAt < CUE_MIN_INTERVAL_MS) return null
        // The kilometre announcement already compares you with the ghost
        val intoKm = totalDistance % 1000
        if (intoKm < 60 || intoKm > 940) return null

        val msg = if (abs(gap) < LEAD_HYSTERESIS_M) {
            "Level with your ghost."
        } else {
            val change = abs(gap) - abs(cueGap)
            val sameSide = Math.signum(gap) == Math.signum(cueGap)
            val base = if (gap > 0) "Ghost ${spokenMetres(gap)} behind" else "Ghost ${spokenMetres(gap)} ahead"
            base + when {
                sameSide && change >= 5 -> if (gap > 0) ", you're pulling away." else ", and pulling away."
                sameSide && change <= -5 -> if (gap > 0) ", and closing." else ", you're closing in."
                else -> "."
            }
        }
        cueDistance = totalDistance; cueGap = gap; cueAt = now
        return msg
    }

    private fun addTrackPoint(now: Long, point: LatLng, speed: Double?, bearing: Double?) {
        track.add(TrackPoint(now - startTime, totalDistance, point.lat, point.lng, speed, bearing, lastAltitude))
    }
}
