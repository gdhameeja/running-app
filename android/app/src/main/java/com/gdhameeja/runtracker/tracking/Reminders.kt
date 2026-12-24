package com.gdhameeja.runtracker.tracking

import java.time.Instant
import java.time.ZoneId

/**
 * When a saved reminder should ring after the phone restarted, which wipes every alarm.
 * One that came due while the phone was off rings now if it's still worth saying.
 */
object Reminders {
    const val DAY_MS = 24 * 60 * 60 * 1000L
    const val WEEK_MS = 7 * DAY_MS

    /** The Monday after [at] (or as many later as it takes) that is still to come at [now]. */
    fun nextWeek(at: Long, now: Long): Long = if (at + WEEK_MS > now) at + WEEK_MS else at + ((now - at) / WEEK_MS + 1) * WEEK_MS

    /** The weekly report: a day late is still news, later than that waits for the next one. */
    fun reportAfterRestart(at: Long, now: Long): Long = when {
        at > now -> at
        now - at < DAY_MS -> now
        else -> nextWeek(at, now)
    }

    /** Today's session: any time that day; null once the day is over. */
    fun planAfterRestart(at: Long, now: Long, zone: ZoneId = ZoneId.systemDefault()): Long? {
        fun day(t: Long) = Instant.ofEpochMilli(t).atZone(zone).toLocalDate()
        return if (at > now) at else if (day(at) == day(now)) now else null
    }
}
