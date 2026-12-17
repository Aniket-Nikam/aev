/**
 * Headless Application Service Layer decoupling domain/DB/sync/protection engines from any frontend framework.
 * React WebView2 UI, Android Jetpack Compose, and test harnesses consume ONLY these services + UI ViewModel builders.
 */
import crypto from 'node:crypto';
import {
  buildUnverifiedCurriculumProposal,
} from '../../ai/src/index.ts';
import type { CurriculumIntakeProfile, ProposedCurriculumDraft } from '../../ai/src/index.ts';
import {
  buildCustomDiscipline,
  buildDeterministicDailyReport,
  completeCommitmentOverrideIfReady,
  detectPrerequisiteCycle,
  evaluateDisciplineRecency,
  evaluateMasteryProgressionGate,
  evaluateTargetAccess,
  generateAdaptiveDailyPlan,
  projectAndroidWidgetSnapshots,
  requestCommitmentOverride,
  scheduleRecallReview,
} from '../../core/src/index.ts';
import type {
  AllocationFamily,
  AndroidWidgetSnapshots,
  DayIst,
  DeclaredCommitment,
  Discipline,
  EnergyLevel,
  FocusModeKind,
  FocusSessionState,
  GeneratedDailyPlan,
  MasteryGateEvaluation,
  ProtectionRuleRecord,
  RecallItemState,
  RecallOutcome,
  StageEvidenceSummary,
  StudySessionRecord,
  SyncPacketEnvelope,
  TargetAccessEvaluation,
  TopicNode,
} from '../../core/src/index.ts';
import {
  PursuitRepository,
  verifyCanonicalResourceUrl,
} from '../../db/src/index.ts';
import type { PursuitSqliteConnection } from '../../db/src/index.ts';
import {
  buildDailyWorkspaceViewModel,
  buildLearnLibraryViewModel,
  buildMorningSelectionViewModel,
} from '../../ui-contracts/src/index.ts';
import type {
  DailyWorkspaceVM,
  LearnLibraryVM,
  MorningSelectionVM,
} from '../../ui-contracts/src/index.ts';
import type { ActivityCollectorPort, CollectorHealthSnapshot } from './collector-port.ts';

export interface DashboardSnapshot {
  day_ist: DayIst;
  workspace_vm: DailyWorkspaceVM;
  morning_vm: MorningSelectionVM;
  active_focus: FocusSessionState | null;
  due_recall_count: number;
  collectors_health: CollectorHealthSnapshot[];
  widget_snapshots: AndroidWidgetSnapshots;
}

export class PursuitApplicationService {
  private readonly conn: PursuitSqliteConnection;
  readonly repo: PursuitRepository;
  private readonly deviceId: string;
  private readonly collectors: readonly ActivityCollectorPort[];
  private adultGuardEnabled = true;

  constructor(
    conn: PursuitSqliteConnection,
    deviceId: string,
    collectors: readonly ActivityCollectorPort[] = []
  ) {
    this.conn = conn;
    this.repo = new PursuitRepository(conn);
    this.deviceId = deviceId;
    this.collectors = collectors;
  }

  setAdultGuardEnabled(enabled: boolean): void {
    this.adultGuardEnabled = enabled;
  }

  getLearnLibrarySnapshot(searchQuery = '', includeArchived = false): LearnLibraryVM {
    const disciplines = this.repo.listDisciplines(true);
    const topicMap = new Map<string, TopicNode[]>();
    for (const d of disciplines) {
      topicMap.set(d.id, this.repo.listTopicsForDiscipline(d.id));
    }
    return buildLearnLibraryViewModel(disciplines, topicMap, searchQuery, includeArchived);
  }

  createDiscipline(params: {
    name: string;
    description?: string;
    icon_key?: string;
    accent_color_hex?: string | null;
    declared_experience?: string;
    desired_proficiency?: string;
    allocation_family: AllocationFamily;
    intended_cadence_days?: number;
    nowUtc: Date;
  }): Discipline {
    const slug = params.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
    const disc = buildCustomDiscipline({
      id: `disc-${slug}-${crypto.randomUUID().slice(0, 6)}`,
      slug: `${slug}-${crypto.randomUUID().slice(0, 4)}`,
      name: params.name.trim(),
      description: params.description ?? '',
      icon_key: params.icon_key ?? 'compass',
      accent_color_hex: params.accent_color_hex ?? null,
      declared_experience: params.declared_experience ?? 'beginner',
      desired_proficiency: params.desired_proficiency ?? 'advanced',
      allocation_family: params.allocation_family,
      created_at_utc: params.nowUtc.toISOString(),
    });
    if (params.intended_cadence_days !== undefined) {
      disc.intended_cadence_days = params.intended_cadence_days;
    }
    this.repo.insertCustomDiscipline(disc);
    return disc;
  }

  addTopicWithCycleCheck(
    topic: TopicNode,
    prerequisiteTopicIds: readonly string[] = []
  ): { ok: boolean; error: string | null } {
    const existingTopics = this.repo.listTopicsForDiscipline(topic.discipline_id);
    const edges = this.conn.db
      .prepare('SELECT topic_id, prerequisite_topic_id FROM topic_prerequisites WHERE topic_id IN (SELECT id FROM topics WHERE discipline_id = ?)')
      .all(topic.discipline_id) as Array<{ topic_id: string; prerequisite_topic_id: string }>;

    for (const prereqId of prerequisiteTopicIds) {
      if (!existingTopics.some(t => t.id === prereqId)) {
        return { ok: false, error: `Unknown prerequisite topic: ${prereqId}` };
      }
      const cyc = detectPrerequisiteCycle(edges, { topic_id: topic.id, prerequisite_topic_id: prereqId });
      if (cyc.hasCycle) {
        return { ok: false, error: `Prerequisite cycle rejected: ${cyc.path.join(' -> ')}` };
      }
    }

    this.conn.transaction(() => {
      this.repo.upsertTopic(topic);
      const ins = this.conn.db.prepare('INSERT OR IGNORE INTO topic_prerequisites (topic_id, prerequisite_topic_id, is_hard_gate) VALUES (?,?,0)');
      for (const p of prerequisiteTopicIds) ins.run(topic.id, p);
    });
    return { ok: true, error: null };
  }

  addManualResourceByUrl(params: {
    disciplineId: string;
    title: string;
    educatorOrInstitution: string;
    canonicalUrl: string;
    subjectSubtopic: string;
    nowUtc: Date;
  }): { ok: boolean; resourceId: string | null; verificationStatus: string; error: string | null } {
    const check = verifyCanonicalResourceUrl(params.canonicalUrl);
    if (!check.valid_for_active_library || !check.normalized_resource_id) {
      return { ok: false, resourceId: null, verificationStatus: 'rejected', error: check.error };
    }
    this.repo.addManualOrPendingResource({
      id: check.normalized_resource_id,
      primary_discipline_id: params.disciplineId,
      resource_type: check.playlist_id ? 'youtube_playlist' : check.video_id ? 'youtube_video' : 'docs_textbook',
      title: params.title,
      educator_or_institution: params.educatorOrInstitution,
      canonical_url: params.canonicalUrl.trim(),
      playlist_id: check.playlist_id,
      difficulty: 'intermediate',
      subject_subtopic: params.subjectSubtopic,
      verification_status: 'manual_unverified',
      added_source: 'user_manual',
      now_utc: params.nowUtc.toISOString(),
    });
    return {
      ok: true,
      resourceId: check.normalized_resource_id,
      verificationStatus: 'manual_unverified',
      error: null,
    };
  }

  proposeUnverifiedCurriculum(intake: CurriculumIntakeProfile): ProposedCurriculumDraft {
    return buildUnverifiedCurriculumProposal(intake, []);
  }

  generateAndPersistDailyPlan(params: {
    day_ist: DayIst;
    selected_discipline_ids: readonly string[];
    available_minutes: number;
    energy_level: EnergyLevel;
    commitments: readonly DeclaredCommitment[];
    is_rest_day?: boolean;
    now_utc: Date;
  }): GeneratedDailyPlan {
    const all = this.repo.listDisciplines(false);
    const picked = all.filter(d => params.selected_discipline_ids.includes(d.id));
    const plan = generateAdaptiveDailyPlan({
      now_utc: params.now_utc,
      day_ist: params.day_ist,
      selected_disciplines: picked,
      available_minutes_input: params.available_minutes,
      energy_level: params.energy_level,
      commitments: [...params.commitments],
      unfinished_objectives: [],
      ...(params.is_rest_day !== undefined ? { is_rest_day: params.is_rest_day } : {}),
    });
    this.repo.saveGeneratedPlan(plan, this.deviceId);
    return plan;
  }

  recordOfflineStudySession(session: StudySessionRecord): void {
    this.conn.db
      .prepare(
        `INSERT INTO study_sessions
         (id, day_ist, discipline_id, plan_task_id, device_id, session_source, is_active_practice, started_at_utc, ended_at_utc, duration_seconds, is_self_reported, last_heartbeat_utc)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        session.id, session.day_ist, session.discipline_id, session.plan_task_id, session.device_id,
        session.session_source, session.is_active_practice ? 1 : 0, session.started_at_utc,
        session.ended_at_utc, session.duration_seconds, session.is_self_reported ? 1 : 0, session.last_heartbeat_utc
      );
  }

  submitClosedBookRecallReview(itemId: string, outcome: RecallOutcome, dayIst: DayIst, nowUtc: Date): RecallItemState | null {
    const row = this.conn.db.prepare('SELECT * FROM recall_items WHERE id = ?').get(itemId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const prev: RecallItemState = {
      id: String(row.id),
      discipline_id: String(row.discipline_id),
      objective_id: row.objective_id ? String(row.objective_id) : null,
      prompt_text: String(row.prompt_text),
      answer_reference: String(row.answer_reference),
      interval_days: Number(row.interval_days),
      ease_factor: Number(row.ease_factor),
      next_review_ist: String(row.next_review_ist),
      last_outcome: row.last_outcome ? (String(row.last_outcome) as RecallOutcome) : null,
      last_reviewed_utc: row.last_reviewed_utc ? String(row.last_reviewed_utc) : null,
    };
    const next = scheduleRecallReview(prev, outcome, dayIst, nowUtc);
    this.repo.upsertRecallItem(next);
    return next;
  }

  evaluateDisciplineStagePromotion(summary: StageEvidenceSummary): MasteryGateEvaluation {
    return evaluateMasteryProgressionGate(summary);
  }

  evaluateWebsiteAccess(
    urlOrDomain: string,
    youtubePlaylistId: string | null,
    platform: 'windows' | 'android',
    nowUtc: Date
  ): TargetAccessEvaluation {
    const rules = this.repo.listProtectionRules();
    const activeFocus = this.repo.getActiveFocusSession(nowUtc.toISOString());
    return evaluateTargetAccess({
      url_or_domain: urlOrDomain,
      youtube_playlist_id: youtubePlaylistId,
      now_utc: nowUtc.toISOString(),
      adult_guard_enabled: this.adultGuardEnabled,
      active_focus: activeFocus,
      rules,
      device_platform: platform,
    });
  }

  startFocusCommitmentSession(params: {
    mode: FocusModeKind;
    durationMinutes: number;
    commitmentDelayMinutes: 0 | 5 | 10 | 30 | 60;
    nowUtc: Date;
  }): FocusSessionState {
    const session: FocusSessionState = {
      id: `foc-${crypto.randomUUID().slice(0, 8)}`,
      mode: params.mode,
      started_at_utc: params.nowUtc.toISOString(),
      scheduled_end_utc: new Date(params.nowUtc.getTime() + params.durationMinutes * 60_000).toISOString(),
      actual_end_utc: null,
      commitment_delay_minutes: params.commitmentDelayMinutes,
      override_requested_at_utc: null,
      override_unlock_utc: null,
      status: 'active',
      early_end_reason: null,
    };
    this.repo.saveFocusSession(session, this.deviceId, true);
    return session;
  }

  requestEarlyFocusOverride(sessionId: string, reasonNote: string | null, nowUtc: Date): {
    status: string;
    remaining_seconds: number;
  } {
    const active = this.repo.getActiveFocusSession(nowUtc.toISOString());
    if (!active || active.id !== sessionId) {
      return { status: 'not_found', remaining_seconds: 0 };
    }
    const next = active.status === 'override_pending'
      ? completeCommitmentOverrideIfReady(active, nowUtc)
      : (() => {
          const req = requestCommitmentOverride(active, nowUtc, reasonNote);
          return completeCommitmentOverrideIfReady(req, nowUtc);
        })();
    this.repo.saveFocusSession(next.updated, this.deviceId, true);
    return { status: next.updated.status, remaining_seconds: next.remaining_seconds };
  }

  receiveLanSyncPacket(pkt: SyncPacketEnvelope, nowUtc: Date) {
    return this.repo.ingestVerifiedSyncPacket(pkt, nowUtc);
  }

  getDashboardWorkspaceSnapshot(dayIst: DayIst, nowUtc: Date): DashboardSnapshot {
    const allDiscs = this.repo.listDisciplines(false);
    const recencyMap = new Map(
      allDiscs.map(d => [d.id, evaluateDisciplineRecency(d, null, dayIst)])
    );
    const planRow = this.conn.db.prepare('SELECT original_plan_json FROM daily_plans WHERE day_ist = ?').get(dayIst) as { original_plan_json: string } | undefined;
    const plan = planRow ? (JSON.parse(planRow.original_plan_json) as GeneratedDailyPlan) : null;
    const workspace_vm = buildDailyWorkspaceViewModel(plan, null);
    const morning_vm = buildMorningSelectionViewModel(dayIst, allDiscs, recencyMap);
    const activeFocus = this.repo.getActiveFocusSession(nowUtc.toISOString());
    const dueRecall = this.repo.listDueRecallItemsFromDb(dayIst);
    const devSyncRow = this.conn.db.prepare('SELECT MAX(last_sync_utc) AS s FROM devices').get() as { s: string | null } | undefined;

    const widgetSnapshots = projectAndroidWidgetSnapshots({
      selected_discipline_names: plan ? allDiscs.filter(d => plan.selected_discipline_ids.includes(d.id)).map(d => d.name) : [],
      completed_objectives: 0,
      planned_objectives: plan ? plan.tasks.length : 0,
      next_objective_title: plan?.tasks[0]?.title ?? 'Select today disciplines',
      remaining_minutes: plan?.net_study_minutes ?? 0,
      phone_minutes_today: 0,
      aligned_minutes_today: 0,
      distraction_minutes_today: 0,
      baseline_delta_minutes: null,
      adult_guard_on: this.adultGuardEnabled,
      focus_mode: activeFocus?.mode ?? null,
      remaining_focus_minutes: activeFocus ? Math.max(0, Math.round((Date.parse(activeFocus.scheduled_end_utc) - nowUtc.getTime()) / 60_000)) : 0,
      overrides_today: 0,
      weekly_score: null,
      weekly_rank: 'Unavailable',
      weekly_delta_pct: null,
      weekly_missing_days: 0,
      last_laptop_sync_utc: devSyncRow?.s ?? null,
      now_utc: nowUtc,
    });
    this.repo.saveWidgetSnapshots(widgetSnapshots, nowUtc.toISOString(), devSyncRow?.s ?? null);

    // Ensure report builder helper remains linked cleanly
    void buildDeterministicDailyReport;

    return {
      day_ist: dayIst,
      workspace_vm,
      morning_vm,
      active_focus: activeFocus,
      due_recall_count: dueRecall.length,
      collectors_health: this.collectors.map(c => c.getHealth()),
      widget_snapshots: widgetSnapshots,
    };
  }
}
