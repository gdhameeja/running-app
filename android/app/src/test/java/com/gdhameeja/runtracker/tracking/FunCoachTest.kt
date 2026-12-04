package com.gdhameeja.runtracker.tracking

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FunCoachTest {

    private fun game(kind: String, seconds: Int, chaser: String? = null) =
        GuidedSegment(if (kind == "chase") "stride" else "run", seconds, "", game = kind, chaser = chaser)

    private val easy = GuidedSegment("run", 60, "")

    /** Runs one segment at a steady pace (s/km, null = standing still), ticking every 500 ms. */
    private fun FunCoach.leg(index: Int, t0: Long, d0: Double, ms: Long, pace: Double?, steps0: Long? = null, spm: Int = 0): Triple<List<String>, Long, Double> {
        val (ended, after) = startSegment(index, t0, d0, steps0)
        val said = (ended + after).toMutableList()
        var t = t0
        while (t < t0 + ms) {
            said += tick(t, d0 + if (pace == null) 0.0 else (t - t0) / pace)
            t += 500
        }
        val d = d0 + if (pace == null) 0.0 else ms / pace
        return Triple(said, t0 + ms, d)
    }

    /**
     * A timeline: each part is (segment that starts with it or null, how long, pace s/km).
     * Ticks every 500 ms like the engine; returns everything said, in order.
     */
    private fun FunCoach.ride(vararg parts: Triple<Int?, Long, Double>): Pair<List<String>, Pair<Long, Double>> {
        val said = mutableListOf<String>()
        var t = 0L
        var d = 0.0
        for ((index, ms, pace) in parts) {
            if (index != null) startSegment(index, t, d).let { said += it.first + it.second }
            val end = t + ms
            while (t < end) {
                t += 500
                d += 500 / pace
                said += tick(t, d)
            }
        }
        return said to (t to d)
    }

    /** A burst as you run it: 4 s at your jog while the cue is said, then [pace] for its length, carried 4 s into the walk. */
    private fun burst(index: Int, pace: Double, jog: Double = 400.0, len: Long = 20_000) = arrayOf(
        Triple(index, 4_000L, jog), Triple(null, len - 4_000, pace),
        Triple(index + 1, 4_000L, pace), Triple(null, 56_000L, jog),
    )

    @Test
    fun burstsAnswerBack() {
        val c = FunCoach(listOf(game("burst", 20), easy, game("burst", 20), easy, game("burst", 20), easy), FunRef(bestBurst = 240.0))
        val (said, _) = c.ride(*burst(0, 250.0), *burst(2, 245.0), *burst(4, 235.0))
        assertEquals(listOf(
            "4 10 per kilometre. Nice.",
            "4 oh 5 per kilometre. 5 seconds quicker than the last one!",
            "3 55 per kilometre. Your quickest burst this month!",
        ), said)
        assertEquals(listOf(0, 2, 4), c.results.bursts.map { it.first })
        assertEquals(235.0, c.results.bursts[2].second, 0.6)
    }

    @Test
    fun burstTimedFromGoNotFromTheCue() {
        // Your Treasure Hunt: 4 s of jog at 7:15 while the cue is said, then about 4:15
        val c = FunCoach(listOf(game("burst", 15), easy))
        val (said, _) = c.ride(*burst(0, 255.0, jog = 435.0, len = 15_000))
        assertEquals("4 15 per kilometre. Nice.", said.single())
        // Timed from the cue, the jog would have counted: about 4:40
        val fromCue = 15_000.0 / (4_000 / 435.0 + 11_000 / 255.0)
        assertTrue(fromCue > 275)
    }

    @Test
    fun burstResultComesInTheWalk() {
        val c = FunCoach(listOf(game("burst", 20), easy))
        val first = c.startSegment(0, 0, 0.0)
        assertTrue(first.first.isEmpty())
        var d = 0.0
        var t = 0L
        while (t < 20_000) { t += 500; d += 500 / 250.0; assertTrue(c.tick(t, d).isEmpty()) }
        // The walk starts: nothing yet, then the result 4 s in
        assertTrue(c.startSegment(1, t, d).first.isEmpty())
        val heard = mutableListOf<Pair<Long, String>>()
        while (t < 30_000) { t += 500; d += 500 / 250.0; c.tick(t, d).forEach { heard += t to it } }
        assertEquals(24_000L, heard.single().first)
    }

    @Test
    fun runEndsBeforeABurstIsTimed() {
        // The run ends 2 s after the last burst: it's timed up to there
        val c = FunCoach(listOf(game("burst", 20)))
        val (said, end) = c.ride(Triple(0, 4_000L, 400.0), Triple(null, 16_000L, 240.0))
        assertTrue(said.isEmpty())
        val last = c.finish(end.first + 2_000, end.second + 2_000 / 240.0)
        assertEquals("4 minutes per kilometre. Nice.", last.single())
    }

    @Test
    fun chaseEscapedAndClose() {
        // Easy pace 6:00, so the zombie runs 25% quicker; you hold 6:00
        val c = FunCoach(listOf(game("chase", 60, "zombie"), easy), FunRef(easyPace = 360.0))
        val r = c.leg(0, 0, 0.0, 60_000, 360.0)
        assertTrue(r.first.contains("The zombie is right behind you! Go, go!"))
        assertTrue(r.first.contains("45 metres."))
        assertEquals(listOf("start", "close"), c.takeBuzz())
        val end = c.finish(r.second, r.third)
        assertEquals("You got away! Back to easy.", end[0])
        assertEquals(1, c.results.escaped)
        assertEquals(listOf("end"), c.takeBuzz())
    }

    @Test
    fun chaseCaught() {
        val c = FunCoach(listOf(game("chase", 60, "dog"), easy), FunRef(easyPace = 360.0))
        val r = c.leg(0, 0, 0.0, 60_000, null)
        assertTrue(r.first.contains("The dog caught you! Shake it off. You'll get away next time."))
        assertTrue(c.finish(r.second, r.third).isEmpty())
        assertEquals(1, c.results.caught)
        assertEquals(listOf("start", "close", "end"), c.takeBuzz())
    }

    @Test
    fun stepsCounted() {
        val c = FunCoach(listOf(game("steps", 10), easy), FunRef(bestSteps = 25))
        c.startSegment(0, 0, 0.0, 100)
        val said = c.finish(10_000, 30.0, 130)
        assertEquals("30 steps. That's 180 a minute! Your most yet!", said[0])
        assertTrue(c.takeBuzz().isEmpty())
    }

    @Test
    fun photoFinish() {
        // Timed from 4 s in, when you're going: 4 s of jog, then 16 s at 4:00
        val c = FunCoach(listOf(game("finish", 20)))
        val (_, end) = c.ride(Triple(0, 4_000L, 400.0), Triple(null, 16_000L, 240.0))
        assertEquals("Photo finish: 4 minutes per kilometre.", c.finish(end.first, end.second)[0])
        val again = FunCoach(listOf(game("finish", 20)), FunRef(bestFinish = 250.0))
        val (_, e2) = again.ride(Triple(0, 4_000L, 400.0), Triple(null, 16_000L, 240.0))
        assertEquals("Photo finish: 4 minutes per kilometre. Your best finish yet!", again.finish(e2.first, e2.second)[0])
    }

    @Test
    fun tooShortForGps() {
        val c = FunCoach(listOf(game("burst", 20)))
        val (said, end) = c.ride(Triple(0, 20_000L, 2_000.0))
        assertTrue(said.isEmpty() && c.finish(end.first, end.second).isEmpty())
        assertTrue(c.results.bursts.isEmpty())
    }
}
