package expo.modules.livespeech

import android.annotation.SuppressLint
import android.content.Intent
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean

/**
 * On-device streaming speech recognition for Android using android.speech.SpeechRecognizer.
 * Emits partial results word-by-word (onPartial), final results (onResult), volume (onVolume),
 * optional voice pitch metrics (onVoiceProfile), and errors (onError) without requiring auth.
 */
class LiveSpeechModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  private val pitchDetector = PitchDetector()

  private val piping = AtomicBoolean(false)
  private var audioRecord: AudioRecord? = null
  private var pipeReadFd: ParcelFileDescriptor? = null
  private var pipeWriteFd: ParcelFileDescriptor? = null
  private var pipeThread: Thread? = null
  private var lastProfileEmitMs = 0L

  private fun stopAudioPipe() {
    piping.set(false)
    try {
      audioRecord?.stop()
    } catch (_: Throwable) {}
    try {
      audioRecord?.release()
    } catch (_: Throwable) {}
    audioRecord = null

    try {
      pipeWriteFd?.close()
    } catch (_: Throwable) {}
    pipeWriteFd = null

    try {
      pipeReadFd?.close()
    } catch (_: Throwable) {}
    pipeReadFd = null

    pipeThread?.interrupt()
    pipeThread = null
  }

  private fun destroyRecognizer() {
    stopAudioPipe()
    recognizer?.let {
      try {
        it.cancel()
        it.destroy()
      } catch (_: Throwable) {}
    }
    recognizer = null
  }

  private fun emitVoiceProfile(force: Boolean = false) {
    val now = SystemClock.elapsedRealtime()
    if (!force && now - lastProfileEmitMs < 150L) return
    val (pitchHz, voicedFrames) = pitchDetector.snapshot()
    if (!force && voicedFrames == 0) return
    lastProfileEmitMs = now
    sendEvent("onVoiceProfile", mapOf("pitchHz" to pitchHz, "voicedFrames" to voicedFrames))
  }

  @SuppressLint("MissingPermission")
  private fun startAudioPipe(): ParcelFileDescriptor? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null
    val sampleRate = 16_000
    val minBuf = AudioRecord.getMinBufferSize(
      sampleRate,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
    )
    if (minBuf <= 0) return null
    val bufSize = (minBuf * 2).coerceAtLeast(4096)

    val rec = try {
      AudioRecord(
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        sampleRate,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        bufSize,
      )
    } catch (_: Throwable) {
      return null
    }
    if (rec.state != AudioRecord.STATE_INITIALIZED) {
      try { rec.release() } catch (_: Throwable) {}
      return null
    }

    val pipe = try {
      ParcelFileDescriptor.createPipe()
    } catch (_: Throwable) {
      try { rec.release() } catch (_: Throwable) {}
      return null
    }

    val readFd = pipe[0]
    val writeFd = pipe[1]
    audioRecord = rec
    pipeReadFd = readFd
    pipeWriteFd = writeFd
    piping.set(true)

    try {
      rec.startRecording()
    } catch (_: Throwable) {
      stopAudioPipe()
      return null
    }

    val t = Thread({
      val buf = ByteArray(2048)
      try {
        ParcelFileDescriptor.AutoCloseOutputStream(writeFd).use { out ->
          while (piping.get() && !Thread.currentThread().isInterrupted) {
            val n = rec.read(buf, 0, buf.size)
            if (n > 0) {
              if (pitchDetector.feedPcm16(buf, n)) {
                emitVoiceProfile(force = false)
              }
              out.write(buf, 0, n)
            } else if (n < 0) {
              break
            }
          }
        }
      } catch (_: Throwable) {
        // Pipe closed on stop/cancel.
      }
    }, "janani-pitch-pipe").apply { isDaemon = true }
    pipeThread = t
    t.start()
    return readFd
  }

  private fun startInternal(locale: String, analyzeVoice: Boolean, allowPipe: Boolean) {
    val ctx = appContext.reactContext ?: return
    destroyRecognizer()
    pitchDetector.reset()
    lastProfileEmitMs = 0L

    if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
      sendEvent("onError", mapOf("code" to -1))
      return
    }

    val externalSourceFd = if (analyzeVoice && allowPipe) startAudioPipe() else null
    val usingPipe = externalSourceFd != null
    var sawPartial = false

    val sr = SpeechRecognizer.createSpeechRecognizer(ctx)
    recognizer = sr
    sr.setRecognitionListener(object : RecognitionListener {
      override fun onReadyForSpeech(params: Bundle?) {}
      override fun onBeginningOfSpeech() {}
      override fun onRmsChanged(rmsdB: Float) {
        // Map Android RMS (-2..10) to approximate dBFS (-60..-10) for the pulsing mic halo.
        val db = (-60f + ((rmsdB + 2f).coerceIn(0f, 12f) / 12f) * 50f).toDouble()
        sendEvent("onVolume", mapOf("db" to db))
      }
      override fun onBufferReceived(buffer: ByteArray?) {
        if (analyzeVoice && !usingPipe && buffer != null && buffer.isNotEmpty()) {
          if (pitchDetector.feedPcm16(buffer, buffer.size)) {
            emitVoiceProfile(force = false)
          }
        }
      }
      override fun onEndOfSpeech() {
        if (analyzeVoice) emitVoiceProfile(force = true)
      }
      override fun onError(error: Int) {
        // If EXTRA_AUDIO_SOURCE failed on this device before any speech was heard, fall back cleanly.
        if (usingPipe && !sawPartial && (error == SpeechRecognizer.ERROR_AUDIO || error == SpeechRecognizer.ERROR_CLIENT)) {
          startInternal(locale, analyzeVoice = analyzeVoice, allowPipe = false)
          return
        }
        if (analyzeVoice) emitVoiceProfile(force = true)
        stopAudioPipe()
        sendEvent("onError", mapOf("code" to error))
      }
      override fun onResults(results: Bundle?) {
        if (analyzeVoice) emitVoiceProfile(force = true)
        stopAudioPipe()
        val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
        sendEvent("onResult", mapOf("text" to text))
      }
      override fun onPartialResults(partialResults: Bundle?) {
        val text = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
        if (text.isNotEmpty()) {
          sawPartial = true
          if (analyzeVoice) emitVoiceProfile(force = false)
          sendEvent("onPartial", mapOf("text" to text))
        }
      }
      override fun onEvent(eventType: Int, params: Bundle?) {}
    })

    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, locale)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
      putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 10000L)
      if (externalSourceFd != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, externalSourceFd)
        putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
        putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
        putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, 16_000)
      }
    }
    sr.startListening(intent)
  }

  override fun definition() = ModuleDefinition {
    Name("LiveSpeech")

    Events("onPartial", "onResult", "onVolume", "onVoiceProfile", "onError")

    AsyncFunction("start") { locale: String, analyzeVoice: Boolean? ->
      if (appContext.reactContext == null) return@AsyncFunction false
      val wantVoice = analyzeVoice == true
      mainHandler.post {
        startInternal(locale, analyzeVoice = wantVoice, allowPipe = wantVoice)
      }
      true
    }

    AsyncFunction("stop") {
      mainHandler.post {
        stopAudioPipe()
        try {
          recognizer?.stopListening()
        } catch (_: Throwable) {}
      }
    }

    AsyncFunction("cancel") {
      mainHandler.post { destroyRecognizer() }
    }

    OnDestroy {
      mainHandler.post { destroyRecognizer() }
    }
  }
}
