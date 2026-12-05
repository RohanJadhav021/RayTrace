package com.raytrace.raytrace

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.location.Geocoder
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.HapticFeedbackConstants
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.util.Locale

class MainActivity : FlutterActivity() {
    private lateinit var channel: MethodChannel
    private lateinit var tts: TextToSpeech
    private var ttsReady = false
    private var speech: SpeechRecognizer? = null
    private var listenResult: MethodChannel.Result? = null
    private var speakResult: MethodChannel.Result? = null
    private var photoResult: MethodChannel.Result? = null
    private var locationResult: MethodChannel.Result? = null
    private var listenLocale = "en-IN"
    private var pendingStation: String? = null
    private var locationListener: LocationListener? = null
    private var locationGeneration = 0
    private var utterance = 0

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        channel = MethodChannel(engine.dartExecutor.binaryMessenger, "raytrace/device")
        tts = TextToSpeech(this) { status -> ttsReady = status == TextToSpeech.SUCCESS }
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) = finishSpeech(id)
            @Deprecated("Android callback")
            override fun onError(id: String?) = finishSpeech(id)
        })
        channel.setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "loadSettings" -> {
                        val prefs = getSharedPreferences("raytrace", Context.MODE_PRIVATE)
                        result.success(prefs.all.filterValues { it is String })
                    }
                    "writeSetting" -> {
                        val key = call.argument<String>("key")
                        if (key !in setOf("savedJourney", "locale", "trustedPhone")) {
                            result.error("setting", "Unknown setting.", null)
                        } else {
                            val value = call.argument<String>("value")
                            getSharedPreferences("raytrace", Context.MODE_PRIVATE).edit()
                                .putString(key, value).apply()
                            result.success(null)
                        }
                    }
                    "stop" -> { stopVoice(); result.success(null) }
                    "listen" -> beginListen(call.arguments as String, result)
                    "speak" -> speak(call.argument<String>("text").orEmpty(), call.argument<String>("locale") ?: "en-IN", result)
                    "photo" -> takePhoto(result)
                    "dial" -> open(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", call.arguments as String, null)), result)
                    "maps" -> open(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(call.arguments as String))), result)
                    "tickets" -> open(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.punemetrorail.org/")), result)
                    "notify" -> { notifyJourney(call.arguments as String); result.success(null) }
                    "reminder" -> configureReminder(call.arguments as String, result)
                    "stopReminder" -> { clearReminder(); result.success(null) }
                    else -> result.notImplemented()
                }
            } catch (_: Exception) {
                result.error("unavailable", "This device action is unavailable.", null)
            }
        }
    }

    private fun finishSpeech(id: String?) = runOnUiThread {
        if (id == utterance.toString()) {
            val result = speakResult
            speakResult = null
            result?.success(null)
        }
    }

    private fun stopVoice() {
        utterance++
        val oldSpeak = speakResult
        speakResult = null
        tts.stop()
        oldSpeak?.success(null)
        val oldListen = listenResult
        listenResult = null
        speech?.cancel()
        speech?.destroy()
        speech = null
        oldListen?.success(null)
    }

    private fun speak(text: String, language: String, result: MethodChannel.Result) {
        stopVoice()
        if (!ttsReady) { result.success(null); return }
        if (tts.setLanguage(Locale.forLanguageTag(language)) < 0) {
            tts.setLanguage(Locale.forLanguageTag("en-IN"))
        }
        speakResult = result
        val id = (++utterance).toString()
        if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) == TextToSpeech.ERROR) {
            finishSpeech(id)
        } else {
            window.decorView.postDelayed({ finishSpeech(id) }, 25000)
        }
    }

    private fun beginListen(language: String, result: MethodChannel.Result) {
        stopVoice()
        if (!SpeechRecognizer.isRecognitionAvailable(this)) { result.success(null); return }
        listenResult = result
        listenLocale = language
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 21)
        } else {
            startRecognizer()
        }
    }

    private fun startRecognizer() {
        if (listenResult == null) return
        val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
        speech = recognizer
        fun finish(value: String?) {
            if (speech !== recognizer) return
            val result = listenResult
            listenResult = null
            speech = null
            recognizer.destroy()
            result?.success(value)
        }
        recognizer.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(value: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onError(error: Int) = finish(null)
            override fun onResults(results: Bundle?) =
                finish(results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull())
            override fun onPartialResults(results: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        try {
            recognizer.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, listenLocale)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            })
        } catch (_: Exception) {
            finish(null)
        }
        window.decorView.postDelayed({ finish(null) }, 18000)
    }

    private fun takePhoto(result: MethodChannel.Result) {
        if (photoResult != null) { result.success(null); return }
        try {
            photoResult = result
            startActivityForResult(Intent(MediaStore.ACTION_IMAGE_CAPTURE), 22)
        } catch (_: Exception) {
            photoResult = null
            result.success(null)
        }
    }

    @Deprecated("Activity result bridge")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != 22) return
        val result = photoResult
        photoResult = null
        @Suppress("DEPRECATION")
        val bitmap = if (resultCode == RESULT_OK) data?.extras?.get("data") as? Bitmap else null
        val bytes = bitmap?.let {
            ByteArrayOutputStream().use { stream ->
                it.compress(Bitmap.CompressFormat.JPEG, 88, stream)
                stream.toByteArray()
            }
        }
        result?.success(bytes)
    }

    private fun open(intent: Intent, result: MethodChannel.Result) {
        try { startActivity(intent); result.success(true) }
        catch (_: Exception) { result.success(false) }
    }

    private fun notifyJourney(text: String, askPermission: Boolean = true) {
        window.decorView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            if (askPermission && !getPreferences(Context.MODE_PRIVATE).getBoolean("notificationAsked", false)) {
                getPreferences(Context.MODE_PRIVATE).edit().putBoolean("notificationAsked", true).apply()
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 24)
            }
            return
        }
        val manager = getSystemService(NotificationManager::class.java)
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel("journey", "Metro journey", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    enableVibration(true)
                }
            )
            Notification.Builder(this, "journey")
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        manager.notify(1, builder
            .setContentTitle("RayTrace metro journey")
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setSmallIcon(android.R.drawable.ic_dialog_map)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .build())
    }

    private fun configureReminder(station: String, result: MethodChannel.Result) {
        clearReminder()
        locationResult = result
        pendingStation = station
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 23)
        } else {
            locateStation()
        }
    }

    private fun finishLocation(result: MethodChannel.Result, value: Boolean) {
        if (result !== locationResult) return
        locationResult = null
        pendingStation = null
        result.success(value)
    }

    private fun locateStation() {
        val station = pendingStation ?: return
        val result = locationResult ?: return
        val generation = locationGeneration
        window.decorView.postDelayed({ finishLocation(result, false) }, 10000)
        Thread {
            @Suppress("DEPRECATION")
            val target = try {
                Geocoder(this, Locale.ENGLISH).getFromLocationName(
                    "${station} Pune Metro Station", 1, 18.40, 73.68, 18.72, 74.04
                )?.firstOrNull()?.takeIf {
                    it.latitude in 18.40..18.72 && it.longitude in 73.68..74.04 &&
                        it.getAddressLine(0)?.contains(station, ignoreCase = true) == true
                }
            } catch (_: Exception) { null }
            runOnUiThread {
                if (generation != locationGeneration || result !== locationResult) return@runOnUiThread
                if (target == null) { finishLocation(result, false); return@runOnUiThread }
                val manager = getSystemService(LocationManager::class.java)
                val listener = object : LocationListener {
                    override fun onLocationChanged(location: Location) {
                        if (generation != locationGeneration || !location.hasAccuracy() || location.accuracy > 80) return
                        val distance = FloatArray(1)
                        Location.distanceBetween(location.latitude, location.longitude, target.latitude, target.longitude, distance)
                        if (distance[0] <= 200) {
                            clearReminder()
                            notifyJourney("Nearby station reminder for ${station}. Check station signs.", false)
                            channel.invokeMethod("nearStation", station)
                        }
                    }
                    override fun onProviderEnabled(provider: String) {}
                    override fun onProviderDisabled(provider: String) {}
                    @Deprecated("Legacy Android callback")
                    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                }
                locationListener = listener
                try {
                    if (!manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                        clearReminder()
                        return@runOnUiThread
                    }
                    manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 4000L, 15f, listener)
                    finishLocation(result, true)
                } catch (_: Exception) { clearReminder() }
            }
        }.start()
    }

    private fun clearReminder() {
        locationGeneration++
        locationListener?.let { getSystemService(LocationManager::class.java).removeUpdates(it) }
        locationListener = null
        locationResult?.let { finishLocation(it, false) }
        pendingStation = null
    }

    @Deprecated("Runtime permission bridge")
    override fun onRequestPermissionsResult(code: Int, permissions: Array<String>, grants: IntArray) {
        super.onRequestPermissionsResult(code, permissions, grants)
        when (code) {
            21 -> if (grants.firstOrNull() == PackageManager.PERMISSION_GRANTED) startRecognizer() else stopVoice()
            23 -> if (grants.firstOrNull() == PackageManager.PERMISSION_GRANTED) locateStation() else clearReminder()
        }
    }

    override fun onStop() {
        if (::tts.isInitialized) stopVoice()
        if (locationListener != null) {
            clearReminder()
            if (::channel.isInitialized) channel.invokeMethod("reminderStopped", null)
        }
        super.onStop()
    }

    override fun onDestroy() {
        clearReminder()
        if (::tts.isInitialized) { stopVoice(); tts.shutdown() }
        super.onDestroy()
    }
}
