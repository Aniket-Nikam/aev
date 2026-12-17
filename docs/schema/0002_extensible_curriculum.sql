-- ============================================================================
-- THE PURSUIT — Migration 0002: Extensible N-Discipline & Hierarchical Topic Graph
-- Forward-only schema evolution preserving all 0001 historical data & triggers.
-- Supports arbitrary N disciplines (13..20+), nested topics/subtopics,
-- multi-discipline resource sharing without canonical duplication, archival/restore,
-- AI curriculum proposal provenance, and zero-fabrication resource verification.
-- ============================================================================

-- 1. Extend disciplines for rich identity, custom metadata, sorting & reversible archival
ALTER TABLE disciplines ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE disciplines ADD COLUMN icon_key TEXT NOT NULL DEFAULT 'compass';
ALTER TABLE disciplines ADD COLUMN accent_color_hex TEXT NULL;
ALTER TABLE disciplines ADD COLUMN declared_experience TEXT NOT NULL DEFAULT 'beginner';
ALTER TABLE disciplines ADD COLUMN desired_proficiency TEXT NOT NULL DEFAULT 'advanced';
ALTER TABLE disciplines ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived'));
ALTER TABLE disciplines ADD COLUMN archived_at_utc TEXT NULL;
ALTER TABLE disciplines ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 100;
ALTER TABLE disciplines ADD COLUMN updated_at_utc TEXT NULL;

-- 2. Hierarchical Topics & Subtopics (arbitrary depth per discipline)
CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  parent_topic_id TEXT NULL REFERENCES topics(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  stage_index INTEGER NOT NULL DEFAULT 1 CHECK (stage_index BETWEEN 1 AND 6),
  sort_order INTEGER NOT NULL DEFAULT 1,
  declared_experience TEXT NULL,
  desired_proficiency TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived')),
  archived_at_utc TEXT NULL,
  origin_device_id TEXT NOT NULL DEFAULT 'local',
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  CHECK (parent_topic_id IS NULL OR parent_topic_id <> id),
  UNIQUE(discipline_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_topics_disc_parent ON topics(discipline_id, parent_topic_id, sort_order);

CREATE TABLE IF NOT EXISTS topic_prerequisites (
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  prerequisite_topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  is_hard_gate INTEGER NOT NULL DEFAULT 0 CHECK (is_hard_gate IN (0,1)),
  PRIMARY KEY (topic_id, prerequisite_topic_id),
  CHECK (topic_id <> prerequisite_topic_id)
);

-- Link objectives cleanly to optional hierarchical topic nodes
ALTER TABLE learning_objectives ADD COLUMN topic_id TEXT NULL REFERENCES topics(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_objectives_topic ON learning_objectives(discipline_id, topic_id, stage_index);

-- 3. Resource Verification Provenance, Replacement & Multi-Discipline/Multi-Topic Associations
ALTER TABLE resources ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'verified_live' CHECK (verification_status IN ('verified_live','unverified_ai_suggestion','manual_unverified','unavailable_replaced'));
ALTER TABLE resources ADD COLUMN replaced_by_resource_id TEXT NULL REFERENCES resources(id) ON DELETE SET NULL;
ALTER TABLE resources ADD COLUMN added_source TEXT NOT NULL DEFAULT 'core_seed' CHECK (added_source IN ('core_seed','user_manual','ai_verified_suggestion'));
ALTER TABLE resources ADD COLUMN updated_at_utc TEXT NULL;

-- Expand allowed resource_type cleanly via shadow/association or keep compatible: docs/books/papers map into resources;
-- Note: SQLite CHECK constraints on existing column stay backward-compatible, while association table links any resource
-- across N disciplines and N topics without duplicating resources.id!
CREATE TABLE IF NOT EXISTS resource_associations (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  topic_id TEXT NULL REFERENCES topics(id) ON DELETE CASCADE,
  association_role TEXT NOT NULL DEFAULT 'primary' CHECK (association_role IN ('primary','shared_cross_discipline','supplementary','prerequisite')),
  sequence_order INTEGER NOT NULL DEFAULT 1,
  origin_device_id TEXT NOT NULL DEFAULT 'local',
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_res_assoc_unique
  ON resource_associations(resource_id, discipline_id, COALESCE(topic_id, ''));
CREATE INDEX IF NOT EXISTS idx_res_assoc_disc ON resource_associations(discipline_id, topic_id, sequence_order);

-- Backfill existing 0001 resources automatically into primary resource_associations rows
INSERT OR IGNORE INTO resource_associations (
  id, resource_id, discipline_id, topic_id, association_role, sequence_order, origin_device_id, created_at_utc, updated_at_utc
)
SELECT
  'assoc-' || r.id || '-' || r.discipline_id,
  r.id,
  r.discipline_id,
  NULL,
  'primary',
  r.recommended_sequence,
  'core_seed',
  '2026-12-17T00:00:00.000Z',
  '2026-12-17T00:00:00.000Z'
FROM resources r;

-- 4. AI-Assisted & Manual Curriculum Proposals + Version History
CREATE TABLE IF NOT EXISTS curriculum_proposals (
  id TEXT PRIMARY KEY,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  topic_id TEXT NULL REFERENCES topics(id) ON DELETE SET NULL,
  proposal_source TEXT NOT NULL CHECK (proposal_source IN ('manual','ai_groq')),
  model_id TEXT NULL,
  prompt_version TEXT NULL,
  intake_profile_json TEXT NOT NULL,
  roadmap_draft_json TEXT NOT NULL,
  verification_summary_json TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft','edited','approved','rejected')),
  approved_at_utc TEXT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS curriculum_versions (
  id TEXT PRIMARY KEY,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  change_summary TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  UNIQUE(discipline_id, version_number)
);

-- 5. Refresh derived views cleanly to expose archive status, custom metadata, and shared resource counts
DROP VIEW IF EXISTS v_discipline_activity_recency;
CREATE VIEW v_discipline_activity_recency AS
SELECT
  d.id AS discipline_id,
  d.slug,
  d.name,
  d.icon_key,
  d.accent_color_hex,
  d.status,
  d.archived_at_utc,
  d.sort_order,
  d.current_stage,
  d.focus_priority,
  d.paused_until_ist,
  MAX(s.day_ist) AS last_active_day_ist,
  COALESCE(SUM(s.duration_seconds), 0) AS total_study_seconds,
  (SELECT COUNT(*) FROM topics t WHERE t.discipline_id = d.id AND t.status <> 'archived') AS active_topic_count,
  (SELECT COUNT(DISTINCT ra.resource_id) FROM resource_associations ra WHERE ra.discipline_id = d.id) AS linked_resource_count
FROM disciplines d
LEFT JOIN study_sessions s ON s.discipline_id = d.id
GROUP BY d.id;
