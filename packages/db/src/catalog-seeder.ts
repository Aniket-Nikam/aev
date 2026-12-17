import fs from 'node:fs';
import type { AllocationFamily } from '../../core/src/index.ts';
import type { PursuitSqliteConnection } from './connection.ts';

export const CORE_DISCIPLINES: ReadonlyArray<{
  id: string;
  slug: string;
  name: string;
  allocation_family: AllocationFamily;
  theory_ratio: number;
  practical_ratio: number;
  recall_ratio: number;
  reflection_ratio: number;
}> = [
  { id: 'disc-cybersecurity', slug: 'cybersecurity', name: 'Cybersecurity', allocation_family: 'technical_lab', theory_ratio: 0.25, practical_ratio: 0.50, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-philosophy', slug: 'philosophy', name: 'Philosophy', allocation_family: 'textual_dialectical', theory_ratio: 0.30, practical_ratio: 0.45, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-ai', slug: 'artificial-intelligence', name: 'Artificial Intelligence', allocation_family: 'technical_lab', theory_ratio: 0.25, practical_ratio: 0.50, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-ds-math', slug: 'data-science-math', name: 'Data Science and Mathematics', allocation_family: 'technical_lab', theory_ratio: 0.25, practical_ratio: 0.50, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-prompt-context', slug: 'prompt-context-engineering', name: 'Prompt Engineering and Context Engineering', allocation_family: 'technical_lab', theory_ratio: 0.20, practical_ratio: 0.55, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-frontend', slug: 'frontend-engineering', name: 'Frontend Engineering', allocation_family: 'technical_lab', theory_ratio: 0.20, practical_ratio: 0.55, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-backend', slug: 'backend-system-design', name: 'Backend Engineering and System Design', allocation_family: 'technical_lab', theory_ratio: 0.25, practical_ratio: 0.50, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-uiux', slug: 'ui-ux-design', name: 'UI/UX Design', allocation_family: 'design_business', theory_ratio: 0.25, practical_ratio: 0.50, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-web-redesign', slug: 'website-redesign-creative-web', name: 'Website Redesigning and Creative Web Development', allocation_family: 'design_business', theory_ratio: 0.20, practical_ratio: 0.55, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-business', slug: 'business-entrepreneurship', name: 'Business, Entrepreneurship and Customer Acquisition', allocation_family: 'design_business', theory_ratio: 0.25, practical_ratio: 0.50, recall_ratio: 0.15, reflection_ratio: 0.10 },
  { id: 'disc-guitar', slug: 'guitar', name: 'Guitar', allocation_family: 'physical_craft', theory_ratio: 0.15, practical_ratio: 0.65, recall_ratio: 0.10, reflection_ratio: 0.10 },
  { id: 'disc-drawing', slug: 'drawing-visual-art', name: 'Drawing and Visual Art', allocation_family: 'physical_craft', theory_ratio: 0.15, practical_ratio: 0.65, recall_ratio: 0.10, reflection_ratio: 0.10 },
];

export function parseDurationToSeconds(text: string): number | null {
  if (!text || text === 'unknown') return null;
  const parts = text.trim().split(':').map(Number);
  if (parts.some(p => Number.isNaN(p) || p < 0)) return null;
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  if (parts.length === 1) return parts[0]!;
  return null;
}

interface RawCatalogResource {
  resource_id: string;
  resource_type: string;
  priority_tier: number;
  discipline: string;
  subject_subtopic: string;
  title: string;
  educator_or_institution: string;
  canonical_url: string;
  playlist_id: string | null;
  difficulty: string;
  prerequisites: string;
  learning_objectives: string;
  recommended_sequence: number;
  estimated_practice_hours: number;
  recommended_supplementary_exercises: string;
  free_access_status: string;
  verification_date: string;
  pagination_incomplete: boolean;
  resource_quality_assessment: string;
  videos: Array<{
    stable_video_id: string;
    index: number;
    video_id: string;
    title: string;
    url: string;
    duration: string;
    publication_date: string;
    relative_published_observed: string | null;
  }>;
}

/**
 * Idempotently seeds all 12 core disciplines, verified catalog resources, and resource videos
 * while preserving user state (`watched_confirmed`, `current_stage`, custom disciplines).
 */
export function seedCurriculumFromJson(
  conn: PursuitSqliteConnection,
  resourceLibraryJsonPath: string
): { disciplinesSeeded: number; resourcesSeeded: number; videosSeeded: number } {
  const parsed = JSON.parse(fs.readFileSync(resourceLibraryJsonPath, 'utf8')) as {
    resources: RawCatalogResource[];
  };

  let resourcesSeeded = 0;
  let videosSeeded = 0;

  conn.transaction(() => {
    const insDisc = conn.db.prepare(
      `INSERT OR IGNORE INTO disciplines
       (id, slug, name, allocation_family, theory_ratio, practical_ratio, recall_ratio, reflection_ratio, is_core, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const now = new Date().toISOString();
    for (const d of CORE_DISCIPLINES) {
      insDisc.run(d.id, d.slug, d.name, d.allocation_family, d.theory_ratio, d.practical_ratio, d.recall_ratio, d.reflection_ratio, now);
    }

    const discIdByName = new Map(CORE_DISCIPLINES.map(d => [d.name, d.id]));

    const upsertRes = conn.db.prepare(
      `INSERT INTO resources (
        id, discipline_id, resource_type, priority_tier, title, educator_or_institution, canonical_url,
        playlist_id, difficulty, subject_subtopic, prerequisites_text, learning_objectives,
        recommended_sequence, estimated_practice_minutes, supplementary_exercises, free_access_status,
        verification_date_ist, availability_status, pagination_incomplete, quality_assessment
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'verified',?,?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        recommended_sequence = excluded.recommended_sequence,
        pagination_incomplete = excluded.pagination_incomplete,
        quality_assessment = excluded.quality_assessment`
    );

    const upsertVid = conn.db.prepare(
      `INSERT INTO resource_videos (
        id, resource_id, sequence_index, video_id, stable_video_id, title, canonical_url,
        duration_text, duration_seconds, publication_date, relative_published_observed
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET
        sequence_index = excluded.sequence_index,
        title = excluded.title,
        duration_text = excluded.duration_text,
        duration_seconds = excluded.duration_seconds,
        publication_date = excluded.publication_date`
    );

    const hasAssocTable = Boolean(
      conn.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'resource_associations'").get()
    );
    const upsertAssoc = hasAssocTable
      ? conn.db.prepare(
          `INSERT OR IGNORE INTO resource_associations
           (id, resource_id, discipline_id, topic_id, association_role, sequence_order, origin_device_id, created_at_utc, updated_at_utc)
           VALUES (?, ?, ?, NULL, 'primary', ?, 'core_seed', ?, ?)`
        )
      : null;

    for (const r of parsed.resources) {
      const discId = discIdByName.get(r.discipline);
      if (!discId) throw new Error(`Catalog references unknown discipline "${r.discipline}"`);
      const rt = r.resource_type === 'youtube_playlist' ? 'youtube_playlist' : 'official_course_or_platform';
      upsertRes.run(
        r.resource_id,
        discId,
        rt,
        r.priority_tier || 1,
        r.title,
        r.educator_or_institution,
        r.canonical_url,
        r.playlist_id ?? null,
        r.difficulty || 'foundation',
        r.subject_subtopic || 'General',
        r.prerequisites || 'None',
        r.learning_objectives || '',
        r.recommended_sequence || 1,
        Math.round((r.estimated_practice_hours || 1) * 60),
        r.recommended_supplementary_exercises || '',
        r.free_access_status || 'free',
        r.verification_date || '2026-12-17',
        r.pagination_incomplete ? 1 : 0,
        r.resource_quality_assessment || ''
      );
      if (upsertAssoc) {
        upsertAssoc.run(`assoc-${r.resource_id}-${discId}`, r.resource_id, discId, r.recommended_sequence || 1, now, now);
      }
      resourcesSeeded++;

      for (const v of r.videos) {
        upsertVid.run(
          `${r.resource_id}::${v.video_id}`,
          r.resource_id,
          v.index,
          v.video_id,
          v.stable_video_id,
          v.title,
          v.url,
          v.duration,
          parseDurationToSeconds(v.duration),
          v.publication_date || 'unknown',
          v.relative_published_observed ?? null
        );
        videosSeeded++;
      }
    }
  });

  return {
    disciplinesSeeded: CORE_DISCIPLINES.length,
    resourcesSeeded,
    videosSeeded,
  };
}
