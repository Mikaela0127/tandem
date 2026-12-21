package io.github.mikaela0127.tandem

import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.work.Worker
import androidx.work.WorkerParameters

class UpdateWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    override fun doWork(): Result {
        // Start your custom HeadlessJsTaskService
        val intent = Intent(applicationContext, LibraryHeadlessService::class.java)
        return try {
            applicationContext.startService(intent)
            Result.success()
        } catch (e: IllegalStateException) {
            // Android 8+ refuses to start a background service while the app is in the
            // background, which is when this worker usually runs, so the LibraryUpdate task
            // does not run this period. Report the run as failed, not succeeded. No retry:
            // a retry in the background meets the same refusal, and periodic work runs again
            // next period either way.
            Log.w(TAG, "Library update did not start: background service start refused", e)
            Result.failure()
        }
    }

    private companion object {
        const val TAG = "UpdateWorker"
    }
}
