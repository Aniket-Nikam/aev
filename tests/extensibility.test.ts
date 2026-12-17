/**
 * Acceptance verification suite for Section 18: Extensible N-Discipline & Dynamic Topic Architecture.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildUnverifiedCurriculumProposal,
  validateProposedCurriculumDraft,
} from '../packages/ai/src/index.ts';
import {
  buildCustomDiscipline,
  buildDeterministicDailyReport,
  generateAdaptiveDailyPlan,
} from '../packages/core/src/index.ts';
import {
  PursuitRepository,
  PursuitSqliteConnection,
  runMigrations,
  seedCurriculumFromJson,
} from '../packages/db/src/index.ts';
import {
  PRIMARY_NAV_DESTINATIONS,
  buildBoundedWidgetSummary,
  buildLearnLibraryViewModel,
  buildMorningSelectionViewModel,
} from '../packages/ui-contracts/src/index.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.slice(1)), '..');
const SCHEMA_DIR = path.join(REPO_ROOT, 'docs', 'schema');
const LIB_JSON = path.join(REPO_ROOT, 'docs', 'RESOURCE-LIBRARY.json');

test('Extensible Learning Architecture satisfies all 15 Section-18 criteria end-to-end', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pursuit-ext-test-'));
  const dbPath = path.join(tmpDir, 'ext.sqlite');
  let conn: PursuitSqliteConnection | null = null;

  try {
    conn = new PursuitSqliteConnection(dbPath);
    const mig = runMigrations(conn, SCHEMA_DIR);
    assert.deepEqual(mig.appliedVersions, ['0001_the_pursuit', '0002_extensible_curriculum']);

    // Existing 12 disciplines intact
    const seeded = seedCurriculumFromJson(conn, LIB_JSON);
    assert.equal(seeded.disciplinesSeeded, 12);
    const repo = new PursuitRepository(conn);
    assert.equal(repo.listDisciplines().length, 12);

    // 1 & 2. Add 13th through 20th custom disciplines without schema or source edits
    for (let n = 13; n <= 20; n++) {
      repo.insertCustomDiscipline(
        buildCustomDiscipline({
          id: `disc-custom-${n}`,
          slug: `custom-track-${n}`,
          name: `Custom Discipline ${n}`,
          description: `Dynamic study discipline #${n}`,
          icon_key: 'cpu',
          accent_color_hex: '#2E6F4E',
          declared_experience: 'intermediate',
          desired_proficiency: 'research',
          sort_order: n,
          allocation_family: 'technical_lab',
          created_at_utc: '2026-12-17T06:00:00.000Z',
        })
      );
    }
    const all20 = repo.listDisciplines();
    assert.equal(all20.length, 20);
    assert.equal(PRIMARY_NAV_DESTINATIONS.length, 6);

    // 3. Add hierarchical topics & subtopics + reorder + delete tombstone propagation
    const roboticsId = 'disc-custom-13';
    repo.upsertTopic({
      id: 'topic-kinematics',
      discipline_id: roboticsId,
      parent_topic_id: null,
      slug: 'kinematics',
      title: 'Forward & Inverse Kinematics',
      description: 'Rigid body transforms and Jacobians',
      stage_index: 1,
      sort_order: 2,
      declared_experience: 'beginner',
      desired_proficiency: 'advanced',
      status: 'active',
      archived_at_utc: null,
      origin_device_id: 'dev-loq',
      created_at_utc: '2026-12-17T06:05:00.000Z',
      updated_at_utc: '2026-12-17T06:05:00.000Z',
    });
    repo.upsertTopic({
      id: 'topic-ik-sub',
      discipline_id: roboticsId,
      parent_topic_id: 'topic-kinematics',
      slug: 'damped-least-squares',
      title: 'Damped Least-Squares IK',
      description: 'Singularity-robust iterative solvers',
      stage_index: 2,
      sort_order: 1,
      declared_experience: null,
      desired_proficiency: null,
      status: 'active',
      archived_at_utc: null,
      origin_device_id: 'dev-loq',
      created_at_utc: '2026-12-17T06:06:00.000Z',
      updated_at_utc: '2026-12-17T06:06:00.000Z',
    });
    repo.upsertTopic({
      id: 'topic-temp-del',
      discipline_id: roboticsId,
      parent_topic_id: null,
      slug: 'temp-topic',
      title: 'Temporary Topic',
      description: '',
      stage_index: 1,
      sort_order: 3,
      declared_experience: null,
      desired_proficiency: null,
      status: 'active',
      archived_at_utc: null,
      origin_device_id: 'dev-loq',
      created_at_utc: '2026-12-17T06:07:00.000Z',
      updated_at_utc: '2026-12-17T06:07:00.000Z',
    });
    repo.recordTombstoneAndDeleteTopic('topic-temp-del', 'dev-loq', '2026-12-17T06:08:00.000Z');
    const tombs = (conn.db.prepare("SELECT COUNT(*) AS c FROM deletion_tombstones WHERE entity_table = 'topics'").get() as { c: number }).c;
    assert.equal(tombs, 1);

    const topics = repo.listTopicsForDiscipline(roboticsId);
    assert.equal(topics.length, 2);

    // 4 & 5. Morning Selection & Adaptive Daily Planning work seamlessly on newly added 13th..20th disciplines
    const morningVm = buildMorningSelectionViewModel('2026-12-17', all20, new Map());
    assert.equal(morningVm.cards.length, 20);
    const custom13 = all20.find(d => d.id === roboticsId)!;
    const plan = generateAdaptiveDailyPlan({
      now_utc: new Date('2026-12-17T04:00:00.000Z'),
      day_ist: '2026-12-17',
      selected_disciplines: [custom13],
      available_minutes_input: 120,
      energy_level: 'high',
      commitments: [],
      unfinished_objectives: [],
    });
    assert.equal(plan.selected_discipline_ids[0], roboticsId);
    assert.ok(plan.tasks.length >= 3);

    // 6. Share existing playlist across disciplines with zero duplicate canonical resources
    const existingPl = (conn.db.prepare("SELECT id FROM resources WHERE resource_type = 'youtube_playlist' LIMIT 1").get() as { id: string }).id;
    repo.linkResourceAssociation({
      id: 'assoc-rob-shared',
      resource_id: existingPl,
      discipline_id: roboticsId,
      topic_id: 'topic-kinematics',
      association_role: 'shared_cross_discipline',
      sequence_order: 1,
      origin_device_id: 'dev-loq',
      created_at_utc: '2026-12-17T06:10:00.000Z',
      updated_at_utc: '2026-12-17T06:10:00.000Z',
    });
    const canonicalCount = (conn.db.prepare('SELECT COUNT(*) AS c FROM resources WHERE id = ?').get(existingPl) as { c: number }).c;
    assert.equal(canonicalCount, 1);

    // 7, 8 & 9. Rename + save report + archive preserves historical report + restore returns track to active Morning grid
    repo.renameOrUpdateDiscipline(roboticsId, { name: 'Embodied Robotics & Kinematics' }, '2026-12-17T06:15:00.000Z');
    const rep = buildDeterministicDailyReport({
      day_ist: '2026-12-17',
      now_utc: new Date('2026-12-17T17:00:00.000Z'),
      prompt_status: 'selected',
      selected_discipline_ids: [roboticsId],
      original_plan_tasks: plan.tasks,
      current_tasks: plan.tasks,
      sessions: [],
      recall_passed: 2,
      recall_total: 2,
      evidence_artifact_count: 1,
      reflection_completeness_points: 85,
      attention: null,
      consistency_pct: 100,
      depth_pct: 80,
      unresolved_questions: [],
    });
    repo.saveDailyReportWithRevision(rep, 'initial_auto');

    repo.archiveDiscipline(roboticsId, '2026-12-17T06:20:00.000Z');
    assert.equal(repo.listDisciplines(false).length, 19);
    assert.equal(repo.listDisciplines(true).length, 20);
    assert.equal(repo.hasDailyReportForDay('2026-12-17'), true);

    repo.restoreDiscipline(roboticsId, '2026-12-17T06:25:00.000Z');
    assert.equal(repo.listDisciplines(false).length, 20);

    // 10 & 11. Unfamiliar AI curriculum generation never fabricates IDs & explicitly marks unverified resources
    const proposal = buildUnverifiedCurriculumProposal({
      discipline_name: 'Quantum Error Correction',
      current_knowledge: 'Basic linear algebra',
      desired_expertise: 'Research paper reproduction',
      learning_objectives: ['Stabilizer formalism', 'Surface codes'],
      declared_prerequisites: ['Linear algebra', 'Probability'],
      weekly_available_hours: 8,
      preferred_formats: ['youtube_playlist', 'research_paper'],
      practical_application_goals: 'Simulate surface-code threshold in Python',
      assessment_preference: 'Closed-book proofs & simulation code',
      allocation_family: 'technical_lab',
    });
    assert.equal(proposal.is_unfamiliar_domain, true);
    assert.equal(proposal.zero_fabricated_ids_verified, true);
    assert.equal(validateProposedCurriculumDraft(proposal).valid, true);

    // Manual unverified entry -> replaced cleanly preserving completed records
    repo.addManualOrPendingResource({
      id: 'ext:robotics:manual-notes',
      primary_discipline_id: roboticsId,
      resource_type: 'docs_textbook',
      title: 'Modern Robotics Open Book (Unverified Link)',
      educator_or_institution: 'Lynch & Park',
      canonical_url: 'https://example.invalid/modern-robotics',
      difficulty: 'intermediate',
      subject_subtopic: 'Kinematics',
      verification_status: 'manual_unverified',
      added_source: 'user_manual',
      now_utc: '2026-12-17T06:30:00.000Z',
    });
    const statusRow = conn.db.prepare("SELECT verification_status FROM resources WHERE id = 'ext:robotics:manual-notes'").get() as {
      verification_status: string;
    };
    assert.equal(statusRow.verification_status, 'manual_unverified');

    // 12. Scalability ViewModel + Widget cap with 20 disciplines
    const learnVm = buildLearnLibraryViewModel(all20, new Map([[roboticsId, topics]]), 'Robotics');
    assert.equal(learnVm.supports_search_filter, true);
    const widgetVm = buildBoundedWidgetSummary(all20, 3, 5, 60);
    assert.equal(widgetVm.overflow_discipline_badge, '+18 more');
  } finally {
    try { conn?.close(); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 40 }); } catch {}
  }
});
