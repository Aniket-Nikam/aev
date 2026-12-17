/**
 * Scalability test: dynamically creates 105 custom disciplines (117 total including 12 core),
 * nested hierarchical topics, shared cross-discipline associations, adaptive neglect evaluation,
 * rename propagation, archive/restore, bounded widgets, and planning performance under synthetic load.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildCustomDiscipline,
  buildDeterministicDailyReport,
  evaluateDisciplineRecency,
  generateAdaptiveDailyPlan,
} from '../packages/core/src/index.ts';
import type { AllocationFamily } from '../packages/core/src/index.ts';
import {
  PursuitRepository,
  PursuitSqliteConnection,
  runMigrations,
  seedCurriculumFromJson,
} from '../packages/db/src/index.ts';
import {
  buildBoundedWidgetSummary,
  buildLearnLibraryViewModel,
  buildMorningSelectionViewModel,
} from '../packages/ui-contracts/src/index.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const SCHEMA_DIR = path.join(REPO_ROOT, 'docs', 'schema');
const LIB_JSON = path.join(REPO_ROOT, 'docs', 'RESOURCE-LIBRARY.json');
const FAMILIES: AllocationFamily[] = ['technical_lab', 'physical_craft', 'textual_dialectical', 'design_business'];

test('Scalability: 100+ dynamically created disciplines across DB, planner, recency, and UI contracts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-scale100-'));
  const dbPath = path.join(tmpDir, 'scale100.sqlite');
  let conn: PursuitSqliteConnection | null = null;

  try {
    conn = new PursuitSqliteConnection(dbPath);
    runMigrations(conn, SCHEMA_DIR);
    seedCurriculumFromJson(conn, LIB_JSON);
    const repo = new PursuitRepository(conn);

    // Dynamically insert 105 disciplines (N = 13..117)
    const CUSTOM_COUNT = 105;
    conn.transaction(() => {
      for (let i = 1; i <= CUSTOM_COUNT; i++) {
        const fam = FAMILIES[i % FAMILIES.length]!;
        const d = buildCustomDiscipline({
          id: `disc-scale-${String(i).padStart(3, '0')}`,
          slug: `scale-track-${i}`,
          name: `Scale Specialization ${i}`,
          description: `Dynamic field ${i}`,
          icon_key: i % 2 === 0 ? 'cpu' : 'compass',
          accent_color_hex: '#0F766E',
          declared_experience: i % 3 === 0 ? 'intermediate' : 'beginner',
          desired_proficiency: i % 5 === 0 ? 'research' : 'advanced',
          sort_order: 100 + i,
          allocation_family: fam,
          created_at_utc: '2026-12-01T00:00:00.000Z',
        });
        d.intended_cadence_days = 7 + (i % 14);
        d.user_preference = i % 4 === 0 ? 'relaxed' : 'standard';
        repo.insertCustomDiscipline(d);

        repo.upsertTopic({
          id: `top-root-${i}`,
          discipline_id: d.id,
          parent_topic_id: null,
          slug: `foundations-${i}`,
          title: `Foundations ${i}`,
          description: 'Stage 1 root module',
          stage_index: 1,
          sort_order: 1,
          declared_experience: 'beginner',
          desired_proficiency: 'advanced',
          status: 'active',
          archived_at_utc: null,
          origin_device_id: 'dev-loq',
          created_at_utc: '2026-12-01T00:00:00.000Z',
          updated_at_utc: '2026-12-01T00:00:00.000Z',
        });
        repo.upsertTopic({
          id: `top-child-${i}`,
          discipline_id: d.id,
          parent_topic_id: `top-root-${i}`,
          slug: `applied-${i}`,
          title: `Applied Practice ${i}`,
          description: 'Nested subtopic',
          stage_index: 2,
          sort_order: 1,
          declared_experience: 'beginner',
          desired_proficiency: 'advanced',
          status: 'active',
          archived_at_utc: null,
          origin_device_id: 'dev-loq',
          created_at_utc: '2026-12-01T00:00:00.000Z',
          updated_at_utc: '2026-12-01T00:00:00.000Z',
        });
      }
    });

    const allDiscs = repo.listDisciplines();
    assert.equal(allDiscs.length, 12 + CUSTOM_COUNT);
    assert.ok(allDiscs.length >= 112);

    // Share one existing canonical playlist across 20 custom disciplines without duplicating resources rows
    const sharedResId = (conn.db.prepare('SELECT id FROM resources LIMIT 1').get() as { id: string }).id;
    const baseResCount = (conn.db.prepare('SELECT COUNT(*) AS c FROM resources').get() as { c: number }).c;
    for (let k = 1; k <= 20; k++) {
      repo.linkResourceAssociation({
        id: `assoc-scale-${k}`,
        resource_id: sharedResId,
        discipline_id: `disc-scale-${String(k).padStart(3, '0')}`,
        topic_id: `top-child-${k}`,
        association_role: 'shared_cross_discipline',
        sequence_order: k,
        origin_device_id: 'dev-loq',
        created_at_utc: '2026-12-17T00:00:00.000Z',
        updated_at_utc: '2026-12-17T00:00:00.000Z',
      });
    }
    const postResCount = (conn.db.prepare('SELECT COUNT(*) AS c FROM resources').get() as { c: number }).c;
    assert.equal(postResCount, baseResCount, 'Canonical resources count must never inflate on cross-links');

    // Rename & archive subset, confirm plan/report link continuity via immutable ID
    const targetTrack = allDiscs.find(d => d.id === 'disc-scale-050')!;
    const plan = generateAdaptiveDailyPlan({
      now_utc: new Date('2026-12-17T04:00:00.000Z'),
      day_ist: '2026-12-17',
      selected_disciplines: [targetTrack, allDiscs.find(d => d.id === 'disc-scale-075')!],
      available_minutes_input: 160,
      energy_level: 'moderate',
      commitments: [],
      unfinished_objectives: [],
    });
    repo.saveGeneratedPlan(plan, 'dev-loq');

    repo.renameOrUpdateDiscipline('disc-scale-050', { name: 'Category Theory & Topoi' }, '2026-12-17T06:00:00.000Z');
    repo.archiveDiscipline('disc-scale-099', '2026-12-17T06:00:00.000Z');
    assert.equal(repo.listDisciplines(false).length, 116);
    assert.equal(repo.listDisciplines(true).length, 117);
    assert.equal(repo.listDisciplines(false).find(d => d.id === 'disc-scale-050')!.name, 'Category Theory & Topoi');

    // Restore archived discipline cleanly
    repo.restoreDiscipline('disc-scale-099', '2026-12-17T07:00:00.000Z');
    assert.equal(repo.listDisciplines(false).length, 117);

    // Evaluate adaptive recency across all 117 disciplines with deep specialization context
    const recencyMap = new Map(
      repo.listDisciplines().map((d, idx) => [
        d.id,
        evaluateDisciplineRecency(d, idx % 2 === 0 ? '2026-12-01' : '2026-12-15', '2026-12-17', {
          focus_strategy: 'deep_specialization',
          active_specialization_ids: new Set(['disc-scale-050']),
        }),
      ])
    );
    assert.equal(recencyMap.size, 117);
    assert.equal(recencyMap.get('disc-scale-002')!.status, 'deliberate_specialization');

    // UI presenters scale cleanly at 117 tracks
    const morningVm = buildMorningSelectionViewModel('2026-12-17', repo.listDisciplines(), recencyMap);
    assert.equal(morningVm.cards.length, 117);

    const topicsByDisc = new Map<string, ReturnType<PursuitRepository['listTopicsForDiscipline']>>();
    for (const d of repo.listDisciplines()) {
      topicsByDisc.set(d.id, repo.listTopicsForDiscipline(d.id));
    }
    const filteredVm = buildLearnLibraryViewModel(repo.listDisciplines(), topicsByDisc, 'Topoi', false);
    assert.equal(filteredVm.total_active_disciplines, 117);
    assert.equal(filteredVm.visible_disciplines.length, 1);
    assert.equal(filteredVm.visible_disciplines[0]!.topics.length, 2);

    // Bounded Glance widget handles 10+ concurrent selected tracks with explicit "+N more" pill
    const widgetVm = buildBoundedWidgetSummary(repo.listDisciplines().slice(0, 14), 3, 7, 120);
    assert.equal(widgetVm.overflow_discipline_badge, '+12 more');

    const dailyReport = buildDeterministicDailyReport({
      day_ist: '2026-12-17',
      now_utc: new Date('2026-12-17T17:00:00.000Z'),
      prompt_status: 'selected',
      selected_discipline_ids: ['disc-scale-050'],
      original_plan_tasks: plan.tasks,
      current_tasks: plan.tasks,
      sessions: [],
      recall_passed: 0,
      recall_total: 0,
      evidence_artifact_count: 0,
      reflection_completeness_points: 75,
      attention: null,
      consistency_pct: 80,
      depth_pct: 70,
      unresolved_questions: [],
    });
    assert.equal(dailyReport.selected_discipline_ids[0], 'disc-scale-050');
  } finally {
    try { conn?.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 });
  }
});
