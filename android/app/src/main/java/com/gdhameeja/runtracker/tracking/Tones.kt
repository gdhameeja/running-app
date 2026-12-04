package com.gdhameeja.runtracker.tracking

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

// Short sounds before the voice, so you know what's coming with music loud and
// the phone in a pocket: rising for a harder part, falling for a recovery, two
// level notes for a steady part, a tick at each kilometre. No vibration.
// On unless turned off in Settings (tones.js keeps the setting and plays a sample).
object Tones {
    const val WORK = "work"
    const val STEADY = "steady"
    const val RECOVER = "recover"
    const val KM = "km"

    private val WORK_ROLES = setOf("push", "surge", "hard", "tempo", "cruise", "race")
    private val RECOVER_ROLES = setOf("recover", "float")
    private val WORK_TYPES = setOf("sprint", "stride", "play")
    private val RECOVER_TYPES = setOf("jog", "walk", "rest")

    /** Which tone a guided segment starts with. */
    fun forSegment(seg: GuidedSegment): String {
        if (seg.game == "burst" || seg.game == "chase") return WORK
        seg.role?.let { role ->
            if (role in WORK_ROLES) return WORK
            if (role in RECOVER_ROLES) return RECOVER
            if (seg.type in RECOVER_TYPES) return RECOVER
            return STEADY
        }
        if (seg.type in WORK_TYPES) return WORK
        if (seg.type in RECOVER_TYPES) return RECOVER
        if (seg.type == "run" && seg.intensity.contains("hard", ignoreCase = true)) return WORK
        return STEADY
    }

    /** Notes as [Hz, ms]; a 0 Hz note is a gap. */
    fun notes(kind: String): List<Pair<Int, Int>> = when (kind) {
        WORK -> listOf(660 to 110, 0 to 40, 990 to 160)
        RECOVER -> listOf(880 to 110, 0 to 40, 550 to 180)
        STEADY -> listOf(740 to 110, 0 to 60, 740 to 110)
        KM -> listOf(1320 to 70)
        else -> emptyList()
    }

    /** How long a run of tones lasts, with a short gap between them. */
    fun durationMs(kinds: List<String>): Int =
        kinds.sumOf { k -> notes(k).sumOf { it.second } } + 120 * (kinds.size - 1).coerceAtLeast(0)
}

/** Plays [Tones] through the same audio route as the voice. */
class TonePlayer {
    private val rate = 22050
    private val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    fun play(kinds: List<String>) {
        if (kinds.isEmpty()) return
        val notes = kinds.flatMapIndexed { i, k -> (if (i > 0) listOf(0 to 120) else emptyList<Pair<Int, Int>>()) + Tones.notes(k) }
        val pcm = render(notes)
        try {
            val track = AudioTrack.Builder()
                .setAudioAttributes(attributes)
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(pcm.size * 2)
                .build()
            track.write(pcm, 0, pcm.size)
            track.setNotificationMarkerPosition(pcm.size)
            track.setPlaybackPositionUpdateListener(object : AudioTrack.OnPlaybackPositionUpdateListener {
                override fun onMarkerReached(t: AudioTrack) { t.release() }
                override fun onPeriodicNotification(t: AudioTrack) {}
            })
            track.play()
        } catch (e: Exception) { /* no audio: the voice still says it */ }
    }

    // Sine notes with a 10 ms fade in and out, so they don't click
    private fun render(notes: List<Pair<Int, Int>>): ShortArray {
        val out = ArrayList<Short>()
        for ((hz, ms) in notes) {
            val n = rate * ms / 1000
            val fade = min(rate / 100, n / 2)
            for (i in 0 until n) {
                val env = if (hz == 0) 0.0 else min(1.0, min(i, n - 1 - i).toDouble() / fade)
                out += (sin(2 * PI * hz * i / rate) * env * 0.5 * Short.MAX_VALUE).toInt().toShort()
            }
        }
        return out.toShortArray()
    }
}
