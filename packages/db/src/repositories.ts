import crypto from 'node:crypto';
import { computeDeduplicatedAttentionBucket } from '../../core/src/attention-dedup.ts';
import { getReportingWeekMonSun } from '../../core/src/ist-clock.ts';
import { buildDeterministicDailyReport, buildDeterministicWeeklyReport } from '../../core/src/reporting.ts';
import { verifySyncPacketEnvelope } from '../../core/src/sync-engine.ts';
import type {
  ActivityEventRecord,
  AndroidWidgetSnapshots,
  DailyReportPayload,
  DayIst,
  DeclaredCommitment,
  DeduplicatedAttentionBucket,
  Discipline,
  FocusSessionState,
  GeneratedDailyPlan,
  PlanTaskDraft,
  ProtectionRuleRecord,
  RecallItemState,
  ResourceAssociation,
  StudySessionRecord,
  SyncPacketEnvelope,
  TopicNode,
  WeeklyReportPayload,
} from '../../core/src/index.ts';
import type { PursuitSqliteConnection } from './connection.ts';

export class PursuitRepository {
  private readonly conn: PursuitSqliteConnection;

  constructor(conn: PursuitSqliteConnection) {
    this.conn = conn;
  }

  listDisciplines(includeArchived = false): Discipline[] {
    const sql = includeArchived
      ? 'SELECT * FROM disciplines ORDER BY is_core DESC, sort_order ASC, name ASC'
      : "SELECT * FROM disciplines WHERE status <> 'archived' ORDER BY is_core DESC, sort_order ASC, name ASC";
    const rows = this.conn.db.prepare(sql).all() as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: String(r.id),
      slug: String(r.slug),
      name: String(r.name),
      description: r.description ? String(r.description) : '',
      icon_key: r.icon_key ? String(r.icon_key) : 'compass',
      accent_color_hex: r.accent_color_hex ? String(r.accent_color_hex) : null,
      declared_experience: r.declared_experience ? String(r.declared_experience) : 'beginner',
      desired_proficiency: r.desired_proficiency ? String(r.desired_proficiency) : 'advanced',
      status: (r.status ? String(r.status) : 'active') as NonNullable<Discipline['status']>,
      archived_at_utc: r.archived_at_utc ? String(r.archived_at_utc) : null,
      sort_order: Number(r.sort_order ?? 100),
      allocation_family: r.allocation_family as Discipline['allocation_family'],
      theory_ratio: Number(r.theory_ratio),
      practical_ratio: Number(r.practical_ratio),
      recall_ratio: Number(r.recall_ratio),
      reflection_ratio: Number(r.reflection_ratio),
      current_stage: Number(r.current_stage) as Discipline['current_stage'],
      is_core: Number(r.is_core) === 1,
      focus_priority: Number(r.focus_priority),
      paused_until_ist: r.paused_until_ist ? String(r.paused_until_ist) : null,
      pause_reason: r.pause_reason ? String(r.pause_reason) : null,
      created_at_utc: String(r.created_at_utc),
      updated_at_utc: r.updated_at_utc ? String(r.updated_at_utc) : null,
    }));
  }

  insertCustomDiscipline(d: Discipline): void {
    this.conn.db
      .prepare(
        `INSERT INTO disciplines
         (id, slug, name, description, icon_key, accent_color_hex, declared_experience, desired_proficiency, status, sort_order,
          allocation_family, theory_ratio, practical_ratio, recall_ratio, reflection_ratio, current_stage, is_core, focus_priority, paused_until_ist, pause_reason, created_at_utc, updated_at_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
      )
      .run(
        d.id, d.slug, d.name, d.description ?? '', d.icon_key ?? 'compass', d.accent_color_hex ?? null,
        d.declared_experience ?? 'beginner', d.desired_proficiency ?? 'advanced', d.status ?? 'active', d.sort_order ?? 100,
        d.allocation_family, d.theory_ratio, d.practical_ratio, d.recall_ratio, d.reflection_ratio,
        d.current_stage, d.focus_priority, d.paused_until_ist, d.pause_reason, d.created_at_utc, d.updated_at_utc ?? d.created_at_utc
      );
  }

  renameOrUpdateDiscipline(
    disciplineId: string,
    updates: { name?: string; description?: string; icon_key?: string; accent_color_hex?: string | null },
    nowUtc: string
  ): void {
    const sets: string[] = ['updated_at_utc = ?'];
    const args: Array<string | null> = [nowUtc];
    if (updates.name !== undefined) { sets.push('name = ?'); args.push(updates.name); }
    if (updates.description !== undefined) { sets.push('description = ?'); args.push(updates.description); }
    if (updates.icon_key !== undefined) { sets.push('icon_key = ?'); args.push(updates.icon_key); }
    if (updates.accent_color_hex !== undefined) { sets.push('accent_color_hex = ?'); args.push(updates.accent_color_hex); }
    args.push(disciplineId);
    this.conn.db.prepare(`UPDATE disciplines SET ${sets.join(', ')} WHERE id = ?`).run(...args);
  }

  archiveDiscipline(disciplineId: string, nowUtc: string): void {
    this.conn.db
      .prepare("UPDATE disciplines SET status = 'archived', archived_at_utc = ?, updated_at_utc = ? WHERE id = ?")
      .run(nowUtc, nowUtc, disciplineId);
  }

  restoreDiscipline(disciplineId: string, nowUtc: string): void {
    this.conn.db
      .prepare("UPDATE disciplines SET status = 'active', archived_at_utc = NULL, updated_at_utc = ? WHERE id = ?")
      .run(nowUtc, disciplineId);
  }

  upsertTopic(t: TopicNode): void {
    this.conn.db
      .prepare(
        `INSERT INTO topics
         (id, discipline_id, parent_topic_id, slug, title, description, stage_index, sort_order, declared_experience, desired_proficiency, status, archived_at_utc, origin_device_id, created_at_utc, updated_at_utc)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           parent_topic_id=excluded.parent_topic_id,
           title=excluded.title,
           description=excluded.description,
           stage_index=excluded.stage_index,
           sort_order=excluded.sort_order,
           status=excluded.status,
           archived_at_utc=excluded.archived_at_utc,
           updated_at_utc=excluded.updated_at_utc`
      )
      .run(
        t.id, t.discipline_id, t.parent_topic_id, t.slug, t.title, t.description, t.stage_index, t.sort_order,
        t.declared_experience, t.desired_proficiency, t.status, t.archived_at_utc, t.origin_device_id, t.created_at_utc, t.updated_at_utc
      );
  }

  listTopicsForDiscipline(disciplineId: string): TopicNode[] {
    const rows = this.conn.db
      .prepare("SELECT * FROM topics WHERE discipline_id = ? AND status <> 'archived' ORDER BY stage_index ASC, sort_order ASC, title ASC")
      .all(disciplineId) as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: String(r.id),
      discipline_id: String(r.discipline_id),
      parent_topic_id: r.parent_topic_id ? String(r.parent_topic_id) : null,
      slug: String(r.slug),
      title: String(r.title),
      description: String(r.description ?? ''),
      stage_index: Number(r.stage_index) as TopicNode['stage_index'],
      sort_order: Number(r.sort_order),
      declared_experience: r.declared_experience ? String(r.declared_experience) : null,
      desired_proficiency: r.desired_proficiency ? String(r.desired_proficiency) : null,
      status: String(r.status) as TopicNode['status'],
      archived_at_utc: r.archived_at_utc ? String(r.archived_at_utc) : null,
      origin_device_id: String(r.origin_device_id),
      created_at_utc: String(r.created_at_utc),
      updated_at_utc: String(r.updated_at_utc),
    }));
  }

  reorderTopics(disciplineId: string, orderedTopicIds: readonly string[], nowUtc: string): void {
    this.conn.transaction(() => {
      const stmt = this.conn.db.prepare('UPDATE topics SET sort_order = ?, updated_at_utc = ? WHERE id = ? AND discipline_id = ?');
      orderedTopicIds.forEach((tid, idx) => stmt.run(idx + 1, nowUtc, tid, disciplineId));
    });
  }

  /** Associates an existing or manual resource with additional disciplines or topics without duplicating resources.id. */
  linkResourceAssociation(assoc: ResourceAssociation): void {
    this.conn.db
      .prepare(
        `INSERT OR IGNORE INTO resource_associations
         (id, resource_id, discipline_id, topic_id, association_role, sequence_order, origin_device_id, created_at_utc, updated_at_utc)
         VALUES (?,?,?,?,?,?,?,?,?)`
      )
      .run(
        assoc.id, assoc.resource_id, assoc.discipline_id, assoc.topic_id,
        assoc.association_role, assoc.sequence_order, assoc.origin_device_id, assoc.created_at_utc, assoc.updated_at_utc
      );
  }

  addManualOrPendingResource(params: {
    id: string;
    primary_discipline_id: string;
    resource_type: 'youtube_playlist' | 'youtube_video' | 'official_course_or_platform' | 'university_course' | 'docs_textbook' | 'practice_platform' | 'software_tool' | 'design_reference';
    title: string;
    educator_or_institution: string;
    canonical_url: string;
    playlist_id?: string | null;
    difficulty: 'foundation' | 'developing' | 'intermediate' | 'advanced' | 'expert' | 'research';
    subject_subtopic: string;
    verification_status: 'verified_live' | 'unverified_ai_suggestion' | 'manual_unverified';
    added_source: 'user_manual' | 'ai_verified_suggestion';
    now_utc: string;
  }): void {
    this.conn.transaction(() => {
      this.conn.db
        .prepare(
          `INSERT INTO resources
           (id, discipline_id, resource_type, priority_tier, title, educator_or_institution, canonical_url, playlist_id, difficulty, subject_subtopic, prerequisites_text, learning_objectives, recommended_sequence, estimated_practice_minutes, supplementary_exercises, free_access_status, verification_date_ist, availability_status, pagination_incomplete, quality_assessment, verification_status, added_source, updated_at_utc)
           VALUES (?,?,?,3,?,?,?,?,?,?,'Declared by user/proposal','',50,60,'','',?,'verified',0,'User/Proposal entry',?,?,?)`
        )
        .run(
          params.id, params.primary_discipline_id, params.resource_type, params.title, params.educator_or_institution,
          params.canonical_url, params.playlist_id ?? null, params.difficulty, params.subject_subtopic,
          params.now_utc.slice(0, 10), params.verification_status, params.added_source, params.now_utc
        );
      this.linkResourceAssociation({
        id: `assoc-${params.id}-${params.primary_discipline_id}`,
        resource_id: params.id,
        discipline_id: params.primary_discipline_id,
        topic_id: null,
        association_role: 'primary',
        sequence_order: 1,
        origin_device_id: 'dev-local',
        created_at_utc: params.now_utc,
        updated_at_utc: params.now_utc,
      });
    });
  }

  /** Marks an unavailable resource replaced cleanly while retaining historical video completions & plan links. */
  replaceUnavailableResource(oldResourceId: string, newResourceId: string, nowUtc: string): void {
    this.conn.db
      .prepare("UPDATE resources SET verification_status = 'unavailable_replaced', availability_status = 'unavailable', replaced_by_resource_id = ?, updated_at_utc = ? WHERE id = ?")
      .run(newResourceId, nowUtc, oldResourceId);
  }

  /** Records entity deletion tombstones cleanly for bidirectional LAN sync reconciliation. */
  recordTombstoneAndDeleteTopic(topicId: string, deviceId: string, nowUtc: string): void {
    this.conn.transaction(() => {
      this.conn.db
        .prepare("INSERT OR REPLACE INTO deletion_tombstones (id, entity_table, record_key, deleted_by_device_id, deleted_at_utc, sync_status) VALUES (?, 'topics', ?, ?, ?, 'pending')")
        .run(crypto.randomUUID(), topicId, deviceId, nowUtc);
      this.conn.db.prepare('DELETE FROM topics WHERE id = ?').run(topicId);
    });
  }

  hasPlanForDay(dayIst: DayIst): boolean {
    const row = this.conn.db.prepare('SELECT id FROM daily_plans WHERE day_ist = ?').get(dayIst);
    return Boolean(row);
  }

  hasDailyReportForDay(dayIst: DayIst): boolean {
    const row = this.conn.db.prepare('SELECT id FROM daily_reports WHERE day_ist = ?').get(dayIst);
    return Boolean(row);
  }

  saveGeneratedPlan(plan: GeneratedDailyPlan, originDeviceId: string): string {
    const planId = `plan-${plan.day_ist}`;
    this.conn.transaction(() => {
      this.conn.db
        .prepare(
          `INSERT INTO daily_plans
           (id, day_ist, prompt_status, available_minutes, declared_commitment_minutes, energy_level, specific_topic_note, origin_device_id, original_plan_json, created_at_utc, updated_at_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          planId, plan.day_ist, plan.prompt_status, plan.available_minutes_input,
          plan.declared_commitment_minutes, plan.energy_level, plan.specific_topic_note,
          originDeviceId, JSON.stringify(plan), plan.created_at_utc, plan.created_at_utc
        );

      const insDisc = this.conn.db.prepare('INSERT INTO daily_plan_disciplines (day_ist, discipline_id) VALUES (?, ?)');
      for (const did of plan.selected_discipline_ids) insDisc.run(plan.day_ist, did);

      const insTask = this.conn.db.prepare(
        `INSERT INTO plan_tasks
         (id, day_ist, discipline_id, objective_id, resource_video_id, tier, task_category, title, estimated_minutes, effort_weight, in_original_plan, status, completion_fraction, updated_at_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const t of plan.tasks) {
        insTask.run(
          t.id, plan.day_ist, t.discipline_id, t.objective_id, t.resource_video_id,
          t.tier, t.task_category, t.title, t.estimated_minutes, t.effort_weight,
          t.in_original_plan ? 1 : 0, t.status, t.completion_fraction, plan.created_at_utc
        );
      }
    });
    return planId;
  }

  /** Appends a prospective revision diff without mutating daily_plans.original_plan_json. */
  revisePlanProspective(
    dayIst: DayIst,
    revisedByDeviceId: string,
    reason: string,
    addedTask: PlanTaskDraft,
    nowUtc: string
  ): number {
    return this.conn.transaction(() => {
      const row = this.conn.db
        .prepare('SELECT COALESCE(MAX(revision_number), 0) AS m FROM daily_plan_revisions WHERE day_ist = ?')
        .get(dayIst) as { m: number };
      const nextRev = row.m + 1;
      this.conn.db
        .prepare(
          `INSERT INTO plan_tasks
           (id, day_ist, discipline_id, objective_id, resource_video_id, tier, task_category, title, estimated_minutes, effort_weight, in_original_plan, status, completion_fraction, updated_at_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
        )
        .run(
          addedTask.id, dayIst, addedTask.discipline_id, addedTask.objective_id, addedTask.resource_video_id,
          addedTask.tier, addedTask.task_category, addedTask.title, addedTask.estimated_minutes,
          addedTask.effort_weight, addedTask.status, addedTask.completion_fraction, nowUtc
        );
      this.conn.db
        .prepare(
          `INSERT INTO daily_plan_revisions (id, day_ist, revision_number, reason, diff_json, revised_by_device_id, created_at_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(crypto.randomUUID(), dayIst, nextRev, reason, JSON.stringify({ added_task: addedTask }), revisedByDeviceId, nowUtc);
      return nextRev;
    });
  }

  registerDevice(device: { id: string; device_name: string; platform: 'windows' | 'android'; hardware_model: string }): void {
    this.conn.db
      .prepare('INSERT OR IGNORE INTO devices (id, device_name, platform, hardware_model) VALUES (?, ?, ?, ?)')
      .run(device.id, device.device_name, device.platform, device.hardware_model);
  }

  /**
   * Idempotent activity event ingestion: duplicate (device_id, event_id) skipped cleanly via ON CONFLICT DO NOTHING,
   * while corrupted CHECK/FK/NOT NULL violations throw and roll back the atomic batch transaction.
   */
  ingestActivityEventBatch(events: readonly ActivityEventRecord[]): { inserted: number; duplicatesSkipped: number } {
    let inserted = 0;
    let duplicatesSkipped = 0;
    this.conn.transaction(() => {
      const stmt = this.conn.db.prepare(
        `INSERT INTO activity_events_raw
         (event_id, device_id, sync_seq, schema_version, event_type, data_source, start_utc, end_utc, duration_seconds, day_ist, collected_at_utc, metadata_json, confidence, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(device_id, event_id) DO NOTHING`
      );
      for (const e of events) {
        const res = stmt.run(
          e.event_id, e.device_id, e.sync_seq, e.schema_version, e.event_type, e.data_source,
          e.start_utc, e.end_utc, e.duration_seconds, e.day_ist, e.collected_at_utc,
          e.metadata_json, e.confidence, e.sync_status
        );
        if (res.changes === 1) inserted++;
        else duplicatesSkipped++;
      }
    });
    return { inserted, duplicatesSkipped };
  }

  markEventsAcked(deviceId: string, maxSyncSeq: number): number {
    const res = this.conn.db
      .prepare("UPDATE activity_events_raw SET sync_status = 'acked' WHERE device_id = ? AND sync_seq <= ? AND sync_status IN ('pending','in_flight')")
      .run(deviceId, maxSyncSeq);
    return Number(res.changes);
  }

  saveDeduplicatedBucket(b: DeduplicatedAttentionBucket, recomputedAtUtc: string): void {
    this.conn.db
      .prepare(
        `INSERT INTO deduplicated_attention_buckets
         (day_ist, laptop_only_seconds, phone_only_seconds, concurrent_ambiguous_seconds, dedup_digital_seconds,
          confirmed_offline_learning_seconds, self_reported_commitment_seconds, digital_during_commitment_seconds,
          idle_seconds, unobserved_seconds, coverage_pct, sync_completeness_status, recomputed_at_utc)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(day_ist) DO UPDATE SET
          laptop_only_seconds=excluded.laptop_only_seconds,
          phone_only_seconds=excluded.phone_only_seconds,
          concurrent_ambiguous_seconds=excluded.concurrent_ambiguous_seconds,
          dedup_digital_seconds=excluded.dedup_digital_seconds,
          confirmed_offline_learning_seconds=excluded.confirmed_offline_learning_seconds,
          self_reported_commitment_seconds=excluded.self_reported_commitment_seconds,
          digital_during_commitment_seconds=excluded.digital_during_commitment_seconds,
          idle_seconds=excluded.idle_seconds,
          unobserved_seconds=excluded.unobserved_seconds,
          coverage_pct=excluded.coverage_pct,
          sync_completeness_status=excluded.sync_completeness_status,
          recomputed_at_utc=excluded.recomputed_at_utc`
      )
      .run(
        b.day_ist, b.laptop_only_seconds, b.phone_only_seconds, b.concurrent_ambiguous_seconds,
        b.dedup_digital_seconds, b.confirmed_offline_learning_seconds, b.self_reported_commitment_seconds,
        b.digital_during_commitment_seconds, b.idle_seconds, b.unobserved_seconds,
        b.coverage_pct, b.sync_completeness_status, recomputedAtUtc
      );
  }

  /**
   * Inserts Revision 1 daily report if absent, or appends immutable Revision N+1 when later sync/reflection arrives.
   */
  saveDailyReportWithRevision(
    report: DailyReportPayload,
    reason: 'initial_auto' | 'retrospective_fill' | 'late_reflection' | 'delayed_mobile_sync' | 'classification_correction'
  ): { reportId: string; revisionNumber: number } {
    return this.conn.transaction(() => {
      const existing = this.conn.db
        .prepare('SELECT id, current_revision FROM daily_reports WHERE day_ist = ?')
        .get(report.day_ist) as { id: string; current_revision: number } | undefined;

      if (!existing) {
        const reportId = `dr-${report.day_ist}`;
        this.conn.db
          .prepare(
            `INSERT INTO daily_reports
             (id, day_ist, availability_status, report_completeness_status, scoring_version, performance_score, performance_rank, score_confidence_status, coverage_pct, current_revision, summary_json, generated_at_utc)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          )
          .run(
            reportId, report.day_ist, report.availability_status, report.completeness_status,
            report.scoring.scoring_version, report.scoring.score, report.scoring.rank,
            report.scoring.confidence_status, report.scoring.coverage_pct, JSON.stringify(report), report.generated_at_utc
          );
        this.conn.db
          .prepare(
            `INSERT INTO report_revisions (id, report_scope, report_ref_id, revision_number, revision_reason, payload_json, created_at_utc)
             VALUES (?, 'daily', ?, 1, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), reportId, reason, JSON.stringify(report), report.generated_at_utc);
        return { reportId, revisionNumber: 1 };
      }

      const nextRev = existing.current_revision + 1;
      this.conn.db
        .prepare(
          `UPDATE daily_reports
           SET availability_status = ?, report_completeness_status = ?, performance_score = ?, performance_rank = ?,
               score_confidence_status = ?, coverage_pct = ?, current_revision = ?, summary_json = ?, generated_at_utc = ?
           WHERE id = ?`
        )
        .run(
          report.availability_status, report.completeness_status, report.scoring.score, report.scoring.rank,
          report.scoring.confidence_status, report.scoring.coverage_pct, nextRev, JSON.stringify(report),
          report.generated_at_utc, existing.id
        );
      this.conn.db
        .prepare(
          `INSERT INTO report_revisions (id, report_scope, report_ref_id, revision_number, revision_reason, payload_json, created_at_utc)
           VALUES (?, 'daily', ?, ?, ?, ?, ?)`
        )
        .run(crypto.randomUUID(), existing.id, nextRev, reason, JSON.stringify(report), report.generated_at_utc);
      return { reportId: existing.id, revisionNumber: nextRev };
    });
  }

  saveWeeklyReport(w: WeeklyReportPayload): string {
    return this.saveWeeklyReportWithRevision(w, 'initial_auto').reportId;
  }

  /**
   * Inserts Revision 1 weekly report if absent, or appends immutable Revision N+1 cleanly
   * whenever delayed mobile sync or late reflections alter any affected day inside that week.
   */
  saveWeeklyReportWithRevision(
    w: WeeklyReportPayload,
    reason: 'initial_auto' | 'retrospective_fill' | 'late_reflection' | 'delayed_mobile_sync' | 'classification_correction'
  ): { reportId: string; revisionNumber: number } {
    return this.conn.transaction(() => {
      const existing = this.conn.db
        .prepare('SELECT id, current_revision FROM weekly_reports WHERE iso_week = ?')
        .get(w.iso_week) as { id: string; current_revision: number } | undefined;

      if (!existing) {
        const id = `wr-${w.iso_week}`;
        this.conn.db
          .prepare(
            `INSERT INTO weekly_reports
             (id, iso_week, week_start_ist, week_end_ist, scoring_version, weekly_score, performance_rank, coverage_pct, current_revision, summary_json, generated_at_utc)
             VALUES (?, ?, ?, ?, 'v1.0.0', ?, ?, ?, 1, ?, ?)`
          )
          .run(id, w.iso_week, w.week_start_ist, w.week_end_ist, w.weekly_score, w.performance_rank, w.reporting_coverage_pct, JSON.stringify(w), w.generated_at_utc);
        this.conn.db
          .prepare(
            `INSERT INTO report_revisions (id, report_scope, report_ref_id, revision_number, revision_reason, payload_json, created_at_utc)
             VALUES (?, 'weekly', ?, 1, ?, ?, ?)`
          )
          .run(crypto.randomUUID(), id, reason, JSON.stringify(w), w.generated_at_utc);
        return { reportId: id, revisionNumber: 1 };
      }

      const nextRev = existing.current_revision + 1;
      this.conn.db
        .prepare(
          `UPDATE weekly_reports
           SET weekly_score = ?, performance_rank = ?, coverage_pct = ?, current_revision = ?, summary_json = ?, generated_at_utc = ?
           WHERE id = ?`
        )
        .run(w.weekly_score, w.performance_rank, w.reporting_coverage_pct, nextRev, JSON.stringify(w), w.generated_at_utc, existing.id);
      this.conn.db
        .prepare(
          `INSERT INTO report_revisions (id, report_scope, report_ref_id, revision_number, revision_reason, payload_json, created_at_utc)
           VALUES (?, 'weekly', ?, ?, ?, ?, ?)`
        )
        .run(crypto.randomUUID(), existing.id, nextRev, reason, JSON.stringify(w), w.generated_at_utc);
      return { reportId: existing.id, revisionNumber: nextRev };
    });
  }

  /**
   * End-to-end delayed mobile record reconciliation:
   * Ingests late mobile activity events & offline study sessions, recomputes deduplicated sweep-line attention,
   * upgrades provisional/unavailable daily reports, and revises every impacted weekly report deterministically.
   */
  reconcileDelayedMobileRecords(params: {
    events: readonly ActivityEventRecord[];
    lateSessions: readonly StudySessionRecord[];
    commitments: readonly DeclaredCommitment[];
    nowUtc: Date;
  }): {
    eventsInserted: number;
    duplicatesSkipped: number;
    revisedDailyDays: DayIst[];
    revisedWeeklyIsoWeeks: string[];
  } {
    const ingestRes = this.ingestActivityEventBatch(params.events);
    const affectedDays = new Set<DayIst>();
    for (const ev of params.events) affectedDays.add(ev.day_ist);
    for (const s of params.lateSessions) affectedDays.add(s.day_ist);

    if (params.lateSessions.length > 0) {
      this.conn.transaction(() => {
        const insSes = this.conn.db.prepare(
          `INSERT OR IGNORE INTO study_sessions
           (id, day_ist, discipline_id, plan_task_id, device_id, session_source, is_active_practice, started_at_utc, ended_at_utc, duration_seconds, is_self_reported, last_heartbeat_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const s of params.lateSessions) {
          insSes.run(
            s.id, s.day_ist, s.discipline_id, s.plan_task_id, s.device_id, s.session_source,
            s.is_active_practice ? 1 : 0, s.started_at_utc, s.ended_at_utc, s.duration_seconds,
            s.is_self_reported ? 1 : 0, s.last_heartbeat_utc
          );
        }
      });
    }

    const devRows = this.conn.db.prepare('SELECT id, platform FROM devices').all() as Array<{ id: string; platform: 'windows' | 'android' }>;
    const devMap = new Map(devRows.map(d => [d.id, d.platform]));
    const revisedDailyDays: DayIst[] = [];
    const affectedWeeks = new Map<string, DayIst>();

    for (const dayIst of [...affectedDays].sort()) {
      const existingReportRow = this.conn.db
        .prepare('SELECT summary_json FROM daily_reports WHERE day_ist = ?')
        .get(dayIst) as { summary_json: string } | undefined;
      if (!existingReportRow) continue;

      const prevReport = JSON.parse(existingReportRow.summary_json) as DailyReportPayload;
      const dayEvents = this.conn.db
        .prepare('SELECT * FROM activity_events_raw WHERE day_ist = ?')
        .all(dayIst) as Array<Record<string, unknown>>;
      const mappedEvents: ActivityEventRecord[] = dayEvents.map(r => ({
        event_id: String(r.event_id),
        device_id: String(r.device_id),
        sync_seq: Number(r.sync_seq),
        schema_version: String(r.schema_version),
        event_type: String(r.event_type),
        data_source: String(r.data_source),
        start_utc: String(r.start_utc),
        end_utc: r.end_utc ? String(r.end_utc) : null,
        duration_seconds: Number(r.duration_seconds),
        day_ist: String(r.day_ist),
        collected_at_utc: String(r.collected_at_utc),
        metadata_json: String(r.metadata_json),
        confidence: Number(r.confidence),
        sync_status: r.sync_status as ActivityEventRecord['sync_status'],
      }));

      const daySessionRows = this.conn.db
        .prepare('SELECT * FROM study_sessions WHERE day_ist = ?')
        .all(dayIst) as Array<Record<string, unknown>>;
      const mappedSessions: StudySessionRecord[] = daySessionRows.map(r => ({
        id: String(r.id),
        day_ist: String(r.day_ist),
        discipline_id: r.discipline_id ? String(r.discipline_id) : null,
        plan_task_id: r.plan_task_id ? String(r.plan_task_id) : null,
        device_id: String(r.device_id),
        session_source: r.session_source as StudySessionRecord['session_source'],
        is_active_practice: Number(r.is_active_practice) === 1,
        started_at_utc: String(r.started_at_utc),
        ended_at_utc: r.ended_at_utc ? String(r.ended_at_utc) : null,
        duration_seconds: Number(r.duration_seconds),
        is_self_reported: Number(r.is_self_reported) === 1,
        last_heartbeat_utc: r.last_heartbeat_utc ? String(r.last_heartbeat_utc) : null,
      }));

      const bucket = computeDeduplicatedAttentionBucket({
        day_ist: dayIst,
        events: mappedEvents,
        devicePlatforms: devMap,
        offlineSessions: mappedSessions.filter(s => s.session_source === 'offline_physical' || s.session_source === 'manual_log'),
        commitments: params.commitments,
        syncCompletenessStatus: 'complete',
      });
      this.saveDeduplicatedBucket(bucket, params.nowUtc.toISOString());

      const updatedDaily = buildDeterministicDailyReport({
        day_ist: dayIst,
        now_utc: params.nowUtc,
        prompt_status: prevReport.availability_status === 'planned_rest' ? 'planned_rest' : 'selected',
        selected_discipline_ids: prevReport.selected_discipline_ids,
        original_plan_tasks: prevReport.original_plan_tasks,
        current_tasks: prevReport.revised_plan_tasks ?? prevReport.original_plan_tasks,
        sessions: mappedSessions,
        recall_passed: prevReport.recall_passed,
        recall_total: prevReport.recall_total,
        evidence_artifact_count: prevReport.evidence_artifact_count,
        reflection_completeness_points: prevReport.scoring.missing_components.includes('reflection_quality') ? null : 80,
        attention: bucket,
        consistency_pct: prevReport.scoring.missing_components.includes('consistency') ? null : 85,
        depth_pct: prevReport.scoring.missing_components.includes('depth_of_understanding') ? null : 80,
        unresolved_questions: prevReport.unresolved_questions,
        is_retrospective_shutdown: false,
      });

      this.saveDailyReportWithRevision(updatedDaily, 'delayed_mobile_sync');
      revisedDailyDays.push(dayIst);

      const wk = getReportingWeekMonSun(dayIst);
      affectedWeeks.set(wk.iso_week, dayIst);
    }

    const revisedWeeklyIsoWeeks: string[] = [];
    for (const [isoWeek, anchorDay] of affectedWeeks.entries()) {
      const existingWkRow = this.conn.db
        .prepare('SELECT summary_json FROM weekly_reports WHERE iso_week = ?')
        .get(isoWeek) as { summary_json: string } | undefined;
      if (!existingWkRow) continue;

      const prevWk = JSON.parse(existingWkRow.summary_json) as WeeklyReportPayload;
      const allDailyRows = this.conn.db
        .prepare('SELECT summary_json FROM daily_reports WHERE day_ist BETWEEN ? AND ?')
        .all(prevWk.week_start_ist, prevWk.week_end_ist) as Array<{ summary_json: string }>;
      const dailyPayloads = allDailyRows.map(r => JSON.parse(r.summary_json) as DailyReportPayload);

      const updatedWk = buildDeterministicWeeklyReport({
        anchor_day_ist: anchorDay,
        now_utc: params.nowUtc,
        daily_reports: dailyPayloads,
        discipline_hours: prevWk.hours_by_discipline,
        neglected_disciplines: prevWk.neglected_disciplines,
        previous_week_hours: prevWk.vs_previous_week_hours.previous_value,
        previous_week_score: prevWk.vs_previous_week_score.previous_value,
        prior_four_week_scores: prevWk.four_week_scores.filter(x => x.iso_week !== isoWeek),
        most_improved_discipline: prevWk.most_improved_discipline,
        unplanned_missed_commitments: prevWk.unplanned_missed_commitments,
      });
      this.saveWeeklyReportWithRevision(updatedWk, 'delayed_mobile_sync');
      revisedWeeklyIsoWeeks.push(isoWeek);
    }

    return {
      eventsInserted: ingestRes.inserted,
      duplicatesSkipped: ingestRes.duplicatesSkipped,
      revisedDailyDays,
      revisedWeeklyIsoWeeks,
    };
  }

  upsertRecallItem(item: RecallItemState): void {
    this.conn.db
      .prepare(
        `INSERT INTO recall_items
         (id, discipline_id, objective_id, prompt_text, answer_reference, interval_days, ease_factor, next_review_ist, last_outcome, last_reviewed_utc)
         VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           interval_days=excluded.interval_days,
           ease_factor=excluded.ease_factor,
           next_review_ist=excluded.next_review_ist,
           last_outcome=excluded.last_outcome,
           last_reviewed_utc=excluded.last_reviewed_utc`
      )
      .run(
        item.id, item.discipline_id, item.objective_id, item.prompt_text, item.answer_reference,
        item.interval_days, item.ease_factor, item.next_review_ist, item.last_outcome, item.last_reviewed_utc
      );
  }

  listDueRecallItemsFromDb(dayIst: DayIst): RecallItemState[] {
    const rows = this.conn.db
      .prepare('SELECT * FROM recall_items WHERE next_review_ist <= ? ORDER BY next_review_ist ASC')
      .all(dayIst) as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: String(r.id),
      discipline_id: String(r.discipline_id),
      objective_id: r.objective_id ? String(r.objective_id) : null,
      prompt_text: String(r.prompt_text),
      answer_reference: String(r.answer_reference),
      interval_days: Number(r.interval_days),
      ease_factor: Number(r.ease_factor),
      next_review_ist: String(r.next_review_ist),
      last_outcome: r.last_outcome ? (String(r.last_outcome) as RecallItemState['last_outcome']) : null,
      last_reviewed_utc: r.last_reviewed_utc ? String(r.last_reviewed_utc) : null,
    }));
  }

  upsertProtectionRule(r: ProtectionRuleRecord, updatedByDeviceId: string, nowUtc: string): void {
    this.conn.db
      .prepare(
        `INSERT INTO protection_rules
         (id, rule_scope, pattern_or_domain, category, device_target, schedule_json, expires_at_utc, is_enabled, version, updated_by_device_id, updated_at_utc)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           pattern_or_domain=excluded.pattern_or_domain,
           is_enabled=excluded.is_enabled,
           expires_at_utc=excluded.expires_at_utc,
           version=excluded.version,
           updated_by_device_id=excluded.updated_by_device_id,
           updated_at_utc=excluded.updated_at_utc`
      )
      .run(
        r.id, r.rule_scope, r.pattern_or_domain, r.category, r.device_target, r.schedule_json,
        r.expires_at_utc, r.is_enabled ? 1 : 0, r.version, updatedByDeviceId, nowUtc
      );
  }

  listProtectionRules(): ProtectionRuleRecord[] {
    const rows = this.conn.db.prepare('SELECT * FROM protection_rules ORDER BY version DESC').all() as Array<Record<string, unknown>>;
    return rows.map(r => ({
      id: String(r.id),
      rule_scope: String(r.rule_scope) as ProtectionRuleRecord['rule_scope'],
      pattern_or_domain: String(r.pattern_or_domain),
      category: String(r.category),
      device_target: String(r.device_target) as ProtectionRuleRecord['device_target'],
      schedule_json: r.schedule_json ? String(r.schedule_json) : null,
      expires_at_utc: r.expires_at_utc ? String(r.expires_at_utc) : null,
      is_enabled: Number(r.is_enabled) === 1,
      version: Number(r.version),
    }));
  }

  saveFocusSession(s: FocusSessionState, deviceId: string, syncAcrossDevices = true): void {
    this.conn.db
      .prepare(
        `INSERT INTO focus_sessions
         (id, mode, device_id, sync_across_devices, started_at_utc, scheduled_end_utc, actual_end_utc, commitment_delay_minutes, override_requested_at_utc, override_unlock_utc, status, early_end_reason, config_json)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           actual_end_utc=excluded.actual_end_utc,
           override_requested_at_utc=excluded.override_requested_at_utc,
           override_unlock_utc=excluded.override_unlock_utc,
           status=excluded.status,
           early_end_reason=excluded.early_end_reason`
      )
      .run(
        s.id, s.mode, deviceId, syncAcrossDevices ? 1 : 0, s.started_at_utc, s.scheduled_end_utc, s.actual_end_utc,
        s.commitment_delay_minutes, s.override_requested_at_utc, s.override_unlock_utc, s.status, s.early_end_reason, '{}'
      );
  }

  getActiveFocusSession(nowUtc: string): FocusSessionState | null {
    const row = this.conn.db
      .prepare("SELECT * FROM focus_sessions WHERE status IN ('active','override_pending') AND scheduled_end_utc > ? ORDER BY started_at_utc DESC LIMIT 1")
      .get(nowUtc) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      mode: String(row.mode) as FocusSessionState['mode'],
      started_at_utc: String(row.started_at_utc),
      scheduled_end_utc: String(row.scheduled_end_utc),
      actual_end_utc: row.actual_end_utc ? String(row.actual_end_utc) : null,
      commitment_delay_minutes: Number(row.commitment_delay_minutes) as FocusSessionState['commitment_delay_minutes'],
      override_requested_at_utc: row.override_requested_at_utc ? String(row.override_requested_at_utc) : null,
      override_unlock_utc: row.override_unlock_utc ? String(row.override_unlock_utc) : null,
      status: String(row.status) as FocusSessionState['status'],
      early_end_reason: row.early_end_reason ? String(row.early_end_reason) : null,
    };
  }

  saveWidgetSnapshots(snapshots: AndroidWidgetSnapshots, nowUtc: string, lastLaptopSyncUtc: string | null): void {
    const entries: Array<[keyof AndroidWidgetSnapshots, unknown, boolean]> = [
      ['daily_pursuit', snapshots.daily_pursuit, snapshots.daily_pursuit.is_stale],
      ['attention', snapshots.attention, snapshots.attention.is_stale],
      ['protection', snapshots.protection, false],
      ['quick_actions', snapshots.quick_actions, false],
      ['weekly_performance', snapshots.weekly_performance, snapshots.weekly_performance.is_stale],
    ];
    this.conn.transaction(() => {
      const stmt = this.conn.db.prepare(
        `INSERT INTO widget_snapshots (widget_key, payload_json, last_local_update_utc, last_laptop_sync_utc, is_stale, updated_at_utc)
         VALUES (?,?,?,?,?,?)
         ON CONFLICT(widget_key) DO UPDATE SET
           payload_json=excluded.payload_json,
           last_local_update_utc=excluded.last_local_update_utc,
           last_laptop_sync_utc=excluded.last_laptop_sync_utc,
           is_stale=excluded.is_stale,
           updated_at_utc=excluded.updated_at_utc`
      );
      for (const [k, payload, stale] of entries) {
        stmt.run(k, JSON.stringify(payload), nowUtc, lastLaptopSyncUtc, stale ? 1 : 0, nowUtc);
      }
    });
  }

  /**
   * Authenticates and atomically ingests a resumable LAN/offline SyncPacketEnvelope.
   * Rejects tampered packets before opening SQLite transactions; propagates tombstones safely;
   * updates device cursor only after WAL transaction succeeds cleanly.
   */
  ingestVerifiedSyncPacket(
    pkt: SyncPacketEnvelope,
    receiverNowUtc: Date
  ): {
    accepted: boolean;
    ack_max_sync_seq: number;
    events_inserted: number;
    duplicates_skipped: number;
    tombstones_applied: number;
    clock_skew_ms: number;
    error: string | null;
  } {
    const verify = verifySyncPacketEnvelope(pkt, receiverNowUtc);
    if (!verify.valid) {
      return {
        accepted: false,
        ack_max_sync_seq: 0,
        events_inserted: 0,
        duplicates_skipped: 0,
        tombstones_applied: 0,
        clock_skew_ms: 0,
        error: verify.error,
      };
    }

    let eventsInserted = 0;
    let duplicatesSkipped = 0;
    let tombstonesApplied = 0;

    this.conn.transaction(() => {
      const evRes = this.ingestActivityEventBatch(pkt.events);
      eventsInserted = evRes.inserted;
      duplicatesSkipped = evRes.duplicatesSkipped;

      if (pkt.sessions.length > 0) {
        const insSes = this.conn.db.prepare(
          `INSERT OR IGNORE INTO study_sessions
           (id, day_ist, discipline_id, plan_task_id, device_id, session_source, is_active_practice, started_at_utc, ended_at_utc, duration_seconds, is_self_reported, last_heartbeat_utc)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
        );
        for (const s of pkt.sessions) {
          insSes.run(
            s.id, s.day_ist, s.discipline_id, s.plan_task_id, s.device_id, s.session_source,
            s.is_active_practice ? 1 : 0, s.started_at_utc, s.ended_at_utc, s.duration_seconds,
            s.is_self_reported ? 1 : 0, s.last_heartbeat_utc
          );
        }
      }

      for (const t of pkt.tombstones) {
        this.conn.db
          .prepare("INSERT OR REPLACE INTO deletion_tombstones (id, entity_table, record_key, deleted_by_device_id, deleted_at_utc, sync_status) VALUES (?,?,?,?,?,'acked')")
          .run(t.id, t.entity_table, t.record_key, t.deleted_by_device_id, t.deleted_at_utc);
        if (t.entity_table === 'topics') {
          this.conn.db.prepare('DELETE FROM topics WHERE id = ?').run(t.record_key);
          tombstonesApplied++;
        }
      }

      this.conn.db
        .prepare('UPDATE devices SET last_sync_utc = ?, last_sync_cursor = MAX(last_sync_cursor, ?), last_clock_skew_ms = ? WHERE id = ?')
        .run(receiverNowUtc.toISOString(), pkt.max_sync_seq, verify.clock_skew_ms, pkt.sender_device_id);
    });

    return {
      accepted: true,
      ack_max_sync_seq: pkt.max_sync_seq,
      events_inserted: eventsInserted,
      duplicates_skipped: duplicatesSkipped,
      tombstones_applied: tombstonesApplied,
      clock_skew_ms: verify.clock_skew_ms,
      error: null,
    };
  }
}
