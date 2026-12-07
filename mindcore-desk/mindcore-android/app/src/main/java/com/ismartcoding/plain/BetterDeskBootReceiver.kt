package com.ismartcoding.plain

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.ismartcoding.plain.agent.MindCoreDeskAgentConfig
import com.ismartcoding.plain.agent.MindCoreDeskAgentService

class MindCoreDeskBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (
            action == Intent.ACTION_BOOT_COMPLETED ||
            action == "android.intent.action.QUICKBOOT_POWERON" ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            MindCoreDeskAgentConfig.configure(
                idServer = BuildConfig.MINDCORE_DESK_ID_SERVER,
                idPort = BuildConfig.MINDCORE_DESK_ID_PORT,
                relayServer = BuildConfig.MINDCORE_DESK_RELAY_SERVER,
                relayPort = BuildConfig.MINDCORE_DESK_RELAY_PORT,
                apiUrl = BuildConfig.MINDCORE_DESK_API_URL,
                cdapWsUrl = BuildConfig.MINDCORE_DESK_CDAP_WS_URL,
                serverPublicKey = BuildConfig.MINDCORE_DESK_SERVER_KEY,
                appVersion = BuildConfig.VERSION_NAME,
            )
            MindCoreDeskAgentService.start(context.applicationContext)
        }
    }
}
