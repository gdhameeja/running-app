package com.gdhameeja.runtracker.tracking

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Mirrors the RunTones tests in tests.js, so tones.js and Tones agree.
class TonesTest {

    private val t0 = 1_700_000_000_000L

    private fun seg(type: String, role: String? = null, intensity: String = "", game: String? = null) =
        GuidedSegment(type, 60, intensity, role = role, game = game)

    @Test
    fun segmentsGetTheirTone() {
        assertEquals(Tones.WORK, Tones.forSegment(seg("run", role = "push")))
        assertEquals(Tones.WORK, Tones.forSegment(seg("run", role = "cruise")))
        assertEquals(Tones.RECOVER, Tones.forSegment(seg("jog", role = "recover")))
        assertEquals(Tones.RECOVER, Tones.forSegment(seg("run", role = "float")))
        assertEquals(Tones.RECOVER, Tones.forSegment(seg("walk", role = "easy")))
        assertEquals(Tones.STEADY, Tones.forSegment(seg("run", role = "easy")))
        assertEquals(Tones.STEADY, Tones.forSegment(seg("warmup", role = "warmup")))
        // Courses without roles go by type, and by "hard" in the intensity
        assertEquals(Tones.WORK, Tones.forSegment(seg("sprint", intensity = "All-out effort")))
        assertEquals(Tones.WORK, Tones.forSegment(seg("run", intensity = "Comfortably hard — short phrases only")))
        assertEquals(Tones.STEADY, Tones.forSegment(seg("run", intensity = "Conversational pace")))
        assertEquals(Tones.RECOVER, Tones.forSegment(seg("rest", intensity = "Complete rest")))
        assertEquals(Tones.STEADY, Tones.forSegment(seg("cooldown", intensity = "Easy jog")))
        assertEquals(Tones.WORK, Tones.forSegment(seg("run", game = "burst")))
    }

    @Test
    fun durationCoversEveryNoteAndGap() {
        assertEquals(70, Tones.durationMs(listOf(Tones.KM)))
        assertEquals(310 + 120 + 70, Tones.durationMs(listOf(Tones.WORK, Tones.KM)))
        assertEquals(0, Tones.durationMs(emptyList()))
    }

    private fun idle(e: RunEngine, from: Long, ms: Long): Long {
        var t = from
        while (t < from + ms) { t += 500; e.tick(t) }
        return t
    }

    @Test
    fun engineQueuesATonePerSegmentChange() {
        val e = RunEngine(RunConfig(runId = 1, guided = listOf(seg("warmup", role = "warmup"), seg("run", role = "push"))), t0)
        val t = idle(e, t0, 5_500)
        assertEquals(listOf(Tones.STEADY), e.takeTones())
        assertTrue(e.takeTones().isEmpty())
        idle(e, t, 60_000)
        assertEquals(listOf(Tones.WORK), e.takeTones())
    }

    @Test
    fun noTonesWhenTurnedOff() {
        val e = RunEngine(RunConfig(runId = 1, guided = listOf(seg("run", role = "push")), tones = false), t0)
        idle(e, t0, 6_000)
        assertTrue(e.takeTones().isEmpty())
    }

    @Test
    fun aTickAtEachKilometre() {
        val e = RunEngine(RunConfig(runId = 1), t0)
        var lat = 52.0
        val km = mutableListOf<String>()
        for (i in 1..300) {
            lat += 3.5 / (6371000.0 * Math.PI / 180)
            e.onLocation(lat, 4.0, 5.0, t0 + i * 1000L)
            km += e.takeTones()
        }
        assertEquals(listOf(Tones.KM), km)
    }
}
