package com.gdhameeja.runtracker.tracking

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.ZoneId
import java.time.ZonedDateTime

class RemindersTest {
    private val zone = ZoneId.of("Asia/Dubai")
    private fun at(day: Int, hour: Int) = ZonedDateTime.of(2026, 12, day, hour, 0, 0, 0, zone).toInstant().toEpochMilli()

    @Test
    fun remindersStillToComeKeepTheirTime() {
        assertEquals(at(28, 8), Reminders.reportAfterRestart(at(28, 8), at(26, 12)))
        assertEquals(at(26, 18), Reminders.planAfterRestart(at(26, 18), at(26, 12), zone))
    }

    @Test
    fun oneMissedWhileThePhoneWasOffRingsWhileItIsStillWorthSaying() {
        assertEquals(at(28, 11), Reminders.reportAfterRestart(at(28, 8), at(28, 11)))
        assertEquals(at(26, 21), Reminders.planAfterRestart(at(26, 18), at(26, 21), zone))
        assertNull("Yesterday's session isn't today's", Reminders.planAfterRestart(at(26, 18), at(27, 7), zone))
    }

    @Test
    fun anOldReportWaitsForTheNextMondayAtTheSameTime() {
        assertEquals(at(28, 8), Reminders.reportAfterRestart(at(7, 8), at(23, 12)))
        assertEquals("Rung a little late, the next one is still on Monday at 8", at(28, 8), Reminders.nextWeek(at(21, 8), at(21, 8) + 900_000))
    }
}
