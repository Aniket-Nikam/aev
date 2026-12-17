import { enumerateDaysIst, getReportingWeekMonSun, toIsoUtc } from './ist-clock.ts';
import { calculateEffortWeightedCompletionPct } from './planner.ts';
import { computePerformanceScoreV1, computeRelativeDelta, mapScoreToRank } from './scoring.ts';
import type {
  AvailabilityStatus,
  DailyReportPayload,
  DayIst,
  DeduplicatedAttentionBucket,
  IsoUtc,
  KnownStudyTimeState,
  PlanTaskDraft,
  PromptStatus,
  ReportCompletenessStatus,
  StudySessionRecord,
  WeeklyReportPayload,
} from './types.ts';

export interface DailyReportBuildInput {
  day_ist: DayIst;
  now_utc: Date;
  prompt_status: PromptStatus;
  selected_discipline_ids: string[];
  original_plan_tasks: PlanTaskDraft[];
  current_tasks: PlanTaskDraft[];
  sessions: readonly StudySessionRecord[];
  recall_passed: number;
  recall_total: number;
  evidence_artifact_count: number;
  reflection_completeness_points: number | null;
  attention: DeduplicatedAttentionBucket | null;
  consistency_pct: number | null;
  depth_pct: number | null;
  unresolved_questions: string[];
  is_retrospective_shutdown?: boolean;
}

/**
 * Classifies honest day availability status per Section 11:
 * never invents study hours or completion metrics for silent/powered-off days.
 */
export function determineAvailabilityStatus(input: DailyReportBuildInput): AvailabilityStatus {
  if (input.is_retrospective_shutdown) return 'application_unavailable';
  if (input.prompt_status === 'planned_rest') return 'planned_rest';

  const hasSessions = input.sessions.some(s => s.duration_seconds > 0);
  const hasTasksDone = input.current_tasks.some(t => t.completion_fraction > 0);
  const hasTelemetry = (input.attention?.dedup_digital_seconds ?? 0) > 0;

  if (hasSessions || hasTasksDone) {
    return input.attention?.sync_completeness_status === 'complete' || !input.attention
      ? 'confirmed_activity'
      : 'partially_recorded_activity';
  }
  if (hasTelemetry) return 'confirmed_inactivity';
  if (input.prompt_status === 'no_selection' || input.prompt_status === 'dismissed') return 'no_recorded_activity';
  return 'missing_information';
}

export function resolveKnownStudyTimeState(
  availability: AvailabilityStatus,
  recordedStudySec: number | null
): KnownStudyTimeState {
  if (availability === 'planned_rest') return 'intentional_rest';
  if (availability === 'application_unavailable') return 'unknown_device_unavailable';
  if (availability === 'missing_information') return 'unknown_missing_observations';
  if (availability === 'confirmed_inactivity' && (recordedStudySec ?? 0) === 0) return 'confirmed_zero_inactivity';
  if (availability === 'no_recorded_activity' && (recordedStudySec ?? 0) === 0) return 'no_recorded_activity';
  return 'measured';
}

export function buildDeterministicDailyReport(input: DailyReportBuildInput): DailyReportPayload {
  const availability = determineAvailabilityStatus(input);
  let measuredStudySec = 0;
  let measuredActiveSec = 0;
  let measuredPassiveSec = 0;
  let measuredOfflineSec = 0;

  for (const s of input.sessions) {
    measuredStudySec += s.duration_seconds;
    if (s.is_active_practice) measuredActiveSec += s.duration_seconds;
    else measuredPassiveSec += s.duration_seconds;
    if (s.session_source === 'offline_physical' || s.session_source === 'manual_log') {
      measuredOfflineSec += s.duration_seconds;
    }
  }

  const completed = input.current_tasks.filter(t => t.status === 'completed' || t.completion_fraction >= 0.99);
  const incomplete = input.current_tasks.filter(t => t.status !== 'completed' && t.completion_fraction < 0.99 && t.tier !== 'stretch');
  const hasRevisionDiff = input.current_tasks.some(t => !t.in_original_plan || t.status === 'dropped_midday');

  const isUnavailableDay =
    availability === 'application_unavailable' ||
    availability === 'missing_information' ||
    availability === 'planned_rest';

  // Unknown/shutdown/rest intervals MUST NOT present unknown time as confirmed zero (0)
  const hasMeasuredStudy = input.sessions.some(s => s.duration_seconds > 0);
  const recordedStudySec: number | null = isUnavailableDay && !hasMeasuredStudy ? null : measuredStudySec;
  const activePracticeSec: number | null = isUnavailableDay && !hasMeasuredStudy ? null : measuredActiveSec;
  const passiveStudySec: number | null = isUnavailableDay && !hasMeasuredStudy ? null : measuredPassiveSec;
  const offlineSec: number | null = isUnavailableDay && !hasMeasuredStudy ? null : measuredOfflineSec;
  const knownState = resolveKnownStudyTimeState(availability, recordedStudySec);

  const objPct =
    input.original_plan_tasks.some(t => t.tier !== 'stretch')
      ? calculateEffortWeightedCompletionPct(input.original_plan_tasks, input.current_tasks)
      : null;
  const pracPct =
    recordedStudySec !== null && recordedStudySec > 0 && activePracticeSec !== null
      ? Number(((activePracticeSec / recordedStudySec) * 100).toFixed(1))
      : null;
  const retPct =
    input.recall_total > 0 ? Number(((input.recall_passed / input.recall_total) * 100).toFixed(1)) : null;

  const scoring = computePerformanceScoreV1({
    objective_completion_pct: isUnavailableDay ? null : objPct,
    practical_application_pct: isUnavailableDay ? null : pracPct,
    knowledge_retention_pct: isUnavailableDay ? null : retPct,
    consistency_pct: isUnavailableDay ? null : input.consistency_pct,
    depth_of_understanding_pct: isUnavailableDay ? null : input.depth_pct,
    reflection_quality_pct: isUnavailableDay ? null : input.reflection_completeness_points,
    is_planned_rest: availability === 'planned_rest',
    coverage_pct: input.attention?.coverage_pct ?? (isUnavailableDay ? 0 : 100),
  });

  const completeness_status: ReportCompletenessStatus = input.is_retrospective_shutdown
    ? 'retrospective'
    : input.attention && input.attention.sync_completeness_status !== 'complete'
      ? 'provisional_pending_sync'
      : 'final';

  const missing_or_unverified: string[] = [];
  if (input.is_retrospective_shutdown) {
    missing_or_unverified.push('Application was unavailable / powered off; study time marked unknown (not zero).');
  }
  if (availability === 'missing_information') {
    missing_or_unverified.push('Device observations unavailable for this date; study totals marked unknown.');
  }
  if (input.reflection_completeness_points === null) {
    missing_or_unverified.push('Daily reflection not submitted at cutoff.');
  }
  if (input.attention && input.attention.sync_completeness_status !== 'complete') {
    missing_or_unverified.push(`Cross-device sync incomplete (${input.attention.sync_completeness_status}); report marked provisional.`);
  }
  for (const m of scoring.missing_components) {
    if (!missing_or_unverified.some(x => x.includes(m))) {
      missing_or_unverified.push(`Scoring metric unavailable: ${m}`);
    }
  }

  const strengths: string[] = [];
  if (completed.length > 0) strengths.push(`Completed ${completed.length} planned learning objective(s).`);
  if ((offlineSec ?? 0) > 0) strengths.push(`Confirmed ${((offlineSec ?? 0) / 60).toFixed(0)}m of offline/non-screen practical learning without screen penalty.`);
  if (input.recall_total > 0 && (retPct ?? 0) >= 80) strengths.push(`Strong closed-book recall accuracy (${input.recall_passed}/${input.recall_total}).`);

  const weaknesses: string[] = [];
  if (incomplete.length > 0) weaknesses.push(`${incomplete.length} planned minimum/target objective(s) remain unfinished.`);
  if ((recordedStudySec ?? 0) > 0 && (activePracticeSec ?? 0) < (recordedStudySec ?? 0) * 0.4) {
    weaknesses.push('Passive theory/video consumption exceeded 60% of recorded study time.');
  }
  if (knownState === 'confirmed_zero_inactivity') {
    weaknesses.push('Confirmed device usage observed today with 0m recorded study activity.');
  }

  const recommended_next_steps: string[] = [];
  if (incomplete.length > 0) recommended_next_steps.push(`Carry forward "${incomplete[0]!.title}" cleanly into the next session.`);
  if (input.unresolved_questions.length > 0) recommended_next_steps.push(`Investigate open question: ${input.unresolved_questions[0]!}`);

  return {
    day_ist: input.day_ist,
    availability_status: availability,
    known_study_time_state: knownState,
    completeness_status,
    selected_discipline_ids: input.selected_discipline_ids,
    original_plan_tasks: input.original_plan_tasks,
    revised_plan_tasks: hasRevisionDiff ? input.current_tasks : null,
    completed_objectives: completed,
    incomplete_objectives: incomplete,
    recorded_study_seconds: recordedStudySec,
    active_practice_seconds: activePracticeSec,
    passive_study_seconds: passiveStudySec,
    offline_learning_seconds: offlineSec,
    offline_learning_confirmed: (offlineSec ?? 0) > 0,
    recall_passed: input.recall_passed,
    recall_total: input.recall_total,
    evidence_artifact_count: input.evidence_artifact_count,
    scoring,
    attention: input.attention,
    strengths,
    weaknesses,
    unresolved_questions: input.unresolved_questions,
    recommended_next_steps,
    missing_or_unverified,
    generated_at_utc: toIsoUtc(input.now_utc),
  };
}

/** Enumerates every calendar day between startDayIst and endDayIst, synthesizing missing powered-off days honestly. */
export function buildRetrospectiveMissingDayReports(
  startDayIst: DayIst,
  endDayIst: DayIst,
  existingDays: ReadonlySet<DayIst>,
  nowUtc: Date
): DailyReportPayload[] {
  const days = enumerateDaysIst(startDayIst, endDayIst);
  const generated: DailyReportPayload[] = [];
  for (const dayIst of days) {
    if (existingDays.has(dayIst)) continue;
    generated.push(
      buildDeterministicDailyReport({
        day_ist: dayIst,
        now_utc: nowUtc,
        prompt_status: 'unavailable',
        selected_discipline_ids: [],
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
      })
    );
  }
  return generated;
}

export function buildDeterministicWeeklyReport(params: {
  anchor_day_ist: DayIst;
  now_utc: Date;
  daily_reports: readonly DailyReportPayload[];
  discipline_hours: Record<string, number>;
  neglected_disciplines: string[];
  previous_week_hours: number | null;
  previous_week_score: number | null;
  prior_four_week_scores: Array<{ iso_week: string; score: number | null }>;
  most_improved_discipline: string | null;
  unplanned_missed_commitments?: number;
}): WeeklyReportPayload {
  const { iso_week, week_start_ist, week_end_ist } = getReportingWeekMonSun(params.anchor_day_ist);
  const weekDays = new Set(enumerateDaysIst(week_start_ist, week_end_ist));
  const inWeek = params.daily_reports.filter(r => weekDays.has(r.day_ist));

  let totalStudySec = 0;
  let measuredDayCount = 0;
  let activeSec = 0;
  let passiveSec = 0;
  let offlineSec = 0;
  let activeDays = 0;
  let restDays = 0;
  let unknownDays = 0;
  let confirmedInactivityDays = 0;
  let covSum = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  let totalRecallPassed = 0;
  let totalRecallCount = 0;
  let completedLectures = 0;
  let completedPractical = 0;
  let totalPlannedNonStretch = 0;
  let totalCompletedNonStretch = 0;

  for (const r of inWeek) {
    if (r.recorded_study_seconds !== null) {
      totalStudySec += r.recorded_study_seconds;
      activeSec += r.active_practice_seconds ?? 0;
      passiveSec += r.passive_study_seconds ?? 0;
      offlineSec += r.offline_learning_seconds ?? 0;
      measuredDayCount++;
    }
    if (r.availability_status === 'confirmed_activity' || r.availability_status === 'partially_recorded_activity') activeDays++;
    if (r.availability_status === 'planned_rest') restDays++;
    if (r.availability_status === 'application_unavailable' || r.availability_status === 'missing_information') unknownDays++;
    if (r.availability_status === 'confirmed_inactivity') confirmedInactivityDays++;
    covSum += r.attention?.coverage_pct ?? (r.availability_status === 'application_unavailable' ? 0 : 100);
    if (r.scoring.score !== null) {
      scoreSum += r.scoring.score;
      scoreCount++;
    }
    totalRecallPassed += r.recall_passed;
    totalRecallCount += r.recall_total;
    for (const t of r.completed_objectives) {
      if (t.task_category === 'lecture_theory') completedLectures++;
      if (t.task_category === 'practical') completedPractical++;
    }
    totalPlannedNonStretch += r.original_plan_tasks.filter(t => t.tier !== 'stretch').length;
    totalCompletedNonStretch += r.completed_objectives.filter(t => t.tier !== 'stretch').length;
  }

  const totalHours: number | null = measuredDayCount > 0 ? Number((totalStudySec / 3600).toFixed(2)) : null;
  const offlineHours = Number((offlineSec / 3600).toFixed(2));
  const coveragePct = inWeek.length > 0 ? Number((covSum / inWeek.length).toFixed(1)) : 0;
  const weeklyScore = scoreCount > 0 ? Number((scoreSum / scoreCount).toFixed(1)) : null;
  const retentionPct = totalRecallCount > 0 ? Number(((totalRecallPassed / totalRecallCount) * 100).toFixed(1)) : null;
  const objCompRate = totalPlannedNonStretch > 0 ? Number(((totalCompletedNonStretch / totalPlannedNonStretch) * 100).toFixed(1)) : null;

  const activeRatioPct = totalStudySec > 0 ? Number(((activeSec / totalStudySec) * 100).toFixed(1)) : null;
  const passiveRatioPct = totalStudySec > 0 ? Number(((passiveSec / totalStudySec) * 100).toFixed(1)) : null;

  const discEntries = Object.entries(params.discipline_hours).sort((a, b) => b[1] - a[1]);
  const strongest = discEntries[0] && discEntries[0][1] > 0 ? discEntries[0][0] : null;
  const weakest = discEntries.length > 1 && discEntries[discEntries.length - 1]![1] > 0 ? discEntries[discEntries.length - 1]![0] : null;

  const insufficient_evidence_notes: string[] = [];
  if (inWeek.length < 7) insufficient_evidence_notes.push(`Only ${inWeek.length}/7 days reported in ${iso_week}.`);
  if (unknownDays > 0) insufficient_evidence_notes.push(`${unknownDays} unobserved/unavailable day(s) excluded from study-hour denominator (never counted as 0h).`);
  if (retentionPct === null) insufficient_evidence_notes.push('No closed-book recall checks recorded this week.');
  if (strongest === null) insufficient_evidence_notes.push('Insufficient discipline hours to determine strongest discipline.');

  const recommendations: string[] = [];
  if (activeRatioPct !== null && activeRatioPct < 45) {
    recommendations.push(`Shift weekly balance toward active practice (currently ${activeRatioPct}% active vs ${passiveRatioPct}% passive).`);
  }
  if (params.neglected_disciplines.length > 0) {
    recommendations.push(`Review unpaused neglected discipline(s): ${params.neglected_disciplines.join(', ')}.`);
  }

  return {
    iso_week,
    week_start_ist,
    week_end_ist,
    total_recorded_learning_hours: totalHours,
    hours_by_discipline: params.discipline_hours,
    active_learning_days: activeDays,
    planned_rest_days: restDays,
    unknown_unobserved_days: unknownDays,
    confirmed_inactivity_days: confirmedInactivityDays,
    offline_learning_hours: offlineHours,
    unplanned_missed_commitments: params.unplanned_missed_commitments ?? 0,
    reporting_coverage_pct: coveragePct,
    completed_lectures: completedLectures,
    completed_practical_assignments: completedPractical,
    objective_completion_rate_pct: objCompRate,
    knowledge_retention_pct: retentionPct,
    depth_of_understanding_pct: null,
    consistency_pct: Number(((activeDays / Math.max(1, 7 - restDays - unknownDays)) * 100).toFixed(1)),
    weekly_score: weeklyScore,
    performance_rank: mapScoreToRank(weeklyScore),
    strongest_discipline: strongest,
    weakest_measured_discipline: weakest,
    most_improved_discipline: params.most_improved_discipline,
    neglected_disciplines: params.neglected_disciplines,
    passive_ratio_pct: passiveRatioPct,
    active_ratio_pct: activeRatioPct,
    vs_previous_week_hours: computeRelativeDelta(totalHours, params.previous_week_hours, false),
    vs_previous_week_score: computeRelativeDelta(weeklyScore, params.previous_week_score, false),
    four_week_scores: [...params.prior_four_week_scores, { iso_week, score: weeklyScore }],
    recommendations,
    insufficient_evidence_notes,
    generated_at_utc: toIsoUtc(params.now_utc),
  };
}

export function exportDailyReportToMarkdown(r: DailyReportPayload): string {
  const studyLine =
    r.recorded_study_seconds === null
      ? `Unknown (${r.known_study_time_state}; unavailable study time never reported as zero)`
      : `${(r.recorded_study_seconds / 60).toFixed(1)} min (Active: ${((r.active_practice_seconds ?? 0) / 60).toFixed(1)}m · Offline: ${((r.offline_learning_seconds ?? 0) / 60).toFixed(1)}m)`;
  return [
    `# Daily Learning Report · ${r.day_ist} (IST)`,
    `- **Availability Status**: \`${r.availability_status}\` (\`${r.known_study_time_state}\`)`,
    `- **Completeness**: \`${r.completeness_status}\` (Coverage: \`${r.scoring.coverage_pct}%\`)`,
    `- **Score**: ${r.scoring.score === null ? 'Unavailable' : `${r.scoring.score} (${r.scoring.rank}, ${r.scoring.confidence_status})`}`,
    `- **Recorded Study**: ${studyLine}`,
    `- **Completed / Incomplete Objectives**: ${r.completed_objectives.length} / ${r.incomplete_objectives.length}`,
    r.missing_or_unverified.length ? `- **Missing / Unverified**: ${r.missing_or_unverified.join('; ')}` : '- **Missing / Unverified**: None',
    '',
  ].join('\n');
}

export function exportWeeklyReportToCsvRow(w: WeeklyReportPayload): string {
  const fields = [
    w.iso_week,
    w.week_start_ist,
    w.week_end_ist,
    w.total_recorded_learning_hours ?? 'unknown',
    w.active_learning_days,
    w.planned_rest_days,
    w.unknown_unobserved_days,
    w.reporting_coverage_pct,
    w.weekly_score ?? 'unavailable',
    w.performance_rank,
    w.vs_previous_week_hours.relative_change_pct ?? w.vs_previous_week_hours.status,
  ];
  return fields.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
}

export const REPORT_SCHEMA_UTC_MARKER: IsoUtc = '2026-12-17T00:00:00.000Z';
