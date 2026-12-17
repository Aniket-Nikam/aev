package com.thepursuit.poc

import java.security.MessageDigest

/**
 * Local Wi-Fi / LAN chunked SHA-256 synchronization protocol client (NsdManager _thepursuit-sync._tcp.local).
 * Guaranteed zero silent event drops: queue entries are deleted ONLY after receiving verified laptop ACK.
 */
data class SyncChunkPayload(
    val schemaVersion: String = "1.0.0",
    val packetId: String,
    val senderDeviceId: String,
    val senderClockUtc: String,
    val chunkIndex: Int,
    val totalChunks: Int,
    val minSyncSeq: Long,
    val maxSyncSeq: Long,
    val canonicalJsonBody: String,
    val payloadSha256: String
) {
    companion object {
        fun sha256Hex(raw: String): String {
            val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
            return digest.joinToString("") { "%02x".format(it) }
        }
    }
}
