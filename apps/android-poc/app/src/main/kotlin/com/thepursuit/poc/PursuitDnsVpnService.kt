package com.thepursuit.poc

/**
 * Offline DNS-only Website & Adult Content Guard contract (Android VpnService target).
 * - Never intercepts or decrypts HTTPS traffic (NO custom root CA, NO MITM).
 * - Operates 100% independently offline with local rule cache on cellular, college Wi-Fi, or airplane mode.
 * - Activated ONLY when user approves VPN permission dialog cleanly.
 */
data class LocalFilterSnapshot(
    val adultGuardEnabled: Boolean,
    val focusModeActive: String?,
    val blockedDomains: Set<String>,
    val allowlistDomains: Set<String>
)

object LocalDnsDomainEvaluator {
    fun shouldSinkholeDomain(domain: String, state: LocalFilterSnapshot): Boolean {
        val norm = domain.trim().lowercase().removePrefix("www.")
        if (state.allowlistDomains.any { norm == it || norm.endsWith(".$it") }) {
            return false
        }
        return state.blockedDomains.any { norm == it || norm.endsWith(".$it") }
    }
}
