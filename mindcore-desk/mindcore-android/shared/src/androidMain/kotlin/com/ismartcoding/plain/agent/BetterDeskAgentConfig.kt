package com.ismartcoding.plain.agent

/**
 * ID and Relay server configuration for connecting MEscrowDesk Android Agent
 * directly to MindCore-Desk ID/Relay servers over WAN / network infrastructure.
 */
object MindCoreDeskAgentConfig {
    @Volatile
    var idServer: String = "104.207.90.103"
        private set

    @Volatile
    var idPort: Int = 21116
        private set

    @Volatile
    var relayServer: String = "104.207.90.103"
        private set

    @Volatile
    var relayPort: Int = 21117
        private set

    @Volatile
    var apiUrl: String = "http://104.207.90.103:21121"
        private set

    @Volatile
    var cdapWsUrl: String = "ws://104.207.90.103:21122/cdap"
        private set

    @Volatile
    var serverPublicKey: String = "ddU+/IrwdxX+Y/CGwJK7Ap3/lGNvYrLMTXcizekHlWo="
        private set

    @Volatile
    var appVersion: String = "4.0.0"
        private set

    fun configure(
        idServer: String = MindCoreDeskAgentConfig.idServer,
        idPort: Int = MindCoreDeskAgentConfig.idPort,
        relayServer: String = MindCoreDeskAgentConfig.relayServer,
        relayPort: Int = MindCoreDeskAgentConfig.relayPort,
        apiUrl: String = MindCoreDeskAgentConfig.apiUrl,
        cdapWsUrl: String = MindCoreDeskAgentConfig.cdapWsUrl,
        serverPublicKey: String = MindCoreDeskAgentConfig.serverPublicKey,
        appVersion: String = MindCoreDeskAgentConfig.appVersion,
    ) {
        if (idServer.isNotBlank()) MindCoreDeskAgentConfig.idServer = idServer.trim()
        if (idPort > 0) MindCoreDeskAgentConfig.idPort = idPort
        if (relayServer.isNotBlank()) MindCoreDeskAgentConfig.relayServer = relayServer.trim()
        if (relayPort > 0) MindCoreDeskAgentConfig.relayPort = relayPort
        if (apiUrl.isNotBlank()) MindCoreDeskAgentConfig.apiUrl = apiUrl.trim().trimEnd('/')
        if (cdapWsUrl.isNotBlank()) MindCoreDeskAgentConfig.cdapWsUrl = cdapWsUrl.trim()
        if (serverPublicKey.isNotBlank()) MindCoreDeskAgentConfig.serverPublicKey = serverPublicKey.trim()
        if (appVersion.isNotBlank()) MindCoreDeskAgentConfig.appVersion = appVersion.trim()
    }
}
