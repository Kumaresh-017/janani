package expo.modules.phonehint

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import com.google.android.gms.auth.api.identity.GetPhoneNumberHintIntentRequest
import com.google.android.gms.auth.api.identity.Identity
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Automatic phone number detection (Android only):
 *  - getSimPhoneNumber: reads the SIM number silently via SubscriptionManager / TelephonyManager
 *    when READ_PHONE_NUMBERS (or READ_PHONE_STATE on older Android) is granted.
 *  - getPhoneNumberHint: Google Phone Number Hint fallback sheet (no permission needed).
 * The JS side (modules/phone-hint/index.ts) tries silent SIM read first, falls back to the hint
 * sheet, and degrades to manual entry when unavailable.
 */
class PhoneHintModule : Module() {
  private var pending: Promise? = null
  private val requestCode = 0xD1A1 // arbitrary, matched in OnActivityResult

  @SuppressLint("MissingPermission", "HardwareIds")
  @Suppress("DEPRECATION")
  private fun readSimNumber(context: Context): String? {
    val hasPhoneNumbers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_NUMBERS) == PackageManager.PERMISSION_GRANTED
    val hasPhoneState =
      ContextCompat.checkSelfPermission(context, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED
    if (!hasPhoneNumbers && !hasPhoneState) return null

    try {
      val subMgr = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
      if (subMgr != null) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          val defaultId = SubscriptionManager.getDefaultVoiceSubscriptionId()
          if (defaultId != SubscriptionManager.INVALID_SUBSCRIPTION_ID) {
            val num = subMgr.getPhoneNumber(defaultId)
            if (!num.isNullOrBlank()) return num
          }
          val list = subMgr.activeSubscriptionInfoList ?: emptyList()
          for (info in list) {
            val num = subMgr.getPhoneNumber(info.subscriptionId)
            if (!num.isNullOrBlank()) return num
          }
        } else {
          val list = subMgr.activeSubscriptionInfoList ?: emptyList()
          for (info in list) {
            val num = info.number
            if (!num.isNullOrBlank()) return num
          }
        }
      }
    } catch (_: Throwable) {
      // Fall through to TelephonyManager.
    }

    return try {
      val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
      tm?.line1Number?.takeIf { it.isNotBlank() }
    } catch (_: Throwable) {
      null
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PhoneHint")

    AsyncFunction("getSimPhoneNumber") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      promise.resolve(readSimNumber(context))
    }

    AsyncFunction("getPhoneNumberHint") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      try {
        val request = GetPhoneNumberHintIntentRequest.builder().build()
        Identity.getSignInClient(activity)
          .getPhoneNumberHintIntent(request)
          .addOnSuccessListener { result: PendingIntent ->
            try {
              pending = promise
              activity.startIntentSenderForResult(result.intentSender, requestCode, null, 0, 0, 0)
            } catch (e: Throwable) {
              pending = null
              promise.resolve(null)
            }
          }
          .addOnFailureListener {
            promise.resolve(null)
          }
      } catch (e: Throwable) {
        promise.resolve(null)
      }
    }

    // The system sheet returns here with the chosen number.
    OnActivityResult { _, payload ->
      if (payload.requestCode != requestCode) return@OnActivityResult
      val p = pending ?: return@OnActivityResult
      pending = null
      try {
        val activity = appContext.currentActivity
        val phone = if (activity != null && payload.data != null) {
          Identity.getSignInClient(activity).getPhoneNumberFromIntent(payload.data)
        } else {
          null
        }
        p.resolve(phone)
      } catch (e: Throwable) {
        p.resolve(null)
      }
    }
  }
}
