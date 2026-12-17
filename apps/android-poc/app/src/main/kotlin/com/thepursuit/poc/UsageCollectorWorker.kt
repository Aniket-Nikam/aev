package com.thepursuit.poc

/**
 * Contract specification for retrospective Android UsageEvents background collection (WorkManager).
 * Ensures device restarts, screen lock, airplane mode, and Samsung Doze gaps recover missed intervals
 * from Android OS UsageStatsManager retention buffer without draining battery or needing laptop connectivity.
 * Activated ONLY after explicit PACKAGE_USAGE_STATS permission grant.
 */
data class CollectionHealthReport(
    val usageStatsPermitted: Boolean,
    val batteryUnrestricted: Boolean,
    val lastCursorUtcMs: Long,
    val detectedClockJumpMs: Long?,
    val uncoveredGapMinutes: Long
)

interface UsageCollectorContract {
    suspend fun collectSinceCursor(
        cursorUtcMs: Long,
        nowUtcMs: Long,
        maxRetentionDays: Int = 7
    ): List<OfflineActivityEventEntity>
}
