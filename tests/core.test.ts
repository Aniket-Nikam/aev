import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDaysIst,
  buildCustomDiscipline,
  buildDeterministicDailyReport,
  buildDeterministicWeeklyReport,
  buildRetrospectiveMissingDayReports,
  calculateEffortWeightedCompletionPct,
  checkObjectivePrerequisites,
  computeDeduplicatedAttentionBucket,
  computePerformanceScoreV1,
  computeRelativeDelta,
  enumerateDaysIst,
  evaluateDisciplineRecency,
  exportDailyReportToMarkdown,
  exportWeeklyReportToCsvRow,
  generateAdaptiveDailyPlan,
  getReportingWeekMonSun,
  resolveStartupAction,
  toDayIst,
} from '../packages/core/src/index.ts';
import type { Discipline, PlanTaskDraft } from '../packages/core/src/index.ts';

const SAMPLE_AI: Discipline = {
  id: 'disc-ai',
  slug: 'artificial-intelligence',
  name: 'Artificial Intelligence',
  allocation_family: 'technical_lab',
  theory_ratio: 0.25,
  practical_ratio: 0.50,
  recall_ratio: 0.15,
  reflection_ratio: 0.10,
  current_stage: 2,
  is_core: true,
  focus_priority: 1,
  paused_until_ist: null,
  pause_reason: null,
  created_at_utc: '2026-12-01T00:00:00.000Z',
};

const SAMPLE_GUITAR: Discipline = {
  id: 'disc-guitar',
  slug: 'guitar',
  name: 'Guitar',
  allocation_family: 'physical_craft',
  theory_ratio: 0.15,
  practical_ratio: 0.65,
  recall_ratio: 0.10,
  reflection_ratio: 0.10,
  current_stage: 2,
  is_core: true,
  focus_priority: 0,
  paused_until_ist: null,
  pause_reason: null,
  created_at_utc: '2026-12-01T00:00:00.000Z',
};

test('IST timezone boundaries & startup prompt state machine', () => {
  // 2026-12-17 08:45 IST = 2026-12-17T03:15:00Z
  const beforeNine = new Date('2026-12-17T03:15:00.000Z');
  assert.equal(toDayIst(beforeNine), '2026-12-17');
  assert.equal(resolveStartupAction(beforeNine, false, false).action, 'schedule_morning_0900');

  // 2026-12-17 09:10 IST = 2026-12-17T03:40:00Z
  const afterNineNoPlan = new Date('2026-12-17T03:40:00.000Z');
  assert.equal(resolveStartupAction(afterNineNoPlan, false, false).action, 'show_morning_selection');
  assert.equal(resolveStartupAction(afterNineNoPlan, true, false).action, 'resume_today_workspace');

  // 2026-12-17 22:35 IST = 2026-12-17T17:05:00Z
  const afterCutoff = new Date('2026-12-17T17:05:00.000Z');
  const act = resolveStartupAction(afterCutoff, true, false);
  assert.equal(act.action, 'show_daily_report_and_reflection');
  if (act.action === 'show_daily_report_and_reflection') {
    assert.equal(act.requires_report_generation, true);
  }

  // Monday–Sunday ISO week bounds
  const wk = getReportingWeekMonSun('2026-12-17');
  assert.equal(wk.week_start_ist, '2026-12-14'); // Mon
  assert.equal(wk.week_end_ist, '2026-12-20');   // Sun
  assert.equal(addDaysIst('2026-12-14', 6), '2026-12-20');
  assert.equal(enumerateDaysIst('2026-12-14', '2026-12-17').length, 4);
});

test('Adaptive planner splits long university lectures cleanly & guards original denominator', () => {
  const plan = generateAdaptiveDailyPlan({
    now_utc: new Date('2026-12-17T04:00:00.000Z'), // 09:30 IST
    day_ist: '2026-12-17',
    selected_disciplines: [SAMPLE_AI],
    available_minutes_input: 120,
    energy_level: 'moderate',
    commitments: [
      { id: 'c1', day_ist: '2026-12-17', title: 'College', commitment_type: 'college_class', start_time_ist: '10:00', end_time_ist: '13:00', duration_minutes: 180, weekdays: null, is_active: true },
    ],
    unfinished_objectives: [],
    candidate_videos: [
      { id: 'yt:pl:TEST::v1', stable_video_id: 'yt:vid:v1', resource_id: 'yt:pl:TEST', discipline_id: 'disc-ai', title: 'Karpathy makemore Part 2', duration_minutes: 115, difficulty: 'intermediate' },
    ],
  });

  assert.equal(plan.prompt_status, 'selected');
  assert.equal(plan.declared_commitment_minutes, 180);
  // 115m lecture * 1.9 multiplier exceeds 106m net study -> segmented rather than overloaded!
  assert.ok(plan.tasks.some(t => t.title.includes('Segment 1')));
  assert.ok(plan.tasks.some(t => t.tier === 'minimum'));
  assert.ok(plan.tasks.some(t => t.tier === 'stretch'));

  // Anti-gaming denominator check: dropping target task mid-day keeps original completion honest
  const modified: PlanTaskDraft[] = plan.tasks.map((t, i) =>
    i === 0 ? { ...t, status: 'completed', completion_fraction: 1 } : t.tier === 'target' ? { ...t, status: 'dropped_midday', completion_fraction: 0 } : t
  );
  const pct = calculateEffortWeightedCompletionPct(plan.tasks, modified);
  assert.ok(pct < 50, `Expected < 50% completion after dropping target tasks, got ${pct}%`);
});

test('Custom discipline 13+ creation, deliberate pause vs neglect & prerequisite DAG checks', () => {
  const custom = buildCustomDiscipline({
    id: 'disc-compilers',
    slug: 'compiler-design',
    name: 'Compiler Design',
    allocation_family: 'technical_lab',
    created_at_utc: '2026-12-17T00:00:00.000Z',
  });
  assert.equal(custom.is_core, false);

  const paused: Discipline = { ...SAMPLE_GUITAR, paused_until_ist: '2026-12-30', pause_reason: 'Exams sprint' };
  assert.equal(evaluateDisciplineRecency(paused, '2026-11-01', '2026-12-17').status, 'intentionally_paused');
  assert.equal(evaluateDisciplineRecency(SAMPLE_GUITAR, '2026-11-10', '2026-12-17').status, 'neglected');

  const dag = checkObjectivePrerequisites(
    {
      id: 'obj-bin',
      discipline_id: 'disc-cybersecurity',
      stage_index: 3,
      resource_id: null,
      title: 'Binary Exploitation',
      objective_type: 'practical',
      estimated_minutes: 90,
      effort_weight: 1,
      status: 'pending',
      completion_fraction: 0,
      prerequisite_ids: ['obj-c', 'obj-linux'],
      hard_gate_prerequisite_ids: ['obj-c'],
    },
    new Set(['obj-linux'])
  );
  assert.equal(dag.all_prerequisites_met, false);
  assert.deepEqual(dag.blocked_by_hard_gates, ['obj-c']);
});

test('Scoring v1.0.0 confidence thresholds & zero-denominator improvement percentages', () => {
  const rest = computePerformanceScoreV1({
    objective_completion_pct: null, practical_application_pct: null, knowledge_retention_pct: null,
    consistency_pct: null, depth_of_understanding_pct: null, reflection_quality_pct: null,
    is_planned_rest: true, coverage_pct: 100,
  });
  assert.equal(rest.rank, 'Unavailable');

  const good = computePerformanceScoreV1({
    objective_completion_pct: 80, practical_application_pct: 90, knowledge_retention_pct: 85,
    consistency_pct: 100, depth_of_understanding_pct: 75, reflection_quality_pct: 80,
    is_planned_rest: false, coverage_pct: 92,
  });
  assert.equal(good.rank, 'Very good');
  assert.equal(good.confidence_status, 'measured');
  assert.equal(good.score, 86.0);

  const zeroBase = computeRelativeDelta(4.5, 0, false);
  assert.equal(zeroBase.status, 'baseline_zero');
  assert.equal(zeroBase.relative_change_pct, null);
  assert.equal(zeroBase.absolute_change, 4.5);

  const ppDelta = computeRelativeDelta(84.6, 78.0, true);
  assert.equal(ppDelta.percentage_point_change, 6.6);
  assert.equal(ppDelta.relative_change_pct, 8.5);
});

test('Cross-device sweep-line deduplication never exceeds wall-clock time & keeps college orthogonal', () => {
  const bucket = computeDeduplicatedAttentionBucket({
    day_ist: '2026-12-17',
    devicePlatforms: new Map([['dev-loq', 'windows'], ['dev-s25', 'android']]),
    events: [
      // Laptop 14:00 - 15:00 IST (3600s) -> UTC 08:30 - 09:30
      {
        event_id: 'w1', device_id: 'dev-loq', sync_seq: 1, schema_version: '1.0.0',
        event_type: 'win_foreground_session', data_source: 'win32_fg',
        start_utc: '2026-12-17T08:30:00.000Z', end_utc: '2026-12-17T09:30:00.000Z',
        duration_seconds: 3600, day_ist: '2026-12-17', collected_at_utc: '2026-12-17T09:30:00.000Z',
        metadata_json: '{}', confidence: 0.95, sync_status: 'local_only',
      },
      // Phone overlapping 14:30 - 15:30 IST (1800s overlap, 1800s phone-only)
      {
        event_id: 'a1', device_id: 'dev-s25', sync_seq: 1, schema_version: '1.0.0',
        event_type: 'android_app_session', data_source: 'android_usage_stats',
        start_utc: '2026-12-17T09:00:00.000Z', end_utc: '2026-12-17T10:00:00.000Z',
        duration_seconds: 3600, day_ist: '2026-12-17', collected_at_utc: '2026-12-17T10:00:00.000Z',
        metadata_json: '{}', confidence: 0.9, sync_status: 'acked',
      },
      // Phone inside morning college window 10:00 - 10:15 IST (900s)
      {
        event_id: 'a2', device_id: 'dev-s25', sync_seq: 2, schema_version: '1.0.0',
        event_type: 'android_app_session', data_source: 'android_usage_stats',
        start_utc: '2026-12-17T04:30:00.000Z', end_utc: '2026-12-17T04:45:00.000Z',
        duration_seconds: 900, day_ist: '2026-12-17', collected_at_utc: '2026-12-17T04:45:00.000Z',
        metadata_json: '{}', confidence: 0.9, sync_status: 'acked',
      },
    ],
    offlineSessions: [
      {
        id: 's-off', day_ist: '2026-12-17', discipline_id: 'disc-guitar', plan_task_id: null,
        device_id: 'dev-s25', session_source: 'offline_physical', is_active_practice: true,
        started_at_utc: '2026-12-17T12:30:00.000Z', ended_at_utc: '2026-12-17T13:00:00.000Z',
        duration_seconds: 1800, is_self_reported: true, last_heartbeat_utc: null,
      },
    ],
    commitments: [
      {
        id: 'col1', day_ist: '2026-12-17', title: 'College Lectures', commitment_type: 'college_class',
        start_time_ist: '09:30', end_time_ist: '13:30', duration_minutes: 240, weekdays: null, is_active: true,
      },
    ],
    syncCompletenessStatus: 'complete',
  });

  assert.equal(bucket.laptop_only_seconds, 1800);
  assert.equal(bucket.concurrent_ambiguous_seconds, 1800);
  assert.equal(bucket.phone_only_seconds, 2700); // 1800 afternoon + 900 morning
  assert.equal(bucket.dedup_digital_seconds, 6300); // Never 3600+3600+900 = 8100!
  assert.equal(bucket.digital_during_commitment_seconds, 900);
  assert.equal(bucket.confirmed_offline_learning_seconds, 1800);
});

test('Retrospective multi-day reports & Sunday weekly exporters preserve honest zero-fabrication', () => {
  const missed = buildRetrospectiveMissingDayReports('2026-12-14', '2026-12-17', new Set(['2026-12-15']), new Date());
  assert.equal(missed.length, 3);
  assert.equal(missed[0]!.availability_status, 'application_unavailable');
  assert.equal(missed[0]!.known_study_time_state, 'unknown_device_unavailable');
  assert.equal(missed[0]!.scoring.score, null);
  assert.equal(missed[0]!.recorded_study_seconds, null);

  const md = exportDailyReportToMarkdown(missed[0]!);
  assert.ok(md.includes('application_unavailable'));
  assert.ok(md.includes('Unknown (unknown_device_unavailable'));
  assert.ok(!md.includes('0.0 min'));

  const weekly = buildDeterministicWeeklyReport({
    anchor_day_ist: '2026-12-17',
    now_utc: new Date('2026-12-20T17:00:00.000Z'),
    daily_reports: missed,
    discipline_hours: {},
    neglected_disciplines: ['Drawing and Visual Art'],
    previous_week_hours: 0,
    previous_week_score: null,
    prior_four_week_scores: [{ iso_week: '2026-W50', score: null }],
    most_improved_discipline: null,
  });
  assert.equal(weekly.iso_week, '2026-W51');
  assert.equal(weekly.unknown_unobserved_days, 3);
  assert.equal(weekly.total_recorded_learning_hours, null);
  assert.ok(exportWeeklyReportToCsvRow(weekly).includes('Unavailable'));
});
