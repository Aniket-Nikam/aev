package com.thepursuit.poc

/**
 * Durable offline local store contracts (Room + SQLite WAL target).
 * Guarantees zero loss across screen lock, battery saver, app force-close, restarts, and days away from laptop LAN.
 * Pending records stay locked until laptop receiver commits atomically and returns max_sync_seq ACK.
 */
data class OfflineActivityEventEntity(
    val eventId: String,
    val deviceId: String,
    val syncSeq: Long,
    val schemaVersion: String = "1.0.0",
    val eventType: String,
    val dataSource: String,
    val startUtc: String,
    val endUtc: String?,
    val durationSeconds: Long,
    val dayIst: String,
    val collectedAtUtc: String,
    val metadataJson: String,
    val confidence: Double,
    val syncStatus: String = "pending" // 'pending' | 'in_flight' | 'acked'
)

data class OfflineStudySessionEntity(
    val id: String,
    val dayIst: String,
    val disciplineId: String?,
    val sessionSource: String, // 'app_timer' | 'manual_log' | 'offline_physical'
    val isActivePractice: Boolean,
    val startedAtUtc: String,
    val endedAtUtc: String?,
    val durationSeconds: Long,
    val notes: String?,
    val syncStatus: String = "pending"
)

interface DurableSyncQueueDao {
    suspend fun insertEventsIgnoreConflict(events: List<OfflineActivityEventEntity>)
    suspend fun readPendingBatch(limit: Int): List<OfflineActivityEventEntity>
    suspend fun markAckedUpTo(maxSyncSeq: Long)
    suspend fun purgeAckedOlderThan(cutoffUtc: String)
}
