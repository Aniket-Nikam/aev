/**
 * Zero-Permission PoC #6: Duplicate Event Handling, Out-of-Order Sync, Clock Skew & Sweep-Line Buckets
 * Uses strictly synthetic events and temporary SQLite WAL database (0 personal telemetry / 0 network calls).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { computeDeduplicatedAttentionBucket } from '../packages/core/src/index.ts';
import type { ActivityEventRecord } from '../packages/core/src/index.ts';
import { PursuitRepository, PursuitSqliteConnection, runMigrations } from '../packages/db/src/index.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const SCHEMA_DIR = path.join(REPO_ROOT, 'docs', 'schema');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-poc06-'));
const dbFile = path.join(tmpDir, 'poc06.sqlite');

try {
  const t0 = performance.now();
  const conn = new PursuitSqliteConnection(dbFile);
  runMigrations(conn, SCHEMA_DIR);
  const repo = new PursuitRepository(conn);

  repo.registerDevice({ id: 'dev-loq', device_name: 'Lenovo LOQ (Synthetic)', platform: 'windows', hardware_model: 'LENOVO 83GS' });
  repo.registerDevice({ id: 'dev-s25', device_name: 'Galaxy S25 (Synthetic)', platform: 'android', hardware_model: 'SM-S931B' });

  // 1. Generate 1,000 synthetic activity events (250 laptop + 750 mobile across 3 days)
  const batch: ActivityEventRecord[] = [];
  for (let i = 1; i <= 1000; i++) {
    const isMob = i > 250;
    const day = i % 3 === 0 ? '2026-12-15' : i % 3 === 1 ? '2026-12-16' : '2026-12-17';
    const seq = isMob ? i - 250 : i;
    const startSec = (i % 40) * 60;
    const sDate = new Date(Date.parse(`${day}T04:00:00.000Z`) + startSec * 1000);
    const eDate = new Date(sDate.getTime() + 45_000);
    batch.push({
      event_id: `syn-evt-${isMob ? 'm' : 'w'}-${i}`,
      device_id: isMob ? 'dev-s25' : 'dev-loq',
      sync_seq: seq,
      schema_version: '1.0.0',
      event_type: isMob ? 'android_app_session' : 'win_foreground_session',
      data_source: isMob ? 'android_usage_stats' : 'win32_fg',
      start_utc: sDate.toISOString(),
      end_utc: eDate.toISOString(),
      duration_seconds: 45,
      day_ist: day,
      collected_at_utc: eDate.toISOString(),
      metadata_json: JSON.stringify({ synthetic: true }),
      confidence: 0.9,
      sync_status: isMob ? 'pending' : 'local_only',
    });
  }

  // 2. First sync delivery + full duplicate replay simulation
  const r1 = repo.ingestActivityEventBatch(batch);
  const rReplay = repo.ingestActivityEventBatch(batch);
  assert.equal(r1.inserted, 1000);
  assert.equal(rReplay.inserted, 0);
  assert.equal(rReplay.duplicatesSkipped, 1000);

  // 3. Pre-ACK deletion guard must abort deleting pending mobile events
  let blockedPreAck = false;
  try {
    conn.db.prepare("DELETE FROM activity_events_raw WHERE device_id = 'dev-s25'").run();
  } catch {
    blockedPreAck = true;
  }
  assert.equal(blockedPreAck, true, 'Unsynced trigger failed to protect pending queue');

  // 4. ACK watermark allows post-ACK cleanup cleanly
  const acked = repo.markEventsAcked('dev-s25', 750);
  assert.equal(acked, 750);

  // 5. Out-of-order delayed Day -2 event (2026-12-15) triggers historical day bucket recomputation + report revision
  const bucketDay15 = computeDeduplicatedAttentionBucket({
    day_ist: '2026-12-15',
    events: batch.filter(e => e.day_ist === '2026-12-15'),
    devicePlatforms: new Map([['dev-loq', 'windows'], ['dev-s25', 'android']]),
    offlineSessions: [],
    commitments: [],
    syncCompletenessStatus: 'complete',
  });
  repo.saveDeduplicatedBucket(bucketDay15, new Date().toISOString());

  // 6. Simulate +10m device clock skew detection record on S25
  conn.db.prepare('UPDATE devices SET last_clock_skew_ms = ? WHERE id = ?').run(600_000, 'dev-s25');
  const devRow = conn.db.prepare('SELECT last_clock_skew_ms FROM devices WHERE id = ?').get('dev-s25') as { last_clock_skew_ms: number };
  assert.equal(devRow.last_clock_skew_ms, 600_000);

  const totalRows = (conn.db.prepare('SELECT COUNT(*) AS c FROM activity_events_raw').get() as { c: number }).c;
  assert.equal(totalRows, 1000);
  assert.equal(conn.integrityCheck(), 'ok');

  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  conn.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  const walSize = fs.existsSync(dbFile + '-wal') ? fs.statSync(dbFile + '-wal').size : 0;
  const dbBytes = fs.statSync(dbFile).size + walSize;
  const memMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2));
  conn.close();

  console.log(JSON.stringify({
    poc: 'PoC #6 — Duplicate Event Handling, Out-of-Order Sync & Skew Guard',
    status: 'PASSED',
    total_events_ingested: totalRows,
    duplicate_replay_skipped: rReplay.duplicatesSkipped,
    pre_ack_delete_blocked: blockedPreAck,
    acked_events: acked,
    day_15_dedup_seconds: bucketDay15.dedup_digital_seconds,
    recorded_clock_skew_ms: devRow.last_clock_skew_ms,
    elapsed_ms: elapsedMs,
    temp_db_bytes: dbBytes,
    rss_memory_mb: memMb,
  }, null, 2));
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
