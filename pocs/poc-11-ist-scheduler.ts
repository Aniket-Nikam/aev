/**
 * Zero-Permission PoC #11: 30-Day IST Lifecycle, Sleep/Shutdown Retrospective Recovery & Sunday Weekly Rollups
 * Uses injectable FixedIstClock, synthetic sessions, and isolated temp SQLite WAL database.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  FixedIstClock,
  addDaysIst,
  buildDeterministicDailyReport,
  buildDeterministicWeeklyReport,
  buildRetrospectiveMissingDayReports,
  getIstComponents,
  getReportingWeekMonSun,
  resolveStartupAction,
} from '../packages/core/src/index.ts';
import type { DailyReportPayload } from '../packages/core/src/index.ts';
import { PursuitRepository, PursuitSqliteConnection, runMigrations, CORE_DISCIPLINES } from '../packages/db/src/index.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const SCHEMA_DIR = path.join(REPO_ROOT, 'docs', 'schema');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-poc11-'));
const dbFile = path.join(tmpDir, 'poc11.sqlite');

try {
  const t0 = performance.now();
  const conn = new PursuitSqliteConnection(dbFile);
  runMigrations(conn, SCHEMA_DIR);
  const repo = new PursuitRepository(conn);
  repo.registerDevice({ id: 'dev-loq', device_name: 'Lenovo LOQ (Synthetic)', platform: 'windows', hardware_model: 'LENOVO 83GS' });

  // Seed 2 core disciplines quickly into temp DB
  conn.transaction(() => {
    const ins = conn.db.prepare('INSERT INTO disciplines (id, slug, name, allocation_family, created_at_utc) VALUES (?,?,?,?,?)');
    for (const d of CORE_DISCIPLINES.slice(0, 2)) {
      ins.run(d.id, d.slug, d.name, d.allocation_family, '2026-11-15T00:00:00.000Z');
    }
  });

  // Start simulation: 2026-11-16 (Monday) 08:30 IST = 2026-11-16T03:00:00Z
  const clock = new FixedIstClock('2026-11-16T03:00:00.000Z');
  const startDay = getIstComponents(clock.nowUtc()).day_ist;

  // Test pre-09:00 boot guard
  assert.equal(resolveStartupAction(clock.nowUtc(), false, false).action, 'schedule_morning_0900');

  const generatedDays = new Set<string>();
  const allReports: DailyReportPayload[] = [];
  const weeklyIds: string[] = [];

  // Simulate 30 days: Days 10..13 switched off completely (laptop off 4 days), Day 6 & 20 planned rest
  for (let d = 0; d < 30; d++) {
    const dayIst = addDaysIst(startDay, d);
    clock.setUtc(new Date(Date.parse(`${dayIst}T04:00:00.000Z`)).toISOString()); // 09:30 IST

    const isShutdownGap = d >= 10 && d <= 13;
    const isRest = d === 6 || d === 20;

    if (isShutdownGap) {
      // Laptop completely off across Days 10..13 -> skipped cleanly here!
      continue;
    }

    // Morning boot when back online on Day 14 retrospectively recovers Days 10..13
    if (d === 14) {
      const recovered = buildRetrospectiveMissingDayReports(startDay, addDaysIst(dayIst, -1), generatedDays, clock.nowUtc());
      assert.equal(recovered.length, 4, 'Expected exactly 4 powered-off missed days recovered');
      for (const r of recovered) {
        assert.equal(r.availability_status, 'application_unavailable');
        assert.equal(r.known_study_time_state, 'unknown_device_unavailable');
        assert.equal(r.recorded_study_seconds, null, 'Unknown shutdown day must remain null rather than 0');
        repo.saveDailyReportWithRevision(r, 'retrospective_fill');
        generatedDays.add(r.day_ist);
        allReports.push(r);
      }
    }

    // Check morning prompt shows once, then subsequent relaunches same day resume workspace
    assert.equal(resolveStartupAction(clock.nowUtc(), false, false).action, 'show_morning_selection');
    assert.equal(resolveStartupAction(clock.nowUtc(), true, false).action, 'resume_today_workspace');

    // Evening cutoff 22:30 IST -> 17:00 UTC
    clock.setUtc(`${dayIst}T17:00:00.000Z`);
    const rep = buildDeterministicDailyReport({
      day_ist: dayIst,
      now_utc: clock.nowUtc(),
      prompt_status: isRest ? 'planned_rest' : 'selected',
      selected_discipline_ids: isRest ? [] : [CORE_DISCIPLINES[0]!.id],
      original_plan_tasks: [],
      current_tasks: [],
      sessions: isRest
        ? []
        : [{
            id: `ses-${dayIst}`, day_ist: dayIst, discipline_id: CORE_DISCIPLINES[0]!.id, plan_task_id: null,
            device_id: 'dev-loq', session_source: 'app_timer', is_active_practice: true,
            started_at_utc: `${dayIst}T09:00:00.000Z`, ended_at_utc: `${dayIst}T10:30:00.000Z`,
            duration_seconds: 5400, is_self_reported: false, last_heartbeat_utc: null,
          }],
      recall_passed: isRest ? 0 : 4,
      recall_total: isRest ? 0 : 5,
      evidence_artifact_count: isRest ? 0 : 1,
      reflection_completeness_points: isRest ? null : 85,
      attention: null,
      consistency_pct: isRest ? null : 90,
      depth_pct: isRest ? null : 80,
      unresolved_questions: [],
    });

    repo.saveDailyReportWithRevision(rep, 'initial_auto');
    generatedDays.add(dayIst);
    allReports.push(rep);

    // Duplicate 22:30 trigger check -> must reject duplicate row insert via UNIQUE(day_ist)
    let dupBlocked = false;
    try {
      conn.db.prepare(
        `INSERT INTO daily_reports (id, day_ist, availability_status, report_completeness_status, scoring_version, performance_score, performance_rank, score_confidence_status, coverage_pct, current_revision, summary_json, generated_at_utc)
         VALUES (?, ?, 'confirmed_activity', 'final', 'v1.0.0', 80, 'Very good', 'measured', 100, 1, '{}', ?)`
      ).run(`dup-${dayIst}`, dayIst, clock.nowUtc().toISOString());
    } catch {
      dupBlocked = true;
    }
    assert.equal(dupBlocked, true, `Duplicate daily report leaked for ${dayIst}`);

    // Sunday weekly rollup (iso_weekday === 7)
    const comp = getIstComponents(clock.nowUtc());
    if (comp.iso_weekday === 7) {
      const wk = buildDeterministicWeeklyReport({
        anchor_day_ist: dayIst,
        now_utc: clock.nowUtc(),
        daily_reports: allReports,
        discipline_hours: { [CORE_DISCIPLINES[0]!.name]: 7.5 },
        neglected_disciplines: [],
        previous_week_hours: weeklyIds.length === 0 ? null : 7.5,
        previous_week_score: weeklyIds.length === 0 ? null : 82,
        prior_four_week_scores: [],
        most_improved_discipline: null,
      });
      const wid = repo.saveWeeklyReport(wk);
      weeklyIds.push(wid);
      assert.equal(wk.week_end_ist, dayIst);
    }
  }

  const dailyCount = (conn.db.prepare('SELECT COUNT(*) AS c FROM daily_reports').get() as { c: number }).c;
  const weeklyCount = (conn.db.prepare('SELECT COUNT(*) AS c FROM weekly_reports').get() as { c: number }).c;
  assert.equal(dailyCount, 30, 'Expected 30 contiguous daily reports with 0 gaps and 0 duplicates');
  assert.equal(weeklyCount, weeklyIds.length);
  assert.equal(getReportingWeekMonSun('2026-11-22').week_start_ist, '2026-11-16');

  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  conn.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  const walSize = fs.existsSync(dbFile + '-wal') ? fs.statSync(dbFile + '-wal').size : 0;
  const dbBytes = fs.statSync(dbFile).size + walSize;
  const memMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2));
  conn.close();

  console.log(JSON.stringify({
    poc: 'PoC #11 — 30-Day IST Scheduling, Shutdown Recovery & Weekly Boundary Precision',
    status: 'PASSED',
    simulated_days: dailyCount,
    retrospective_shutdown_days_recovered: 4,
    weekly_reports_generated: weeklyCount,
    duplicate_report_insertions_blocked: true,
    elapsed_ms: elapsedMs,
    temp_db_bytes: dbBytes,
    rss_memory_mb: memMb,
  }, null, 2));
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
