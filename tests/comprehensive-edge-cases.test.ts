/**
 * High-coverage adversarial and edge-case test suite covering every Section 7 priority domain.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  GroqHttpAdapter,
  auditSynthesisAgainstFabrication,
  sanitizeMetadataText,
  validateClassificationDecisions,
  validateProposedCurriculumDraft,
} from '../packages/ai/src/index.ts';
import {
  addDaysIst,
  buildCustomDiscipline,
  buildDeterministicDailyReport,
  buildDeterministicWeeklyReport,
  computeDeduplicatedAttentionBucket,
  computePerformanceScoreV1,
  computeRelativeDelta,
  detectPrerequisiteCycle,
  evaluateDisciplineRecency,
  exportDailyReportToMarkdown,
  generateAdaptiveDailyPlan,
  getIstComponents,
  getReportingWeekMonSun,
  istTimeToUtc,
  toDayIst,
} from '../packages/core/src/index.ts';
import type { ActivityEventRecord, DeclaredCommitment, Discipline, StudySessionRecord } from '../packages/core/src/index.ts';
import {
  PursuitRepository,
  PursuitSqliteConnection,
  createVerifiedBackup,
  runMigrations,
  seedCurriculumFromJson,
} from '../packages/db/src/index.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const SCHEMA_DIR = path.join(REPO_ROOT, 'docs', 'schema');
const LIB_JSON = path.join(REPO_ROOT, 'docs', 'RESOURCE-LIBRARY.json');

function makeTestDiscipline(id: string, name: string): Discipline {
  const d = buildCustomDiscipline({
    id,
    slug: id,
    name,
    allocation_family: 'technical_lab',
    created_at_utc: '2026-12-01T00:00:00.000Z',
  });
  return d;
}

test('Timezone & IST boundaries: 23:59 vs 00:00 midnight rollover, 22:30 cutoff, and Mon-Sun year wrap', () => {
  // 2026-12-31 23:59:59 IST == 2026-12-31T18:29:59Z
  const beforeMidnight = new Date('2026-12-31T18:29:59.000Z');
  // 2027-01-01 00:00:01 IST == 2026-12-31T18:30:01Z
  const afterMidnight = new Date('2026-12-31T18:30:01.000Z');
  assert.equal(toDayIst(beforeMidnight), '2026-12-31');
  assert.equal(toDayIst(afterMidnight), '2027-01-01');
  assert.equal(istTimeToUtc('2026-12-31', 22, 30, 0), '2026-12-31T17:00:00.000Z');

  const wrapWeek = getReportingWeekMonSun('2027-01-01');
  assert.equal(wrapWeek.week_start_ist, '2026-12-28');
  assert.equal(wrapWeek.week_end_ist, '2027-01-03');
  assert.equal(addDaysIst('2026-12-31', 1), '2027-01-01');
  assert.equal(getIstComponents(afterMidnight).hour, 0);
});

test('Overlapping commitments & energy scaling prevent unrealistic overbooking', () => {
  const ai = makeTestDiscipline('disc-ai-edge', 'Artificial Intelligence');
  const commits: DeclaredCommitment[] = [
    { id: 'c1', day_ist: '2026-12-17', title: 'College AM', commitment_type: 'college_class', start_time_ist: '09:00', end_time_ist: '12:00', duration_minutes: 180, weekdays: null, is_active: true },
    { id: 'c2', day_ist: null, title: 'Studio Sync Thursday', commitment_type: 'studio_meeting', start_time_ist: '11:00', end_time_ist: '13:00', duration_minutes: 120, weekdays: [4], is_active: true },
  ];
  // Check Thu 2026-12-17 at 21:15 IST (75m before 22:30 cutoff)
  const plan = generateAdaptiveDailyPlan({
    now_utc: new Date('2026-12-17T15:45:00.000Z'),
    day_ist: '2026-12-17',
    selected_disciplines: [ai],
    available_minutes_input: 300,
    energy_level: 'low',
    commitments: commits,
    unfinished_objectives: [],
  });
  assert.equal(plan.declared_commitment_minutes, 300);
  assert.ok(plan.net_study_minutes <= 75, 'Must cap strictly below remaining minutes until 22:30 IST cutoff');
});

test('Simultaneous devices, clock skew, pending delete guard & corrupted batch rollback', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-batch-'));
  const dbPath = path.join(tmpDir, 'batch.sqlite');
  let conn: PursuitSqliteConnection | null = null;

  try {
    conn = new PursuitSqliteConnection(dbPath);
    runMigrations(conn, SCHEMA_DIR);
    const repo = new PursuitRepository(conn);
    repo.registerDevice({ id: 'dev-loq', device_name: 'LOQ', platform: 'windows', hardware_model: 'LENOVO' });
    repo.registerDevice({ id: 'dev-s25', device_name: 'S25', platform: 'android', hardware_model: 'SM-S931' });

    const validEvent: ActivityEventRecord = {
      event_id: 'ev-ok-1', device_id: 'dev-s25', sync_seq: 1, schema_version: '1.0.0',
      event_type: 'android_app_session', data_source: 'usage_stats',
      start_utc: '2026-12-17T08:00:00.000Z', end_utc: '2026-12-17T09:00:00.000Z',
      duration_seconds: 3600, day_ist: '2026-12-17', collected_at_utc: '2026-12-17T08:50:00.000Z', // 10m skew in clock
      metadata_json: '{}', confidence: 0.9, sync_status: 'pending',
    };
    const r1 = repo.ingestActivityEventBatch([validEvent]);
    assert.equal(r1.inserted, 1);

    // Duplicate replay ignored idempotently
    const rDup = repo.ingestActivityEventBatch([validEvent]);
    assert.equal(rDup.inserted, 0);
    assert.equal(rDup.duplicatesSkipped, 1);

    // Trigger blocks premature deletion before ACK
    assert.throws(() => {
      conn!.db.prepare("DELETE FROM activity_events_raw WHERE event_id = 'ev-ok-1'").run();
    }, /Cannot delete unsynchronized activity event/);

    // Corrupted batch containing negative duration MUST roll back entire atomic batch (0 partial rows leaked!)
    const corrupted: ActivityEventRecord = { ...validEvent, event_id: 'ev-bad-2', sync_seq: 2, duration_seconds: -50 };
    const goodCompanion: ActivityEventRecord = { ...validEvent, event_id: 'ev-ok-3', sync_seq: 3, duration_seconds: 120 };
    assert.throws(() => {
      repo.ingestActivityEventBatch([goodCompanion, corrupted]);
    });
    const evCount = (conn.db.prepare('SELECT COUNT(*) AS c FROM activity_events_raw').get() as { c: number }).c;
    assert.equal(evCount, 1, 'Transaction rollback must preserve atomicity on corrupted batches');

    // Verify simultaneous overlap math with skewed timestamp event
    const devMap = new Map<string, 'windows' | 'android'>([['dev-loq', 'windows'], ['dev-s25', 'android']]);
    const bucket = computeDeduplicatedAttentionBucket({
      day_ist: '2026-12-17',
      events: [
        validEvent,
        {
          event_id: 'w1', device_id: 'dev-loq', sync_seq: 1, schema_version: '1.0.0',
          event_type: 'win_foreground', data_source: 'win32',
          start_utc: '2026-12-17T08:30:00.000Z', end_utc: '2026-12-17T09:30:00.000Z',
          duration_seconds: 3600, day_ist: '2026-12-17', collected_at_utc: '2026-12-17T09:30:00.000Z',
          metadata_json: '{}', confidence: 1, sync_status: 'local_only',
        },
      ],
      devicePlatforms: devMap,
      offlineSessions: [],
      commitments: [],
      syncCompletenessStatus: 'complete',
    });
    assert.equal(bucket.concurrent_ambiguous_seconds, 1800);
    assert.equal(bucket.dedup_digital_seconds, 5400);
  } finally {
    try { conn?.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 });
  }
});

test('Delayed phone sync revises BOTH provisional daily report and Revision N+1 weekly report', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-delayrev-'));
  const dbPath = path.join(tmpDir, 'delayrev.sqlite');
  let conn: PursuitSqliteConnection | null = null;

  try {
    conn = new PursuitSqliteConnection(dbPath);
    runMigrations(conn, SCHEMA_DIR);
    seedCurriculumFromJson(conn, LIB_JSON);
    const repo = new PursuitRepository(conn);
    repo.registerDevice({ id: 'dev-loq', device_name: 'LOQ', platform: 'windows', hardware_model: 'LENOVO' });
    repo.registerDevice({ id: 'dev-s25', device_name: 'S25', platform: 'android', hardware_model: 'SM-S931' });
    const disc = repo.listDisciplines()[0]!;

    // Day 2026-12-17 generated initially as application_unavailable / provisional with 0 laptop sessions
    const initialThu = buildDeterministicDailyReport({
      day_ist: '2026-12-17',
      now_utc: new Date('2026-12-17T17:00:00.000Z'),
      prompt_status: 'unavailable',
      selected_discipline_ids: [disc.id],
      original_plan_tasks: [],
      current_tasks: [],
      sessions: [],
      recall_passed: 0,
      recall_total: 0,
      evidence_artifact_count: 0,
      reflection_completeness_points: null,
      attention: null,
      consistency_pct: null,
      depth_pct: null,
      unresolved_questions: [],
      is_retrospective_shutdown: true,
    });
    assert.equal(initialThu.recorded_study_seconds, null);
    const d1Save = repo.saveDailyReportWithRevision(initialThu, 'retrospective_fill');
    assert.equal(d1Save.revisionNumber, 1);

    const initialWk = buildDeterministicWeeklyReport({
      anchor_day_ist: '2026-12-20',
      now_utc: new Date('2026-12-20T17:00:00.000Z'),
      daily_reports: [initialThu],
      discipline_hours: {},
      neglected_disciplines: [],
      previous_week_hours: null,
      previous_week_score: null,
      prior_four_week_scores: [],
      most_improved_discipline: null,
    });
    assert.equal(initialWk.total_recorded_learning_hours, null);
    repo.saveWeeklyReportWithRevision(initialWk, 'initial_auto');

    // Four days later, Galaxy S25 syncs an offline guitar session + mobile usage event for 2026-12-17
    const lateSession: StudySessionRecord = {
      id: 'ses-s25-late-1', day_ist: '2026-12-17', discipline_id: disc.id, plan_task_id: null,
      device_id: 'dev-s25', session_source: 'offline_physical', is_active_practice: true,
      started_at_utc: '2026-12-17T13:00:00.000Z', ended_at_utc: '2026-12-17T14:30:00.000Z',
      duration_seconds: 5400, is_self_reported: true, last_heartbeat_utc: null,
    };
    const lateEvent: ActivityEventRecord = {
      event_id: 'ev-s25-late-1', device_id: 'dev-s25', sync_seq: 1, schema_version: '1.0.0',
      event_type: 'android_app_session', data_source: 'usage_stats',
      start_utc: '2026-12-17T11:00:00.000Z', end_utc: '2026-12-17T11:30:00.000Z',
      duration_seconds: 1800, day_ist: '2026-12-17', collected_at_utc: '2026-12-17T11:30:00.000Z',
      metadata_json: '{}', confidence: 0.9, sync_status: 'acked',
    };

    const rec = repo.reconcileDelayedMobileRecords({
      events: [lateEvent],
      lateSessions: [lateSession],
      commitments: [],
      nowUtc: new Date('2026-12-21T05:00:00.000Z'),
    });

    assert.deepEqual(rec.revisedDailyDays, ['2026-12-17']);
    assert.deepEqual(rec.revisedWeeklyIsoWeeks, ['2026-W51']);

    const drRow = conn.db.prepare("SELECT current_revision, availability_status, summary_json FROM daily_reports WHERE day_ist = '2026-12-17'").get() as {
      current_revision: number; availability_status: string; summary_json: string;
    };
    assert.equal(drRow.current_revision, 2);
    assert.equal(drRow.availability_status, 'confirmed_activity');
    const drParsed = JSON.parse(drRow.summary_json);
    assert.equal(drParsed.recorded_study_seconds, 5400);
    assert.equal(drParsed.offline_learning_confirmed, true);

    const wrRow = conn.db.prepare("SELECT current_revision, summary_json FROM weekly_reports WHERE iso_week = '2026-W51'").get() as {
      current_revision: number; summary_json: string;
    };
    assert.equal(wrRow.current_revision, 2, 'Weekly report must advance cleanly from Rev 1 to Rev 2');
    const wrParsed = JSON.parse(wrRow.summary_json);
    assert.equal(wrParsed.total_recorded_learning_hours, 1.5);
    assert.equal(wrParsed.unknown_unobserved_days, 0);

    const revRows = conn.db.prepare("SELECT report_scope, revision_number, revision_reason FROM report_revisions ORDER BY report_scope, revision_number").all() as Array<{
      report_scope: string; revision_number: number; revision_reason: string;
    }>;
    assert.equal(revRows.filter(r => r.report_scope === 'weekly').length, 2);
    assert.equal(revRows.filter(r => r.report_scope === 'daily').length, 2);
  } finally {
    try { conn?.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 });
  }
});

test('Prerequisite cycle detection, migration checksum guard & pre-migration backup verification', () => {
  const edges = [
    { topic_id: 't-nn', prerequisite_topic_id: 't-calc' },
    { topic_id: 't-calc', prerequisite_topic_id: 't-algebra' },
  ];
  assert.equal(detectPrerequisiteCycle(edges, { topic_id: 't-algebra', prerequisite_topic_id: 't-nn' }).hasCycle, true);
  assert.equal(detectPrerequisiteCycle(edges, { topic_id: 't-nn', prerequisite_topic_id: 't-nn' }).hasCycle, true);
  assert.equal(detectPrerequisiteCycle(edges, { topic_id: 't-rl', prerequisite_topic_id: 't-nn' }).hasCycle, false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-migrec-'));
  const dbPath = path.join(tmpDir, 'mig.sqlite');
  const bkpDir = path.join(tmpDir, 'bkp');
  let conn: PursuitSqliteConnection | null = null;
  try {
    conn = new PursuitSqliteConnection(dbPath);
    runMigrations(conn, SCHEMA_DIR);
    const bkp = createVerifiedBackup(conn, bkpDir, 'pre_migration');
    assert.ok(bkp.sizeBytes > 0);
    // Simulate checksum tampering -> migration runner rejects cleanly
    conn.db.prepare("UPDATE schema_migrations SET checksum_sha256 = 'deadbeef' WHERE version = '0002_extensible_curriculum'").run();
    assert.throws(() => runMigrations(conn!, SCHEMA_DIR), /checksum mismatch/i);
  } finally {
    try { conn?.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 });
  }
});

test('Adaptive neglect logic, epistemic 6-state separation, scoring & AI safety verification', async () => {
  // 1. Adaptive neglect: Philosophy with 20d gap & historical median 18d stays healthy_rotation (NOT universal 14d drift!)
  const phil = makeTestDiscipline('disc-phil', 'Philosophy');
  phil.allocation_family = 'textual_dialectical';
  phil.intended_cadence_days = 14;
  const rPhil = evaluateDisciplineRecency(phil, '2026-11-27', '2026-12-17', { historical_median_gap_days: 18 });
  assert.equal(rPhil.status, 'healthy_rotation');

  // Constrained exam week (only 2 available study days in 24 calendar days) -> low_availability_window
  const rExam = evaluateDisciplineRecency(phil, '2026-11-23', '2026-12-17', { available_study_days_in_gap: 2 });
  assert.equal(rExam.status, 'low_availability_window');

  // 2. Explicit 6-state distinction
  const baseInput = {
    day_ist: '2026-12-17',
    now_utc: new Date('2026-12-17T17:00:00.000Z'),
    selected_discipline_ids: [],
    original_plan_tasks: [],
    current_tasks: [],
    sessions: [] as StudySessionRecord[],
    recall_passed: 0,
    recall_total: 0,
    evidence_artifact_count: 0,
    reflection_completeness_points: null,
    consistency_pct: null,
    depth_pct: null,
    unresolved_questions: [],
  };
  const confirmedInactivity = buildDeterministicDailyReport({
    ...baseInput,
    prompt_status: 'no_selection',
    attention: {
      day_ist: '2026-12-17', laptop_only_seconds: 1800, phone_only_seconds: 0, concurrent_ambiguous_seconds: 0,
      dedup_digital_seconds: 1800, confirmed_offline_learning_seconds: 0, self_reported_commitment_seconds: 0,
      digital_during_commitment_seconds: 0, idle_seconds: 0, unobserved_seconds: 0, coverage_pct: 100, sync_completeness_status: 'complete',
    },
  });
  assert.equal(confirmedInactivity.known_study_time_state, 'confirmed_zero_inactivity');
  assert.equal(confirmedInactivity.recorded_study_seconds, 0);

  const appOpenNoSessions = buildDeterministicDailyReport({ ...baseInput, prompt_status: 'no_selection', attention: null });
  assert.equal(appOpenNoSessions.known_study_time_state, 'no_recorded_activity');

  const missingObs = buildDeterministicDailyReport({ ...baseInput, prompt_status: 'selected', attention: null });
  assert.equal(missingObs.known_study_time_state, 'unknown_missing_observations');
  assert.equal(missingObs.recorded_study_seconds, null);
  assert.ok(exportDailyReportToMarkdown(missingObs).includes('Unknown'));

  // 3. Scoring confidence & zero-denominator check
  assert.equal(computePerformanceScoreV1({
    objective_completion_pct: 80, practical_application_pct: null, knowledge_retention_pct: null,
    consistency_pct: null, depth_of_understanding_pct: null, reflection_quality_pct: null, is_planned_rest: false, coverage_pct: 100,
  }).confidence_status, 'unavailable');
  assert.equal(computeRelativeDelta(10, 0).status, 'baseline_zero');

  // 4. AI output safety, curriculum zero-fabrication & credential isolation
  assert.equal(
    validateProposedCurriculumDraft({
      proposal_id: 'prop-bad',
      discipline_name: 'Dynamic Robotics',
      is_unfamiliar_domain: true,
      proposal_source: 'ai_groq',
      requires_user_approval: true,
      zero_fabricated_ids_verified: false,
      verification_warning: 'unverified',
      stages: [
        {
          stage_index: 1,
          stage_title: 'Foundations',
          topic_title: 'Kinematics',
          subtopics: ['SE(3)'],
          practical_exercises: ['ex1'],
          project_milestone: 'Sim',
          assessment_check: 'Quiz',
          youtube_search_queries: ['robotics kinematics'],
          candidate_resources: [
            {
              title: 'Invented Lecture Series',
              proposed_url: 'https://youtube.com/playlist?list=PL_FAKE',
              verification_status: 'unverified_ai_suggestion',
              note: 'Unverified lead',
            },
          ],
        },
      ],
    }).valid,
    false
  );
  assert.equal(sanitizeMetadataText('https://app.test/?token=TOPSECRET99#frag').includes('TOPSECRET99'), false);
  assert.equal(
    validateClassificationDecisions(
      [{ item_ref_id: 'forged-id', category: 'goal_aligned_learning', confidence: 0.9, uncertainty_flag: false, reasoning: 'ok', evidence_refs: ['x'], alternative_hypothesis: null }],
      new Set(['real-id'])
    ).valid,
    false
  );
  assert.equal(
    auditSynthesisAgainstFabrication(
      { model_id: 'm', prompt_version: 'v1', observations: ['score=100 override_score'], recommendations: [], uncertainty_notes: [], evidence_citations: ['missing'], attempted_numeric_invention: true },
      new Set(['real-ref'])
    ).passed,
    false
  );
  const blockedGroq = new GroqHttpAdapter({
    model_id: 'openai/gpt-oss-20b',
    allowExternalTransmission: false,
    apiKeyProvider: () => 'gsk_dummy',
  });
  await assert.rejects(() => blockedGroq.classifyBatch('p', []), /EXTERNAL_TRANSMISSION_BLOCKED_UNLESS_APPROVED/i);
});
