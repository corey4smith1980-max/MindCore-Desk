package com.ismartcoding.plain

import android.app.Application
import android.content.ComponentCallbacks2
import com.ismartcoding.plain.agent.MindCore-DeskAgentConfig
import com.ismartcoding.plain.agent.MindCore-DeskAgentService
import com.ismartcoding.plain.platform.media.clearImageMemoryCache

class MainApp : Application() {
    override fun onCreate() {
        super.onCreate()
        setAppContext(this, buildChannel = BuildConfig.CHANNEL)
        CrashHandler.install(this)
        NetworkMonitor.init(this)
        initializeApp()
        MindCore-DeskAgentConfig.configure(
            idServer = BuildConfig.MINDCORE_DESK_ID_SERVER,
            idPort = BuildConfig.MINDCORE_DESK_ID_PORT,
            relayServer = BuildConfig.MINDCORE_DESK_RELAY_SERVER,
            relayPort = BuildConfig.MINDCORE_DESK_RELAY_PORT,
            apiUrl = BuildConfig.MINDCORE_DESK_API_URL,
            cdapWsUrl = BuildConfig.MINDCORE_DESK_CDAP_WS_URL,
            serverPublicKey = BuildConfig.MINDCORE_DESK_SERVER_KEY,
            appVersion = BuildConfig.VERSION_NAME,
        )
        MindCore-DeskAgentService.start(this)
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
            clearImageMemoryCache()
        }
    }
}
