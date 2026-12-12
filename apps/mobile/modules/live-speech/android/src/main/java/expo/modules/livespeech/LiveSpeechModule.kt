package expo.modules.livespeech

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * On-device streaming speech recognition for Android using android.speech.SpeechRecognizer.
 * Emits partial results word-by-word (onPartial), final results (onResult), volume (onVolume),
 * and errors (onError) so live transcripts populate text fields in real time without auth.
 */
class LiveSpeechModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null

  private fun destroyRecognizer() {
    recognizer?.let {
      try {
        it.cancel()
        it.destroy()
      } catch (_: Throwable) {}
    }
    recognizer = null
  }

  override fun definition() = ModuleDefinition {
    Name("LiveSpeech")

    Events("onPartial", "onResult", "onVolume", "onError")

    AsyncFunction("start") { locale: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      mainHandler.post {
        destroyRecognizer()
        if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
          sendEvent("onError", mapOf("code" to -1))
          return@post
        }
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
          override fun onBufferReceived(buffer: ByteArray?) {}
          override fun onEndOfSpeech() {}
          override fun onError(error: Int) {
            sendEvent("onError", mapOf("code" to error))
          }
          override fun onResults(results: Bundle?) {
            val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
            sendEvent("onResult", mapOf("text" to text))
          }
          override fun onPartialResults(partialResults: Bundle?) {
            val text = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
            if (text.isNotEmpty()) {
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
        }
        sr.startListening(intent)
      }
      true
    }

    AsyncFunction("stop") {
      mainHandler.post {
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
