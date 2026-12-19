package com.gdhameeja.runtracker.tracking

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.VibratorManager
import android.os.Vibrator
import android.os.VibrationEffect
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.gdhameeja.runtracker.MainActivity
import com.gdhameeja.runtracker.R
import org.json.JSONObject
import java.io.File

// Foreground service that owns a run while it is in progress. Android keeps a
// foreground service with an ongoing notification alive with the screen off,
// so GPS, the run clock and voice cues keep working when the phone is locked.
// The web UI is just a viewer: it gets live updates through RunTrackerPlugin
// and re-syncs from getState() whenever it comes back to the foreground.
class RunTrackerService : Service(), LocationListener {

    companion object {
        private const val TAG = "RunTrackerService"
        const val ACTION_START = "start"
        const val ACTION_PAUSE = "pause"
        const val ACTION_RESUME = "resume"
        const val ACTION_STOP = "stop"
        const val ACTION_KEEP_GOING = "keepGoing"
        const val ACTION_RESTORE = "restore"
        private const val CHANNEL_ID = "run_tracking"
        private const val NOTIFICATION_ID = 1
        private const val TICK_MS = 500L
        private const val PERSIST_EVERY_MS = 10_000L
        /** How long the last announcement gets before the service stops anyway. */
        private const val SPEECH_DRAIN_MS = 15_000L

        /** The running service, if any. Only touched on the main thread. */
        var instance: RunTrackerService? = null
            private set

        /** Receives a summary on every fix and clock tick; set by RunTrackerPlugin. */
        var listener: ((JSONObject) -> Unit)? = null

        /** Config for the next ACTION_START (kept out of the Intent to avoid size limits). */
        var pendingConfig: RunConfig? = null

        /** The run to carry on with at the next ACTION_RESTORE. */
        var pendingRestore: RunEngine? = null

        fun snapshotFile(context: Context) = File(context.filesDir, "active_run.json")

        /** What the run started with, kept to carry on with it if the app is killed. */
        fun configFile(context: Context) = File(context.filesDir, "active_run_config.json")

        fun intent(context: Context, action: String) =
            Intent(context, RunTrackerService::class.java).setAction(action)
    }

    private val main = Handler(Looper.getMainLooper())
    private lateinit var locationManager: LocationManager
    private lateinit var speaker: Speaker
    private val tonePlayer = TonePlayer()
    private var wakeLock: PowerManager.WakeLock? = null

    var engine: RunEngine? = null
        private set
    private var lastPersist = 0L
    private var lastEmittedSecond = -1L
    private var shuttingDown = false
    private var runGeneration = 0
    /** The run as it ended is on disk, while it asks whether to keep going. */
    private var endingSaved = false

    private val ticker = object : Runnable {
        override fun run() {
            val e = engine ?: return
            val now = System.currentTimeMillis()
            speakAll(e.tick(now))
            if (settle(e, now)) return
            val second = e.elapsedMs(now) / 1000
            if (second != lastEmittedSecond) {
                lastEmittedSecond = second
                publish(now)
            }
            // Here, not per fix: with no GPS the clock still has to reach the disk
            if (e.status == RunEngine.Status.RUNNING && now - lastPersist >= PERSIST_EVERY_MS) persist(now)
            main.postDelayed(this, TICK_MS)
        }
    }

    /** After the engine moved on: ends the run if it's over (true), or saves it if it's asking to keep going. */
    private fun settle(e: RunEngine, now: Long): Boolean {
        if (e.status == RunEngine.Status.FINISHED) {
            finishRun()
            return true
        }
        if (e.offerRemainingMs(now) != null && !endingSaved) {
            persist(now)
            publish(now)
        }
        return false
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        speaker = Speaker(this)
        createChannel()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                val config = pendingConfig
                pendingConfig = null
                val busy = engine?.let { it.status != RunEngine.Status.FINISHED } ?: false
                if (config == null || busy) {
                    if (engine == null) stopSelf()
                    return START_NOT_STICKY
                }
                startRun(config)
            }
            ACTION_RESTORE -> {
                val restored = pendingRestore
                pendingRestore = null
                val busy = engine?.let { it.status != RunEngine.Status.FINISHED } ?: false
                if (restored == null || busy) {
                    if (engine == null) stopSelf()
                    return START_NOT_STICKY
                }
                // Paused: GPS starts when you tap Resume
                begin(restored, System.currentTimeMillis())
            }
            ACTION_PAUSE -> pauseRun()
            ACTION_RESUME -> resumeRun()
            ACTION_STOP -> stopRun()
            ACTION_KEEP_GOING -> keepGoing()
            else -> if (engine == null) stopSelf()
        }
        // Not sticky: if the process dies the web layer recovers the last snapshot
        // as an interrupted run instead of Android silently restarting tracking.
        return START_NOT_STICKY
    }

    private fun startRun(config: RunConfig) {
        val now = System.currentTimeMillis()
        begin(RunEngine(config, now), now)
        requestLocation()
    }

    private fun begin(e: RunEngine, now: Long) {
        engine = e
        shuttingDown = false
        endingSaved = false
        runGeneration++
        startInForeground(e, now)

        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RunTracker::run")
            .apply { acquire(6 * 60 * 60 * 1000L) }

        startSteps()
        persist(now)
        main.post(ticker)
    }

    fun pauseRun() {
        val e = engine ?: return
        val now = System.currentTimeMillis()
        e.pause(now)
        locationManager.removeUpdates(this)
        persist(now)
        publish(now)
    }

    fun resumeRun() {
        val e = engine ?: return
        if (e.status != RunEngine.Status.PAUSED) return
        val now = System.currentTimeMillis()
        e.resume(now)
        requestLocation()
        publish(now)
    }

    /** "Keep going" after the workout or race ended. Too late does nothing: the run is over. */
    fun keepGoing() {
        val e = engine ?: return
        val now = System.currentTimeMillis()
        val said = e.keepGoing(now)
        if (said.isEmpty()) return
        speakAll(said)
        resumeRun() // if it was paused while asking
        persist(now)
        publish(now)
    }

    /** Ends the run and returns its final snapshot. */
    fun stopRun(): JSONObject? {
        val e = engine ?: return null
        e.finish(System.currentTimeMillis())
        return finishRun()
    }

    private fun finishRun(): JSONObject? {
        val e = engine ?: return null
        if (shuttingDown) return RunJson.snapshot(e, System.currentTimeMillis())
        shuttingDown = true
        val now = System.currentTimeMillis()
        main.removeCallbacks(ticker)
        locationManager.removeUpdates(this)
        stopSteps()
        val snapshot = persist(now)
        publish(now)
        // Let the last announcement ("Workout complete!", ghost result) finish
        // before the service, and with it the TTS engine, goes away.
        val generation = runGeneration
        var stopped = false
        val stop = Runnable {
            // Not if a new run started meanwhile
            if (!stopped && generation == runGeneration) {
                stopped = true
                wakeLock?.let { if (it.isHeld) it.release() }
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
        speaker.whenIdle { stop.run() }
        // A stuck TTS engine must not leave the notification and wake lock behind
        main.postDelayed(stop, SPEECH_DRAIN_MS)
        return snapshot
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        locationManager.removeUpdates(this)
        stopSteps()
        engine?.let { if (it.status != RunEngine.Status.FINISHED) persist(System.currentTimeMillis()) }
        wakeLock?.let { if (it.isHeld) it.release() }
        speaker.shutdown()
        if (instance === this) instance = null
        super.onDestroy()
    }

    // ─── Location ────────────────────────────────────────────────────────────

    @SuppressLint("MissingPermission")
    private fun requestLocation() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            != PackageManager.PERMISSION_GRANTED
        ) {
            Log.w(TAG, "Location permission missing; run will not record distance")
            return
        }
        // Raw GPS at 1 Hz; RunEngine does its own filtering (accuracy gate, Kalman, outliers).
        locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this, Looper.getMainLooper())
    }

    override fun onLocationChanged(location: Location) {
        val e = engine ?: return
        val now = System.currentTimeMillis()
        val accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else Double.MAX_VALUE
        val speed = if (location.hasSpeed()) location.speed.toDouble() else null
        val bearing = if (location.hasBearing()) location.bearing.toDouble() else null
        val altitude = if (location.hasAltitude()) location.altitude else null
        speakAll(e.onLocation(location.latitude, location.longitude, accuracy, now, speed, bearing, altitude))
        if (settle(e, now)) return // crossed a ghost's finish line
        publish(now)
    }

    // ─── Step counter (cadence) ──────────────────────────────────────────────

    private val stepListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent) {
            engine?.onSteps(event.values[0].toLong(), System.currentTimeMillis())
        }
        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
    }

    private fun startSteps() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACTIVITY_RECOGNITION) != PackageManager.PERMISSION_GRANTED
        ) {
            Log.w(TAG, "Physical activity permission missing; no cadence")
            return
        }
        val sensors = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val counter = sensors.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) ?: return
        sensors.registerListener(stepListener, counter, SensorManager.SENSOR_DELAY_NORMAL)
    }

    private fun stopSteps() {
        (getSystemService(Context.SENSOR_SERVICE) as SensorManager).unregisterListener(stepListener)
    }

    @Deprecated("Deprecated in Java")
    override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {
        if (provider == LocationManager.GPS_PROVIDER) engine?.let { speakAll(it.onGpsOff(System.currentTimeMillis())) }
    }

    // ─── Output: voice, web layer, notification, disk ────────────────────────

    private fun speakAll(phrases: List<String>) {
        val tones = engine?.takeTones().orEmpty()
        if (tones.isNotEmpty()) {
            // Focus first, so the music ducks under the tone; the voice waits for it
            speaker.pause(Tones.durationMs(tones) + 150)
            tonePlayer.play(tones)
        }
        phrases.forEach(speaker::speak)
        engine?.funCoach?.takeBuzz()?.forEach(::vibrate)
    }

    /** Fun Run cues you can feel with music on: start, end, and the chaser closing in. */
    private fun vibrate(kind: String) {
        val pattern = when (kind) {
            "start" -> longArrayOf(0, 150, 100, 150)
            "close" -> longArrayOf(0, 80, 60, 80, 60, 80)
            else -> longArrayOf(0, 400)
        }
        try {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                getSystemService(VibratorManager::class.java).defaultVibrator
            } else {
                @Suppress("DEPRECATION") getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
            else @Suppress("DEPRECATION") vibrator.vibrate(pattern, -1)
        } catch (e: Exception) { /* no vibrator: the voice says it anyway */ }
    }

    private fun publish(now: Long) {
        val e = engine ?: return
        listener?.invoke(RunJson.summary(e, now))
        if (!shuttingDown) {
            getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification(e, now))
        }
    }

    private fun persist(now: Long): JSONObject {
        val e = engine!!
        val asking = e.offerRemainingMs(now) != null
        lastPersist = now
        // While it asks whether to keep going, the disk keeps the run as its workout ended
        if (asking && endingSaved) return RunJson.snapshot(e, now)
        val snapshot = if (asking) RunJson.ended(e, now) else RunJson.snapshot(e, now)
        endingSaved = asking
        try {
            val file = snapshotFile(this)
            val tmp = File(file.path + ".tmp")
            tmp.writeText(snapshot.toString())
            tmp.renameTo(file)
        } catch (ex: Exception) {
            Log.e(TAG, "Failed to persist run", ex)
        }
        return snapshot
    }

    private fun startInForeground(e: RunEngine, now: Long) {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(e, now), type)
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(CHANNEL_ID, "Run tracking", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shows your run while it is being recorded"
            setShowBadge(false)
        }
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    private fun buildNotification(e: RunEngine, now: Long): Notification {
        val elapsedSec = e.elapsedMs(now) / 1000
        val km = e.totalDistance / 1000
        val pace = if (e.totalDistance > 0) RunEngine.formatTime((elapsedSec / km).toLong()) else "--:--"
        val title = String.format("%.2f km · %s", km, RunEngine.formatTime(elapsedSec)) + if (e.gpsLost) " · no GPS" else ""
        var text = "$pace /km"
        val guided = e.config.guided
        if (guided != null && e.guidedIndex in guided.indices) {
            val seg = guided[e.guidedIndex]
            text += " · ${RunEngine.segmentName(seg)} ${RunEngine.formatTime(e.guidedRemainingMs(now) / 1000)} left"
        }
        if (e.status == RunEngine.Status.PAUSED) text = "Paused · $text"

        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            flags,
        )
        val paused = e.status == RunEngine.Status.PAUSED
        val toggle = PendingIntent.getService(this, 1, intent(this, if (paused) ACTION_RESUME else ACTION_PAUSE), flags)
        val stop = PendingIntent.getService(this, 2, intent(this, ACTION_STOP), flags)

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_run_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        val coach = e.coach
        if (!paused && e.coachActive && coach != null) {
            // Tune-In: what to aim for, and how you're doing, on the lock screen
            val aim = coach.instruction()
            val you = coach.now?.let { " · you ${PaceCoach.formatPace(it)}" } ?: ""
            val left = RunEngine.formatTime(e.guidedRemainingMs(now) / 1000)
            if (aim != null) builder.setContentText("$aim$you · $left left")
        }
        val offer = e.offerRemainingMs(now)
        if (offer != null) {
            val keep = PendingIntent.getService(this, 3, intent(this, ACTION_KEEP_GOING), flags)
            builder.setContentText("Keep going? ${(offer + 999) / 1000} s to decide" + if (paused) " · paused" else "")
                .addAction(0, "Keep going", keep)
        } else {
            builder.addAction(0, if (paused) "Resume" else "Pause", toggle)
        }
        builder.addAction(0, "Finish", stop)
        return builder.build()
    }
}
