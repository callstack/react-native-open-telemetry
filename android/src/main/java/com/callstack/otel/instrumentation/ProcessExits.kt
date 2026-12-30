package com.callstack.otel.instrumentation

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.util.Log
import kotlin.concurrent.thread

internal fun readProcessExits(context: Context, name: String, read: (ApplicationExitInfo) -> Unit) {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
  thread(name = "RNOtel $name") {
    try {
      context.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 0).forEach(read)
    } catch (e: Exception) {
      Log.w("RNOtel", "$name reports could not be read", e)
    }
  }
}
