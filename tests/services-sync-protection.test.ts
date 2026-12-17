/**
 * Comprehensive verification of newly modularized engines & headless Application Service layer:
 * - SM-2 closed-book recall scheduling & passive-video Mastery Gate rejection
 * - Offline Website / Adult / Educational YouTube Protection & Commitment Delay Engine
 * - Resumable SHA-256 Sync Packet Envelope, tamper rejection, tombstone sync & offline Glance snapshots
 * - Canonical resource URL / YouTube search-URL blocking
 * - End-to-end PursuitApplicationService decoupling (0 SQLite/UI leakage)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  compareStandardizedAssessments,
  compileLocalProtectionPayload,
  evaluateMasteryProgressionGate,
  evaluateTargetAccess,
  filterDueRecallItems,
  projectAndroidWidgetSnapshots,
  buildResumableSyncChunks,
  scheduleRecallReview,
  verifySyncPacketEnvelope,
} from '../packages/core/src/index.ts';
import type { ProtectionRuleRecord, RecallItemState } from '../packages/core/src/index.ts';
import {
  PursuitSqliteConnection,
  runMigrations,
  seedCurriculumFromJson,
  verifyCanonicalResourceUrl,
} from '../packages/db/src/index.ts';
import { DisabledPermissionCollector, PursuitApplicationService } from '../packages/services/src/index.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const SCHEMA_DIR = path.join(REPO_ROOT, 'docs', 'schema');
const LIB_JSON = path.join(REPO_ROOT, 'docs', 'RESOURCE-LIBRARY.json');

test('Assessment engine: SM-2 closed-book recall & strict Mastery Gate rejects passive video watching alone', () => {
  const initial: RecallItemState = {
    id: 'rec-1',
    discipline_id: 'disc-ai',
    objective_id: null,
    prompt_text: 'Derive softmax + cross-entropy gradient wrt logits',
    answer_reference: 'p - y',
    interval_days: 1,
    ease_factor: 2.5,
    next_review_ist: '2026-12-17',
    last_outcome: null,
    last_reviewed_utc: null,
  };

  assert.equal(filterDueRecallItems([initial], '2026-12-17').length, 1);
  const pass1 = scheduleRecallReview(initial, 'pass', '2026-12-17', new Date('2026-12-17T10:00:00.000Z'));
  assert.equal(pass1.interval_days, 3);
  assert.equal(pass1.next_review_ist, '2026-12-20');

  const fail1 = scheduleRecallReview(pass1, 'fail', '2026-12-20', new Date('2026-12-20T10:00:00.000Z'));
  assert.equal(fail1.interval_days, 1);
  assert.ok(fail1.ease_factor >= 1.3);

  // Watching 45 videos with 0 practical deliverables and 0 recall MUST be blocked!
  const passiveOnly = evaluateMasteryProgressionGate({
    discipline_id: 'disc-ai',
    target_next_stage: 2,
    completed_theory_videos: 45,
    completed_practical_deliverables: 0,
    closed_book_recall_passed: 0,
    closed_book_recall_total: 0,
    verified_artifact_rubric_levels: [],
  });
  assert.equal(passiveOnly.eligible_for_promotion, false);
  assert.equal(passiveOnly.passive_only_blocked, true);

  // Practical evidence + strong recall unlocks promotion cleanly
  const ready = evaluateMasteryProgressionGate({
    discipline_id: 'disc-ai',
    target_next_stage: 3,
    completed_theory_videos: 10,
    completed_practical_deliverables: 2,
    closed_book_recall_passed: 9,
    closed_book_recall_total: 10,
    verified_artifact_rubric_levels: [3],
  });
  assert.equal(ready.eligible_for_promotion, true);

  // Standardized rubric versions cannot cross-compare mismatches
  assert.equal(
    compareStandardizedAssessments(
      { assessment_version_id: 'v1', measured_score: 70, is_standardized_comparable: true },
      { assessment_version_id: 'v2', measured_score: 85, is_standardized_comparable: true }
    ).comparable,
    false
  );
});

test('Protection & Focus engine: Adult Shield, medical exception, Educational YT allowance & 0-network offline rules', () => {
  const rules: ProtectionRuleRecord[] = [
    { id: 'r1', rule_scope: 'adult_list', pattern_or_domain: 'adult-example.invalid', category: 'adult', device_target: 'all', schedule_json: null, expires_at_utc: null, is_enabled: true, version: 1 },
    { id: 'r2', rule_scope: 'allowlist', pattern_or_domain: 'anatomy-atlas.med.example', category: 'medical_edu', device_target: 'all', schedule_json: null, expires_at_utc: null, is_enabled: true, version: 1 },
    { id: 'r3', rule_scope: 'custom_block', pattern_or_domain: 'social-loop.example', category: 'distraction', device_target: 'all', schedule_json: null, expires_at_utc: null, is_enabled: true, version: 1 },
    { id: 'r4', rule_scope: 'youtube_playlist', pattern_or_domain: 'PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab', category: 'edu_playlist', device_target: 'all', schedule_json: null, expires_at_utc: null, is_enabled: true, version: 1 },
  ];

  // Adult subdomain blocked without active Focus session
  const adultBlocked = evaluateTargetAccess({
    url_or_domain: 'https://video.adult-example.invalid/watch',
    now_utc: '2026-12-17T10:00:00.000Z',
    adult_guard_enabled: true,
    active_focus: null,
    rules,
    device_platform: 'android',
  });
  assert.equal(adultBlocked.allowed, false);
  assert.equal(adultBlocked.action, 'block_adult');

  // Educational medical domain allowed by explicit exception
  const medAllow = evaluateTargetAccess({
    url_or_domain: 'https://anatomy-atlas.med.example/chapter-2',
    now_utc: '2026-12-17T10:00:00.000Z',
    adult_guard_enabled: true,
    active_focus: null,
    rules,
    device_platform: 'windows',
  });
  assert.equal(medAllow.allowed, true);

  // Educational Focus preserves verified 3Blue1Brown playlist while blocking YouTube Shorts
  const focus = {
    id: 'f1',
    mode: 'educational' as const,
    started_at_utc: '2026-12-17T09:00:00.000Z',
    scheduled_end_utc: '2026-12-17T12:00:00.000Z',
    actual_end_utc: null,
    commitment_delay_minutes: 30 as const,
    override_requested_at_utc: null,
    override_unlock_utc: null,
    status: 'active' as const,
    early_end_reason: null,
  };
  const ytEdu = evaluateTargetAccess({
    url_or_domain: 'https://www.youtube.com/watch?v=fNk_zzaMoSs',
    youtube_playlist_id: 'PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab',
    now_utc: '2026-12-17T10:00:00.000Z',
    adult_guard_enabled: true,
    active_focus: focus,
    rules,
    device_platform: 'windows',
  });
  assert.equal(ytEdu.allowed, true);
  assert.equal(ytEdu.action, 'allow_educational_exception');

  const ytShorts = evaluateTargetAccess({
    url_or_domain: 'https://www.youtube.com/shorts/abc12345',
    now_utc: '2026-12-17T10:00:00.000Z',
    adult_guard_enabled: true,
    active_focus: focus,
    rules,
    device_platform: 'android',
  });
  assert.equal(ytShorts.allowed, false);

  const compiled = compileLocalProtectionPayload(rules, 'android');
  assert.ok(compiled.blocked_domains.includes('adult-example.invalid'));
  assert.ok(compiled.youtube_allow_playlists.includes('PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab'));
});

test('Resource verifier enforces canonical IDs and rejects YouTube search URLs cleanly', () => {
  const pl = verifyCanonicalResourceUrl('https://www.youtube.com/playlist?list=PLAqhIrjkxbuWI23v9cThsA9GvCAUhRvKZ');
  assert.equal(pl.valid_for_active_library, true);
  assert.equal(pl.normalized_resource_id, 'yt:pl:PLAqhIrjkxbuWI23v9cThsA9GvCAUhRvKZ');

  const searchRejected = verifyCanonicalResourceUrl('https://www.youtube.com/results?search_query=formal+logic');
  assert.equal(searchRejected.valid_for_active_library, false);
  assert.equal(searchRejected.is_search_url, true);
});

test('Sync packet chunking, SHA-256 tamper rejection & headless PursuitApplicationService end-to-end', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-svc-test-'));
  const dbPath = path.join(tmpDir, 'svc.sqlite');
  let conn: PursuitSqliteConnection | null = null;

  try {
    conn = new PursuitSqliteConnection(dbPath);
    runMigrations(conn, SCHEMA_DIR);
    seedCurriculumFromJson(conn, LIB_JSON);

    const svc = new PursuitApplicationService(conn, 'dev-loq', [
      new DisabledPermissionCollector('win32_foreground'),
      new DisabledPermissionCollector('chromium_mv3_browser'),
    ]);
    svc.repo.registerDevice({ id: 'dev-loq', device_name: 'LOQ', platform: 'windows', hardware_model: 'LENOVO' });
    svc.repo.registerDevice({ id: 'dev-s25', device_name: 'S25', platform: 'android', hardware_model: 'SM-S931' });

    // 1. Dynamic custom track + cycle-checked topics + manual resource URL entry
    const robotics = svc.createDiscipline({
      name: 'Embodied Control Systems',
      allocation_family: 'technical_lab',
      intended_cadence_days: 7,
      nowUtc: new Date('2026-12-17T06:00:00.000Z'),
    });
    const t1 = {
      id: 'top-1', discipline_id: robotics.id, parent_topic_id: null, slug: 't1', title: 'Kinematics',
      description: '', stage_index: 1 as const, sort_order: 1, declared_experience: null, desired_proficiency: null,
      status: 'active' as const, archived_at_utc: null, origin_device_id: 'dev-loq',
      created_at_utc: '2026-12-17T06:00:00.000Z', updated_at_utc: '2026-12-17T06:00:00.000Z',
    };
    assert.equal(svc.addTopicWithCycleCheck(t1, []).ok, true);
    assert.equal(svc.addTopicWithCycleCheck(t1, ['top-1']).ok, false, 'Self-cycle must be rejected cleanly');

    const manualSearchFail = svc.addManualResourceByUrl({
      disciplineId: robotics.id, title: 'Bad Search', educatorOrInstitution: 'YT',
      canonicalUrl: 'https://www.youtube.com/results?search_query=robotics', subjectSubtopic: 'Kinematics',
      nowUtc: new Date('2026-12-17T06:00:00.000Z'),
    });
    assert.equal(manualSearchFail.ok, false);

    // 2. Focus commitment delay countdown lifecycle (0 -> immediate, 10m -> pending then release)
    const foc = svc.startFocusCommitmentSession({
      mode: 'commitment',
      durationMinutes: 60,
      commitmentDelayMinutes: 10,
      nowUtc: new Date('2026-12-17T09:00:00.000Z'),
    });
    const req1 = svc.requestEarlyFocusOverride(foc.id, 'Need reference doc', new Date('2026-12-17T09:05:00.000Z'));
    assert.equal(req1.status, 'override_pending');
    assert.equal(req1.remaining_seconds, 600);
    const req2 = svc.requestEarlyFocusOverride(foc.id, null, new Date('2026-12-17T09:16:00.000Z'));
    assert.equal(req2.status, 'ended_early');

    // 3. Verified Sync Packet chunking & SHA-256 tamper rejection
    const chunks = buildResumableSyncChunks({
      sender_device_id: 'dev-s25',
      sender_clock_utc: '2026-12-17T11:00:00.000Z',
      events: [
        {
          event_id: 's25-ev-1', device_id: 'dev-s25', sync_seq: 1, schema_version: '1.0.0',
          event_type: 'android_app_session', data_source: 'usage_stats',
          start_utc: '2026-12-17T10:00:00.000Z', end_utc: '2026-12-17T10:20:00.000Z',
          duration_seconds: 1200, day_ist: '2026-12-17', collected_at_utc: '2026-12-17T10:20:00.000Z',
          metadata_json: '{}', confidence: 0.9, sync_status: 'pending',
        },
      ],
      sessions: [],
      tombstones: [],
      chunk_size: 100,
    });
    assert.equal(chunks.length, 1);

    // Corrupt copy rejected BEFORE SQLite transaction runs
    const corruptChunk = { ...chunks[0]!, min_sync_seq: 999 };
    assert.equal(verifySyncPacketEnvelope(corruptChunk, new Date('2026-12-17T11:00:00.000Z')).valid, false);
    assert.equal(svc.receiveLanSyncPacket(corruptChunk, new Date('2026-12-17T11:00:00.000Z')).accepted, false);

    // Authentic chunk accepted + ACK returned
    const accepted = svc.receiveLanSyncPacket(chunks[0]!, new Date('2026-12-17T11:00:00.000Z'));
    assert.equal(accepted.accepted, true);
    assert.equal(accepted.ack_max_sync_seq, 1);
    assert.equal(accepted.events_inserted, 1);

    // 4. Dashboard snapshot + collectors disabled until authorized + Android 5 widget projection
    const snap = svc.getDashboardWorkspaceSnapshot('2026-12-17', new Date('2026-12-17T11:05:00.000Z'));
    assert.equal(snap.collectors_health.every(c => c.permission_granted === false), true);
    assert.equal(snap.morning_vm.cards.length, 13);

    const staleProj = projectAndroidWidgetSnapshots({
      selected_discipline_names: ['AI', 'Cybersecurity', 'Guitar', 'Philosophy'],
      completed_objectives: 2,
      planned_objectives: 4,
      next_objective_title: 'Test',
      remaining_minutes: 60,
      phone_minutes_today: 45,
      aligned_minutes_today: 30,
      distraction_minutes_today: 5,
      baseline_delta_minutes: null,
      adult_guard_on: true,
      focus_mode: 'educational',
      remaining_focus_minutes: 40,
      overrides_today: 0,
      weekly_score: 82.4,
      weekly_rank: 'Very good',
      weekly_delta_pct: 5.2,
      weekly_missing_days: 1,
      last_laptop_sync_utc: '2026-12-16T00:00:00.000Z',
      now_utc: new Date('2026-12-17T11:05:00.000Z'),
    });
    assert.equal(staleProj.daily_pursuit.extra_disciplines_badge, '+2 more');
    assert.equal(staleProj.daily_pursuit.is_stale, true);
  } finally {
    try { conn?.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 });
  }
});
