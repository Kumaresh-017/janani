package expo.modules.jananitelephony

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.telephony.SmsManager
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * SOS on Android (docs/user-flows.md §3): send SMS from her own SIM with no internet and no
 * composer, and dial 108 directly. iOS has no equivalent; the JS side uses sms: and tel: there.
 * Permissions (SEND_SMS, CALL_PHONE) are declared in app.config.ts and asked for from JS.
 */
class JananiTelephonyModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context is not available", null)

  private fun granted(permission: String) = context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun hasTelephony() = context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)

  override fun definition() = ModuleDefinition {
    Name("JananiTelephony")

    Function("hasTelephony") { hasTelephony() }
    Function("canSendSms") { hasTelephony() && granted(Manifest.permission.SEND_SMS) }
    Function("canCall") { hasTelephony() && granted(Manifest.permission.CALL_PHONE) }

    // Hands each message to the radio; returns how many numbers it was handed over for.
    // Long texts (Indic scripts are 70 characters a part) go as multipart.
    AsyncFunction("sendSms") { to: List<String>, body: String ->
      if (!hasTelephony()) throw CodedException("ERR_NO_TELEPHONY", "This device cannot send SMS", null)
      if (!granted(Manifest.permission.SEND_SMS)) throw CodedException("ERR_PERMISSION", "SEND_SMS not granted", null)
      val sms: SmsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        context.getSystemService(SmsManager::class.java)
      } else {
        @Suppress("DEPRECATION") SmsManager.getDefault()
      }
      val parts = sms.divideMessage(body)
      var handed = 0
      for (number in to.distinct()) {
        try {
          if (parts.size > 1) sms.sendMultipartTextMessage(number, null, parts, null, null)
          else sms.sendTextMessage(number, null, body, null, null)
          handed++
        } catch (e: Exception) {
          // One bad number must not stop the others.
        }
      }
      handed
    }

    // Calls straight away when CALL_PHONE is granted, else opens the dialer with the number.
    // Returns true when the call itself was placed.
    AsyncFunction("call") { number: String ->
      val direct = hasTelephony() && granted(Manifest.permission.CALL_PHONE)
      val intent = Intent(if (direct) Intent.ACTION_CALL else Intent.ACTION_DIAL, Uri.fromParts("tel", number, null))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      (appContext.currentActivity ?: context).startActivity(intent)
      direct
    }
  }
}
