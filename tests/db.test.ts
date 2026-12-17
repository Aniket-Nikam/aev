import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  PursuitRepository,
  PursuitSqliteConnection,
  createVerifiedBackup,
  runMigrations,
  seedCurriculumFromJson,
} from '../packages/db/src/index.ts';
import { buildCustomDiscipline, buildDeterministicDailyReport, generateAdaptiveDailyPlan } from '../packages/core/src/index.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const SCHEMA_DIR = path.join(REPO_ROOT, 'docs', 'schema');
const LIB_JSON = path.join(REPO_ROOT, 'docs', 'RESOURCE-LIBRARY.json');

test('SQLite migration runner, full 127-resource / 3009-video seed, immutability & backup/restore', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-db-test-'));
  const dbPath = path.join(tmpDir, 'pursuit.sqlite');
  const backupDir = path.join(tmpDir, 'backups');
  let conn: PursuitSqliteConnection | null = null;
  let restored: PursuitSqliteConnection | null = null;

  try {
    conn = new PursuitSqliteConnection(dbPath);
    const migRes1 = runMigrations(conn, SCHEMA_DIR);
    assert.deepEqual(migRes1.appliedVersions, ['0001_the_pursuit', '0002_extensible_curriculum']);
    assert.equal(conn.integrityCheck(), 'ok');

    // Second run skips cleanly via checksum match
    const migRes2 = runMigrations(conn, SCHEMA_DIR);
    assert.deepEqual(migRes2.skippedVersions, ['0001_the_pursuit', '0002_extensible_curriculum']);

    // Idempotent curriculum catalog ingestion
    const seed1 = seedCurriculumFromJson(conn, LIB_JSON);
    const seed2 = seedCurriculumFromJson(conn, LIB_JSON);
    assert.equal(seed1.disciplinesSeeded, 12);
    assert.equal(seed1.resourcesSeeded, 127);
    assert.equal(seed1.videosSeeded, 3009);
    assert.equal(seed2.videosSeeded, 3009);

    const repo = new PursuitRepository(conn);
    // Custom 13th discipline without migration
    repo.insertCustomDiscipline(
      buildCustomDiscipline({
        id: 'disc-music-prod',
        slug: 'music-production',
        name: 'Music Production',
        allocation_family: 'physical_craft',
        created_at_utc: '2026-12-17T00:00:00.000Z',
      })
    );
    const allDiscs = repo.listDisciplines();
    assert.equal(allDiscs.length, 13);

    // Save generated daily plan -> confirm immutable original snapshot & prospective revision append
    repo.registerDevice({ id: 'dev-loq', device_name: 'Lenovo LOQ', platform: 'windows', hardware_model: 'LENOVO 83GS' });
    const plan = generateAdaptiveDailyPlan({
      now_utc: new Date('2026-12-17T03:45:00.000Z'),
      day_ist: '2026-12-17',
      selected_disciplines: [allDiscs[0]!],
      available_minutes_input: 150,
      energy_level: 'moderate',
      commitments: [],
      unfinished_objectives: [],
    });
    repo.saveGeneratedPlan(plan, 'dev-loq');
    assert.equal(repo.hasPlanForDay('2026-12-17'), true);

    const activeConn = conn;
    assert.throws(() => {
      activeConn.db.prepare("UPDATE daily_plans SET original_plan_json = '{}' WHERE day_ist = '2026-12-17'").run();
    }, /immutable/i);

    const revNum = repo.revisePlanProspective(
      '2026-12-17',
      'dev-loq',
      'Added targeted extra recall block',
      {
        id: 'task-rev-1',
        discipline_id: allDiscs[0]!.id,
        objective_id: null,
        resource_video_id: null,
        tier: 'target',
        task_category: 'recall_revision',
        title: 'Closed-book extra synthesis',
        estimated_minutes: 20,
        effort_weight: 20,
        in_original_plan: false,
        status: 'pending',
        completion_fraction: 0,
      },
      '2026-12-17T08:00:00.000Z'
    );
    assert.equal(revNum, 1);

    // Report Revision 1 + Revision 2 append-only check
    const rep = buildDeterministicDailyReport({
      day_ist: '2026-12-17',
      now_utc: new Date('2026-12-17T17:00:00.000Z'),
      prompt_status: 'selected',
      selected_discipline_ids: [allDiscs[0]!.id],
      original_plan_tasks: plan.tasks,
      current_tasks: plan.tasks,
      sessions: [],
      recall_passed: 2,
      recall_total: 2,
      evidence_artifact_count: 1,
      reflection_completeness_points: 80,
      attention: null,
      consistency_pct: 100,
      depth_pct: 80,
      unresolved_questions: [],
    });
    const r1 = repo.saveDailyReportWithRevision(rep, 'initial_auto');
    const r2 = repo.saveDailyReportWithRevision({ ...rep, unresolved_questions: ['Why does TLS need SNI?'] }, 'late_reflection');
    assert.equal(r1.revisionNumber, 1);
    assert.equal(r2.revisionNumber, 2);

    // Backup & Restore round-trip
    const bkp = createVerifiedBackup(conn, backupDir, 'manual_plain');
    assert.ok(bkp.sizeBytes > 100_000);
    conn.close();
    conn = null;

    restored = new PursuitSqliteConnection(bkp.filePath);
    assert.equal(restored.integrityCheck(), 'ok');
    const vidCount = (restored.db.prepare('SELECT COUNT(*) AS c FROM resource_videos').get() as { c: number }).c;
    assert.equal(vidCount, 3009);
    restored.close();
    restored = null;
  } finally {
    try { conn?.close(); } catch {}
    try { restored?.close(); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 }); } catch {}
  }
});
