# Native Android PoC Architecture Preparation (`apps/android-poc`)

> **Status**: Architecture & Kotlin/Room/WorkManager/Glance PoC modules prepared **strictly offline** awaiting user approval for:
> 1. Read-only Galaxy S25 USB capability check per [SAMSUNG-S25-COMPATIBILITY.md](../../docs/SAMSUNG-S25-COMPATIBILITY.md).
> 2. Explicit APK build / install & permission grants (`PACKAGE_USAGE_STATS`, notifications, optional local `VpnService`).
>
> **Important Honesty Note**: These files have **not** yet been compiled via Gradle or executed on a Samsung Galaxy S25 device.

## Independent Mobile Modules Prepared Here

- `IstClock.kt`: Authoritative fixed `Asia/Kolkata` (`UTC+05:30`) date/week math keeping phone offline reports synchronized cleanly to `09:00` / `22:30 IST`.
- `OfflineEventStore.kt`: Room WAL persistence models mirroring `0001_the_pursuit.sql` + `0002_extensible_curriculum.sql`, including `sync_status` protection so unsent records survive reboot, airplane mode, and Doze until laptop ACK.
- `UsageCollectorWorker.kt`: 15–30 min background `WorkManager` worker with cursor-based retrospective `UsageStatsManager.queryEvents()` recovery across device restarts/offline gaps (`0` laptop dependency).
- `PursuitDnsVpnService.kt`: Local DNS-only sinkhole `VpnService` (`addDnsServer("10.120.0.2")`) matching core offline domain/playlist rules with **zero** HTTPS MITM decryption.
- `LanSyncClient.kt`: `NsdManager` (`_thepursuit-sync._tcp.local`) SHA-256 chunked payload client interoperable with TypeScript `SyncPacketEnvelope`.
- `GlanceWidgets.kt`: 5 One UI Glance AppWidget consumers reading locally cached `widget_snapshots` with stale-sync indicators.
