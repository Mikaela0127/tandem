package io.github.mikaela0127.tandem

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

class LibraryHeadlessService : HeadlessJsTaskService() {

    override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
        // Allowed in the foreground: a periodic run can start while the app is open (the
        // first run of a new schedule starts at once). With false, React Native throws
        // IllegalStateException on the UI thread when the app is resumed, which crashes it.
        return HeadlessJsTaskConfig(
            "LibraryUpdate",
            Arguments.createMap(),
            120000,
            true
        )
    }
}