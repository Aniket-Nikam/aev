import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const schema0001Path = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '0001_the_pursuit.sql');
const schema0002Path = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '0002_extensible_curriculum.sql');
const sql0001 = fs.readFileSync(schema0001Path, 'utf8');
const sql0002 = fs.readFileSync(schema0002Path, 'utf8');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-schema-test-'));
const dbFile = path.join(tmpDir, 'test.sqlite');
const backupFile = path.join(tmpDir, 'backup.sqlite');

let db, restored;
try {
  db = new DatabaseSync(dbFile);
  db.exec(sql0001);

  // 1. Verify tables & views exist
  const objects = db.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'").all();
  const names = new Set(objects.map(o => o.name));
  const expectedTables = [
    'schema_migrations', 'backup_history', 'disciplines', 'resources', 'resource_videos',
    'learning_objectives', 'objective_prerequisites', 'recall_items', 'assessment_versions',
    'evidence_artifacts', 'stage_assessments', 'declared_commitments', 'daily_plans',
    'daily_plan_disciplines', 'plan_tasks', 'daily_plan_revisions', 'study_sessions',
    'daily_reflections', 'devices', 'activity_events_raw', 'classification_categories',
    'activity_classifications', 'classification_corrections', 'deduplicated_attention_buckets',
    'geofence_zones', 'deletion_tombstones', 'unresolved_sync_conflicts', 'protection_rules',
    'focus_sessions', 'protection_events', 'scoring_versions', 'daily_reports',
    'report_revisions', 'weekly_reports', 'ai_inference_logs', 'widget_snapshots'
  ];
  for (const t of expectedTables) assert.ok(names.has(t), `Missing table: ${t}`);
  assert.ok(names.has('v_discipline_activity_recency'), 'Missing view v_discipline_activity_recency');
  assert.ok(names.has('v_pending_sync_summary'), 'Missing view v_pending_sync_summary');

  // 2. Verify seeds
  const scoring = db.prepare("SELECT version FROM scoring_versions WHERE version = 'v1.0.0'").get();
  assert.equal(scoring.version, 'v1.0.0');
  const catCount = db.prepare('SELECT COUNT(*) AS c FROM classification_categories').get().c;
  assert.equal(catCount, 11);

  // 3. Test foreign keys & ratio constraint
  assert.throws(() => {
    db.prepare(`INSERT INTO disciplines (id, slug, name, allocation_family, theory_ratio, practical_ratio, recall_ratio, reflection_ratio, created_at_utc)
      VALUES ('d-bad','bad','Bad','technical_lab',0.5,0.5,0.5,0.5,'2026-12-17T00:00:00Z')`).run();
  }, /CHECK constraint/i);

  db.prepare(`INSERT INTO disciplines (id, slug, name, allocation_family, created_at_utc)
    VALUES ('d-ai','artificial-intelligence','Artificial Intelligence','technical_lab','2026-12-17T00:00:00Z')`).run();

  // 4. Test immutable daily_plans.original_plan_json trigger
  db.prepare(`INSERT INTO daily_plans (id, day_ist, prompt_status, origin_device_id, original_plan_json, created_at_utc, updated_at_utc)
    VALUES ('p1','2026-12-17','selected','dev-loq','{"v":1}','2026-12-17T03:30:00Z','2026-12-17T03:30:00Z')`).run();
  assert.throws(() => {
    db.prepare(`UPDATE daily_plans SET original_plan_json = '{"v":2}' WHERE day_ist = '2026-12-17'`).run();
  }, /immutable/i);

  // 5. Test immutable report_revisions trigger
  db.prepare(`INSERT INTO daily_reports (id, day_ist, availability_status, report_completeness_status, scoring_version, performance_rank, score_confidence_status, coverage_pct, summary_json, generated_at_utc)
    VALUES ('r1','2026-12-17','confirmed_activity','final','v1.0.0','Good','measured',90.0,'{}','2026-12-17T17:00:00Z')`).run();
  db.prepare(`INSERT INTO report_revisions (id, report_scope, report_ref_id, revision_number, revision_reason, payload_json, created_at_utc)
    VALUES ('rev1','daily','r1',1,'initial_auto','{}','2026-12-17T17:00:00Z')`).run();
  assert.throws(() => {
    db.prepare(`UPDATE report_revisions SET payload_json = '{"tampered":true}' WHERE id = 'rev1'`).run();
  }, /append-only/i);

  // 6. Test unsynced activity_events_raw delete guard & idempotent sync ACK flow
  db.prepare(`INSERT INTO devices (id, device_name, platform, hardware_model) VALUES ('dev-s25','Galaxy S25','android','SM-S931B')`).run();
  db.prepare(`INSERT INTO activity_events_raw (event_id, device_id, sync_seq, schema_version, event_type, data_source, start_utc, duration_seconds, day_ist, collected_at_utc, metadata_json, confidence, sync_status)
    VALUES ('evt-1','dev-s25',1,'1.0.0','android_app_session','android_usage_stats','2026-12-17T04:00:00Z',600,'2026-12-17','2026-12-17T04:10:00Z','{}',0.9,'pending')`).run();

  assert.throws(() => {
    db.prepare(`DELETE FROM activity_events_raw WHERE event_id = 'evt-1'`).run();
  }, /before receiver ACK/i);

  // Duplicate event delivery test (INSERT OR IGNORE)
  const dupRes = db.prepare(`INSERT OR IGNORE INTO activity_events_raw (event_id, device_id, sync_seq, schema_version, event_type, data_source, start_utc, duration_seconds, day_ist, collected_at_utc, metadata_json, confidence, sync_status)
    VALUES ('evt-1','dev-s25',1,'1.0.0','android_app_session','android_usage_stats','2026-12-17T04:00:00Z',600,'2026-12-17','2026-12-17T04:10:00Z','{}',0.9,'pending')`).run();
  assert.equal(dupRes.changes, 0);

  // ACK permits cleanup/delete
  db.prepare(`UPDATE activity_events_raw SET sync_status = 'acked' WHERE event_id = 'evt-1'`).run();
  const delRes = db.prepare(`DELETE FROM activity_events_raw WHERE event_id = 'evt-1'`).run();
  assert.equal(delRes.changes, 1);

  // 7. Test deduplicated_attention_buckets invariant check
  assert.throws(() => {
    db.prepare(`INSERT INTO deduplicated_attention_buckets (day_ist, laptop_only_seconds, phone_only_seconds, concurrent_ambiguous_seconds, dedup_digital_seconds, sync_completeness_status, recomputed_at_utc)
      VALUES ('2026-12-17', 100, 100, 50, 999, 'complete', '2026-12-17T17:00:00Z')`).run();
  }, /CHECK constraint/i);

  // 7b. Full live catalog ingestion verification against docs/RESOURCE-LIBRARY.json
  const jsonPath = path.resolve(path.dirname(schema0001Path), '..', 'RESOURCE-LIBRARY.json');
  const lib = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const discSeed = [
    ['d-cyber', 'cybersecurity', 'Cybersecurity', 'technical_lab'],
    ['d-phil', 'philosophy', 'Philosophy', 'textual_dialectical'],
    ['d-ai', 'artificial-intelligence', 'Artificial Intelligence', 'technical_lab'],
    ['d-ds', 'data-science-math', 'Data Science and Mathematics', 'technical_lab'],
    ['d-prompt', 'prompt-context-engineering', 'Prompt Engineering and Context Engineering', 'technical_lab'],
    ['d-fe', 'frontend-engineering', 'Frontend Engineering', 'technical_lab'],
    ['d-be', 'backend-system-design', 'Backend Engineering and System Design', 'technical_lab'],
    ['d-ux', 'ui-ux-design', 'UI/UX Design', 'design_business'],
    ['d-web', 'website-redesign-creative-web', 'Website Redesigning and Creative Web Development', 'design_business'],
    ['d-biz', 'business-entrepreneurship', 'Business, Entrepreneurship and Customer Acquisition', 'design_business'],
    ['d-gtr', 'guitar', 'Guitar', 'physical_craft'],
    ['d-art', 'drawing-visual-art', 'Drawing and Visual Art', 'physical_craft']
  ];
  const insDisc = db.prepare(`INSERT OR IGNORE INTO disciplines (id, slug, name, allocation_family, created_at_utc) VALUES (?,?,?,?, '2026-12-17T00:00:00Z')`);
  for (const [id, slug, name, fam] of discSeed) insDisc.run(id, slug, name, fam);
  const discByName = new Map(discSeed.map(([id, , name]) => [name, id]));

  const insRes = db.prepare(`INSERT INTO resources (
    id, discipline_id, resource_type, priority_tier, title, educator_or_institution, canonical_url,
    playlist_id, difficulty, subject_subtopic, prerequisites_text, learning_objectives,
    recommended_sequence, estimated_practice_minutes, supplementary_exercises, free_access_status,
    verification_date_ist, availability_status, pagination_incomplete, quality_assessment
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insVid = db.prepare(`INSERT INTO resource_videos (
    id, resource_id, sequence_index, video_id, stable_video_id, title, canonical_url,
    duration_text, duration_seconds, publication_date, relative_published_observed
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);

  let totalVidsInserted = 0;
  for (const r of lib.resources) {
    const discId = discByName.get(r.discipline);
    assert.ok(discId, `Unknown discipline in RESOURCE-LIBRARY.json: ${r.discipline}`);
    insRes.run(
      r.resource_id, discId, r.resource_type === 'youtube_playlist' ? 'youtube_playlist' : 'official_course_or_platform',
      r.priority_tier || 1, r.title, r.educator_or_institution, r.canonical_url, r.playlist_id || null,
      r.difficulty || 'foundation', r.subject_subtopic || 'General',
      String(r.prerequisites || 'None'), String(r.learning_objectives || ''),
      r.recommended_sequence || 1, Math.round((r.estimated_practice_hours || 1) * 60),
      String(r.recommended_supplementary_exercises || ''), String(r.free_access_status || 'free'),
      r.verification_date || '2026-12-17', 'verified', r.pagination_incomplete ? 1 : 0, r.resource_quality_assessment || ''
    );
    for (const v of r.videos) {
      insVid.run(
        `${r.resource_id}::${v.video_id}`, r.resource_id, v.index, v.video_id, v.stable_video_id,
        v.title, v.url, v.duration, null, v.publication_date || 'unknown', v.relative_published_observed || null
      );
      totalVidsInserted++;
    }
  }
  assert.equal(totalVidsInserted, lib.summary.total_verified_videos);

  // 7c. Execute 0002_extensible_curriculum.sql upgrade ON TOP OF live 0001 seeded data & verify extensibility!
  db.exec(sql0002);
  const assocBackfillCount = db.prepare('SELECT COUNT(*) AS c FROM resource_associations').get().c;
  assert.equal(assocBackfillCount, lib.resources.length, 'Expected 0002 backfill of all existing resource_associations');

  // Add 13th..20th disciplines dynamically, nested topics, shared cross-discipline resource, rename & archive/restore
  for (let n = 13; n <= 20; n++) {
    db.prepare(`INSERT INTO disciplines (id, slug, name, description, icon_key, accent_color_hex, declared_experience, desired_proficiency, allocation_family, sort_order, created_at_utc, updated_at_utc)
      VALUES (?, ?, ?, 'Dynamic custom track', 'layers', '#2E6F4E', 'beginner', 'specialist', 'technical_lab', ?, '2026-12-17T06:00:00Z', '2026-12-17T06:00:00Z')`)
      .run(`d-ext-${n}`, `custom-disc-${n}`, `Custom Discipline ${n}`, n);
  }
  const totalDiscs = db.prepare('SELECT COUNT(*) AS c FROM disciplines').get().c;
  assert.equal(totalDiscs, 20);

  // Hierarchical topics & subtopics under Discipline 13
  db.prepare(`INSERT INTO topics (id, discipline_id, parent_topic_id, slug, title, stage_index, sort_order, origin_device_id, created_at_utc, updated_at_utc)
    VALUES ('t-top', 'd-ext-13', NULL, 'kinematics', 'Kinematics Foundations', 1, 1, 'dev-loq', '2026-12-17T06:00:00Z', '2026-12-17T06:00:00Z')`).run();
  db.prepare(`INSERT INTO topics (id, discipline_id, parent_topic_id, slug, title, stage_index, sort_order, origin_device_id, created_at_utc, updated_at_utc)
    VALUES ('t-sub', 'd-ext-13', 't-top', 'inverse-kinematics', 'Inverse Kinematics Solvers', 2, 1, 'dev-loq', '2026-12-17T06:00:00Z', '2026-12-17T06:00:00Z')`).run();

  // Share an existing verified playlist (without duplicating canonical resources row!)
  const sharedRes = lib.resources.find(r => r.resource_type === 'youtube_playlist');
  const mitId = sharedRes.resource_id;
  db.prepare(`INSERT INTO resource_associations (id, resource_id, discipline_id, topic_id, association_role, sequence_order, origin_device_id, created_at_utc, updated_at_utc)
    VALUES ('assoc-shared-13', ?, 'd-ext-13', 't-sub', 'shared_cross_discipline', 1, 'dev-loq', '2026-12-17T06:00:00Z', '2026-12-17T06:00:00Z')`)
    .run(mitId);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM resources WHERE id = ?').get(mitId).c, 1);

  // Rename & archive/restore without destroying reports/records
  db.prepare(`UPDATE disciplines SET name = 'Robotics & Embodied Control', status = 'archived', archived_at_utc = '2026-12-17T06:10:00Z' WHERE id = 'd-ext-13'`).run();
  const recRow = db.prepare(`SELECT status, linked_resource_count, active_topic_count FROM v_discipline_activity_recency WHERE discipline_id = 'd-ext-13'`).get();
  assert.equal(recRow.status, 'archived');
  assert.equal(recRow.linked_resource_count, 1);
  assert.equal(recRow.active_topic_count, 2);

  // Restore cleanly
  db.prepare(`UPDATE disciplines SET status = 'active', archived_at_utc = NULL WHERE id = 'd-ext-13'`).run();
  assert.equal(db.prepare(`SELECT status FROM disciplines WHERE id = 'd-ext-13'`).get().status, 'active');

  const fkViolations = db.prepare('PRAGMA foreign_key_check;').all();
  assert.equal(fkViolations.length, 0, 'Foreign key violations after 0002 migration + extensible seed');

  // 8. Test backup & restoration via VACUUM INTO + integrity_check
  db.exec(`VACUUM INTO '${backupFile.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`);
  db.close();

  restored = new DatabaseSync(backupFile);
  const integrity = restored.prepare('PRAGMA integrity_check;').get();
  assert.equal(integrity.integrity_check, 'ok');
  const restoredPlan = restored.prepare("SELECT prompt_status FROM daily_plans WHERE day_ist = '2026-12-17'").get();
  assert.equal(restoredPlan.prompt_status, 'selected');
  restored.close();
  restored = null;

  console.log(`SCHEMA VALIDATION PASSED: ${expectedTables.length} 0001 tables + 0002 extensible migration (20 disciplines, topics, shared resources, archive/restore) + triggers + backup/restore verified.`);
} finally {
  try { db?.close(); } catch {}
  try { restored?.close(); } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 40 }); } catch {}
}
