package expo.modules.livespeech

import kotlin.math.sqrt

/**
 * Lightweight on-device YIN fundamental frequency (F0) estimator for 16 kHz mono 16-bit PCM.
 *
 * Accumulates voiced pitch estimates (75–350 Hz) across an utterance and reports the median
 * pitch and voiced frame count so JS can classify masculine-sounding vs feminine-sounding voices.
 */
internal class PitchDetector(
  private val sampleRate: Int = 16_000,
  private val frameSize: Int = 512,
  private val hopSize: Int = 256,
) {
  private val minHz = 75.0
  private val maxHz = 350.0
  private val minLag = (sampleRate / maxHz).toInt().coerceAtLeast(1)
  private val maxLag = (sampleRate / minHz).toInt().coerceAtMost(frameSize / 2)
  private val windowSize = frameSize / 2
  private val yinThreshold = 0.15
  private val minRms = 0.015

  private val ring = DoubleArray(frameSize)
  private var ringFill = 0
  private val diff = DoubleArray(maxLag + 1)
  private val cmndf = DoubleArray(maxLag + 1)
  private val pitches = ArrayList<Double>(64)

  @Synchronized
  fun reset() {
    ringFill = 0
    pitches.clear()
  }

  /** Feed little-endian 16-bit mono PCM bytes and analyze any complete frames. */
  @Synchronized
  fun feedPcm16(bytes: ByteArray, length: Int): Boolean {
    var addedVoiced = false
    var i = 0
    while (i + 1 < length) {
      val lo = bytes[i].toInt() and 0xFF
      val hi = bytes[i + 1].toInt()
      val sample = ((hi shl 8) or lo).toShort()
      ring[ringFill++] = sample / 32768.0
      i += 2

      if (ringFill == frameSize) {
        val hz = estimateFramePitch(ring)
        if (hz != null) {
          pitches.add(hz)
          addedVoiced = true
        }
        // Shift by hopSize to keep overlapping window.
        val remain = frameSize - hopSize
        System.arraycopy(ring, hopSize, ring, 0, remain)
        ringFill = remain
      }
    }
    return addedVoiced
  }

  /** Returns (medianPitchHz, voicedFrameCount). */
  @Synchronized
  fun snapshot(): Pair<Double?, Int> {
    val count = pitches.size
    if (count == 0) return null to 0
    val sorted = pitches.sorted()
    val mid = count / 2
    val median = if (count % 2 == 1) sorted[mid] else (sorted[mid - 1] + sorted[mid]) / 2.0
    return median to count
  }

  private fun estimateFramePitch(frame: DoubleArray): Double? {
    // 1. RMS energy gate: skip silence and low-level ambient noise.
    var sumSq = 0.0
    for (i in 0 until frameSize) {
      val v = frame[i]
      sumSq += v * v
    }
    val rms = sqrt(sumSq / frameSize)
    if (rms < minRms) return null

    // 2. YIN squared difference function d(tau).
    diff[0] = 0.0
    for (tau in 1..maxLag) {
      var sum = 0.0
      for (j in 0 until windowSize) {
        val delta = frame[j] - frame[j + tau]
        sum += delta * delta
      }
      diff[tau] = sum
    }

    // 3. Cumulative mean normalized difference function d'(tau).
    cmndf[0] = 1.0
    var runningSum = 0.0
    for (tau in 1..maxLag) {
      runningSum += diff[tau]
      cmndf[tau] = if (runningSum > 0.0) diff[tau] * tau / runningSum else 1.0
    }

    // 4. Absolute threshold search within vocal lag bounds.
    var tau = minLag
    while (tau <= maxLag) {
      if (cmndf[tau] < yinThreshold) {
        while (tau + 1 <= maxLag && cmndf[tau + 1] < cmndf[tau]) {
          tau++
        }
        break
      }
      tau++
    }
    if (tau > maxLag || cmndf[tau] >= yinThreshold) return null

    // 5. Parabolic interpolation around local minimum for sub-sample accuracy.
    val refinedTau = if (tau > minLag && tau < maxLag) {
      val s0 = cmndf[tau - 1]
      val s1 = cmndf[tau]
      val s2 = cmndf[tau + 1]
      val denom = 2.0 * (2.0 * s1 - s2 - s0)
      if (denom != 0.0) tau + (s2 - s0) / denom else tau.toDouble()
    } else {
      tau.toDouble()
    }

    if (refinedTau <= 0.0) return null
    val hz = sampleRate / refinedTau
    return if (hz in minHz..maxHz) hz else null
  }
}
