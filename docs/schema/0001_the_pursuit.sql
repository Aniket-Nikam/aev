-- ============================================================================
-- THE PURSUIT — Authoritative SQLite Schema (Migration 0001)
-- Compatible with Node.js (node:sqlite), SQLite 3.45+, Rust (rusqlite), Android Room
-- Timezone contract: UTC ISO-8601 timestamps (*_utc) + Asia/Kolkata day keys (*_ist)
-- ============================================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

-- ----------------------------------------------------------------------------
-- 0. Schema Migrations & Backup Integrity
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at_utc TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_history (
  id TEXT PRIMARY KEY,
  backup_type TEXT NOT NULL CHECK (backup_type IN ('daily_auto','weekly_auto','monthly_auto','pre_migration','manual_encrypted','manual_plain')),
  file_path TEXT NOT NULL,
  is_encrypted INTEGER NOT NULL DEFAULT 0 CHECK (is_encrypted IN (0,1)),
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes >= 0),
  checksum_sha256 TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('created','verified','corrupted','pruned')),
  verified_restore_at_utc TEXT NULL,
  created_at_utc TEXT NOT NULL
);

-- ----------------------------------------------------------------------------
-- 1. Extensible Curriculum, Verified Resources & Mastery Assessments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS disciplines (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  allocation_family TEXT NOT NULL CHECK (allocation_family IN ('technical_lab','physical_craft','textual_dialectical','design_business')),
  theory_ratio REAL NOT NULL DEFAULT 0.30 CHECK (theory_ratio BETWEEN 0.0 AND 1.0),
  practical_ratio REAL NOT NULL DEFAULT 0.45 CHECK (practical_ratio BETWEEN 0.0 AND 1.0),
  recall_ratio REAL NOT NULL DEFAULT 0.15 CHECK (recall_ratio BETWEEN 0.0 AND 1.0),
  reflection_ratio REAL NOT NULL DEFAULT 0.10 CHECK (reflection_ratio BETWEEN 0.0 AND 1.0),
  current_stage INTEGER NOT NULL DEFAULT 1 CHECK (current_stage BETWEEN 1 AND 6),
  is_core INTEGER NOT NULL DEFAULT 1 CHECK (is_core IN (0,1)),
  focus_priority INTEGER NOT NULL DEFAULT 0,
  paused_until_ist TEXT NULL,
  pause_reason TEXT NULL,
  created_at_utc TEXT NOT NULL,
  CHECK (ABS((theory_ratio + practical_ratio + recall_ratio + reflection_ratio) - 1.0) < 0.001)
);

CREATE TABLE IF NOT EXISTS resources (
  id TEXT PRIMARY KEY, -- Immutable canonical ID: yt:pl:<PLAYLIST_ID> or ext:<disc>:<slug>
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('youtube_playlist','youtube_video','official_course_or_platform','university_course','docs_textbook','practice_platform','software_tool','design_reference')),
  priority_tier INTEGER NOT NULL CHECK (priority_tier BETWEEN 1 AND 7),
  title TEXT NOT NULL,
  educator_or_institution TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  playlist_id TEXT NULL UNIQUE,
  difficulty TEXT NOT NULL CHECK (difficulty IN ('foundation','developing','intermediate','advanced','expert','research')),
  subject_subtopic TEXT NOT NULL,
  prerequisites_text TEXT NOT NULL,
  learning_objectives TEXT NOT NULL,
  recommended_sequence INTEGER NOT NULL,
  estimated_practice_minutes INTEGER NOT NULL CHECK (estimated_practice_minutes >= 0),
  supplementary_exercises TEXT NOT NULL,
  free_access_status TEXT NOT NULL,
  verification_date_ist TEXT NOT NULL,
  availability_status TEXT NOT NULL DEFAULT 'verified' CHECK (availability_status IN ('verified','unavailable','unresolved')),
  pagination_incomplete INTEGER NOT NULL DEFAULT 0 CHECK (pagination_incomplete IN (0,1)),
  quality_assessment TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_resources_disc_seq ON resources(discipline_id, recommended_sequence);

CREATE TABLE IF NOT EXISTS resource_videos (
  id TEXT PRIMARY KEY, -- Composite immutable entry key: <resource_id>::<video_id>
  resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  sequence_index INTEGER NOT NULL CHECK (sequence_index >= 1),
  video_id TEXT NOT NULL,
  stable_video_id TEXT NOT NULL, -- Cross-playlist canonical ID: yt:vid:<VIDEO_ID>
  title TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  duration_text TEXT NOT NULL,
  duration_seconds INTEGER NULL CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  publication_date TEXT NOT NULL DEFAULT 'unknown',
  relative_published_observed TEXT NULL,
  watched_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (watched_confirmed IN (0,1)),
  confirmed_at_utc TEXT NULL,
  UNIQUE(resource_id, video_id)
);
CREATE INDEX IF NOT EXISTS idx_res_videos_vid ON resource_videos(video_id);
CREATE INDEX IF NOT EXISTS idx_res_videos_stable ON resource_videos(stable_video_id);

CREATE TABLE IF NOT EXISTS learning_objectives (
  id TEXT PRIMARY KEY,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  stage_index INTEGER NOT NULL CHECK (stage_index BETWEEN 1 AND 6),
  resource_id TEXT NULL REFERENCES resources(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  objective_type TEXT NOT NULL CHECK (objective_type IN ('theory','practical','recall','milestone','studio_deliverable')),
  estimated_minutes INTEGER NOT NULL CHECK (estimated_minutes > 0),
  effort_weight REAL NOT NULL DEFAULT 1.0 CHECK (effort_weight > 0.0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','partial','completed','archived')),
  completion_fraction REAL NOT NULL DEFAULT 0.0 CHECK (completion_fraction BETWEEN 0.0 AND 1.0),
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS objective_prerequisites (
  objective_id TEXT NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
  prerequisite_objective_id TEXT NOT NULL REFERENCES learning_objectives(id) ON DELETE CASCADE,
  is_hard_gate INTEGER NOT NULL DEFAULT 0 CHECK (is_hard_gate IN (0,1)),
  PRIMARY KEY (objective_id, prerequisite_objective_id),
  CHECK (objective_id <> prerequisite_objective_id)
);

CREATE TABLE IF NOT EXISTS recall_items (
  id TEXT PRIMARY KEY,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  objective_id TEXT NULL REFERENCES learning_objectives(id) ON DELETE SET NULL,
  prompt_text TEXT NOT NULL,
  answer_reference TEXT NOT NULL,
  interval_days INTEGER NOT NULL DEFAULT 1 CHECK (interval_days >= 1),
  ease_factor REAL NOT NULL DEFAULT 2.5 CHECK (ease_factor >= 1.3),
  next_review_ist TEXT NOT NULL,
  last_outcome TEXT NULL CHECK (last_outcome IN ('pass','partial','fail')),
  last_reviewed_utc TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_recall_due ON recall_items(discipline_id, next_review_ist);

CREATE TABLE IF NOT EXISTS assessment_versions (
  id TEXT PRIMARY KEY,
  benchmark_slug TEXT NOT NULL,
  version TEXT NOT NULL,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  rubric_definition_json TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  UNIQUE(benchmark_slug, version)
);

CREATE TABLE IF NOT EXISTS evidence_artifacts (
  id TEXT PRIMARY KEY,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  objective_id TEXT NULL REFERENCES learning_objectives(id) ON DELETE SET NULL,
  stage_index INTEGER NOT NULL CHECK (stage_index BETWEEN 1 AND 6),
  artifact_type TEXT NOT NULL,
  title TEXT NOT NULL,
  local_file_path_or_url TEXT NULL,
  notes TEXT NULL,
  rubric_depth_level INTEGER NULL CHECK (rubric_depth_level BETWEEN 0 AND 4),
  created_at_utc TEXT NOT NULL,
  day_ist TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stage_assessments (
  id TEXT PRIMARY KEY,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  assessment_version_id TEXT NOT NULL REFERENCES assessment_versions(id),
  stage_index INTEGER NOT NULL CHECK (stage_index BETWEEN 1 AND 6),
  measured_score REAL NULL CHECK (measured_score IS NULL OR (measured_score BETWEEN 0.0 AND 100.0)),
  rubric_level INTEGER NOT NULL CHECK (rubric_level BETWEEN 0 AND 4),
  is_standardized_comparable INTEGER NOT NULL DEFAULT 0 CHECK (is_standardized_comparable IN (0,1)),
  evidence_artifact_id TEXT NULL REFERENCES evidence_artifacts(id) ON DELETE SET NULL,
  notes TEXT NULL,
  day_ist TEXT NOT NULL,
  assessed_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stage_assess_comp ON stage_assessments(discipline_id, assessment_version_id, day_ist);

-- ----------------------------------------------------------------------------
-- 2. Daily Planning, Commitments, Sessions & Reflections
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS declared_commitments (
  id TEXT PRIMARY KEY,
  day_ist TEXT NULL, -- NULL if recurring weekly schedule uses recurrence_json
  title TEXT NOT NULL,
  commitment_type TEXT NOT NULL CHECK (commitment_type IN ('college_class','commute','studio_meeting','appointment','personal_obligation')),
  start_time_ist TEXT NOT NULL, -- HH:MM
  end_time_ist TEXT NOT NULL,   -- HH:MM
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  recurrence_json TEXT NULL,    -- e.g., {"weekdays":[1,2,3,4,5]}
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  origin_device_id TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_commitments_day ON declared_commitments(day_ist, is_active);

CREATE TABLE IF NOT EXISTS daily_plans (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL UNIQUE,
  prompt_status TEXT NOT NULL CHECK (prompt_status IN ('pending','selected','no_selection','dismissed','planned_rest','unavailable')),
  available_minutes INTEGER NOT NULL DEFAULT 0 CHECK (available_minutes >= 0),
  declared_commitment_minutes INTEGER NOT NULL DEFAULT 0 CHECK (declared_commitment_minutes >= 0),
  energy_level TEXT NULL CHECK (energy_level IN ('low','moderate','high')),
  specific_topic_note TEXT NULL,
  origin_device_id TEXT NOT NULL,
  original_plan_json TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS trg_immutable_original_plan
BEFORE UPDATE OF original_plan_json ON daily_plans
FOR EACH ROW
WHEN OLD.original_plan_json <> NEW.original_plan_json
BEGIN
  SELECT RAISE(ABORT, 'daily_plans.original_plan_json is immutable once persisted');
END;

CREATE TABLE IF NOT EXISTS daily_plan_disciplines (
  day_ist TEXT NOT NULL REFERENCES daily_plans(day_ist) ON DELETE CASCADE,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  PRIMARY KEY (day_ist, discipline_id)
);

CREATE TABLE IF NOT EXISTS plan_tasks (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL REFERENCES daily_plans(day_ist) ON DELETE CASCADE,
  discipline_id TEXT NOT NULL REFERENCES disciplines(id),
  objective_id TEXT NULL REFERENCES learning_objectives(id) ON DELETE SET NULL,
  resource_video_id TEXT NULL REFERENCES resource_videos(id) ON DELETE SET NULL,
  tier TEXT NOT NULL CHECK (tier IN ('minimum','target','stretch')),
  task_category TEXT NOT NULL CHECK (task_category IN ('lecture_theory','practical','recall_revision','reflection')),
  title TEXT NOT NULL,
  estimated_minutes INTEGER NOT NULL CHECK (estimated_minutes > 0),
  effort_weight REAL NOT NULL CHECK (effort_weight > 0.0),
  in_original_plan INTEGER NOT NULL DEFAULT 1 CHECK (in_original_plan IN (0,1)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','partial','completed','deferred','dropped_midday')),
  completion_fraction REAL NOT NULL DEFAULT 0.0 CHECK (completion_fraction BETWEEN 0.0 AND 1.0),
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_tasks_day ON plan_tasks(day_ist, tier, status);

CREATE TABLE IF NOT EXISTS daily_plan_revisions (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL REFERENCES daily_plans(day_ist) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
  reason TEXT NOT NULL,
  diff_json TEXT NOT NULL,
  revised_by_device_id TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  UNIQUE(day_ist, revision_number)
);

CREATE TABLE IF NOT EXISTS study_sessions (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL,
  discipline_id TEXT NULL REFERENCES disciplines(id) ON DELETE SET NULL,
  plan_task_id TEXT NULL REFERENCES plan_tasks(id) ON DELETE SET NULL,
  device_id TEXT NOT NULL,
  session_source TEXT NOT NULL CHECK (session_source IN ('app_timer','manual_log','offline_physical','college_class')),
  is_active_practice INTEGER NOT NULL DEFAULT 0 CHECK (is_active_practice IN (0,1)),
  started_at_utc TEXT NOT NULL,
  ended_at_utc TEXT NULL,
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  notes TEXT NULL,
  evidence_artifact_id TEXT NULL REFERENCES evidence_artifacts(id) ON DELETE SET NULL,
  is_self_reported INTEGER NOT NULL DEFAULT 0 CHECK (is_self_reported IN (0,1)),
  last_heartbeat_utc TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_study_sessions_day ON study_sessions(day_ist, discipline_id);

CREATE TABLE IF NOT EXISTS daily_reflections (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL,
  revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
  is_late_submission INTEGER NOT NULL DEFAULT 0 CHECK (is_late_submission IN (0,1)),
  submitted_device_id TEXT NOT NULL,
  structured_json TEXT NOT NULL,
  freeform_markdown TEXT NOT NULL,
  completeness_points INTEGER NOT NULL CHECK (completeness_points BETWEEN 0 AND 100),
  created_at_utc TEXT NOT NULL,
  UNIQUE(day_ist, revision_number)
);

-- ----------------------------------------------------------------------------
-- 3. Devices, Cross-Device Attention Telemetry, Sync & Conflicts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('windows','android')),
  hardware_model TEXT NOT NULL,
  pairing_pubkey TEXT NULL,
  pairing_fingerprint TEXT NULL,
  paired_at_utc TEXT NULL,
  last_sync_utc TEXT NULL,
  last_sync_cursor INTEGER NOT NULL DEFAULT 0 CHECK (last_sync_cursor >= 0),
  last_clock_skew_ms INTEGER NULL,
  is_revoked INTEGER NOT NULL DEFAULT 0 CHECK (is_revoked IN (0,1))
);

CREATE TABLE IF NOT EXISTS activity_events_raw (
  event_id TEXT NOT NULL,
  device_id TEXT NOT NULL REFERENCES devices(id),
  sync_seq INTEGER NOT NULL CHECK (sync_seq >= 1),
  schema_version TEXT NOT NULL,
  event_type TEXT NOT NULL,
  data_source TEXT NOT NULL,
  start_utc TEXT NOT NULL,
  end_utc TEXT NULL,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0),
  day_ist TEXT NOT NULL,
  collected_at_utc TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  confidence REAL NOT NULL CHECK (confidence BETWEEN 0.0 AND 1.0),
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending','in_flight','acked','local_only')),
  PRIMARY KEY (device_id, event_id),
  UNIQUE (device_id, sync_seq)
);
CREATE INDEX IF NOT EXISTS idx_events_day_device ON activity_events_raw(day_ist, device_id, start_utc);
CREATE INDEX IF NOT EXISTS idx_events_pending_sync ON activity_events_raw(device_id, sync_seq) WHERE sync_status IN ('pending','in_flight');

-- Prevent accidental pruning of unsynchronized outbound telemetry
CREATE TRIGGER IF NOT EXISTS trg_protect_unsynced_events_delete
BEFORE DELETE ON activity_events_raw
FOR EACH ROW
WHEN OLD.sync_status IN ('pending','in_flight')
BEGIN
  SELECT RAISE(ABORT, 'Cannot delete unsynchronized activity event before receiver ACK');
END;

CREATE TABLE IF NOT EXISTS classification_categories (
  slug TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  category_group TEXT NOT NULL CHECK (category_group IN ('learning','skill','work','recreation','distraction','neutral','unavailable')),
  is_system INTEGER NOT NULL DEFAULT 1 CHECK (is_system IN (0,1)),
  display_order INTEGER NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_classifications (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  category_slug TEXT NOT NULL REFERENCES classification_categories(slug),
  discipline_id TEXT NULL REFERENCES disciplines(id) ON DELETE SET NULL,
  confidence REAL NOT NULL CHECK (confidence BETWEEN 0.0 AND 1.0),
  source TEXT NOT NULL CHECK (source IN ('deterministic_rule','ai_groq','user_correction')),
  explanation TEXT NOT NULL,
  alternative_explanation TEXT NULL,
  model_prompt_version TEXT NULL,
  created_at_utc TEXT NOT NULL,
  FOREIGN KEY (device_id, event_id) REFERENCES activity_events_raw(device_id, event_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cls_event ON activity_classifications(device_id, event_id, created_at_utc);

CREATE TABLE IF NOT EXISTS classification_corrections (
  id TEXT PRIMARY KEY,
  pattern_signature TEXT NOT NULL,
  corrected_category_slug TEXT NOT NULL REFERENCES classification_categories(slug),
  discipline_id TEXT NULL REFERENCES disciplines(id) ON DELETE SET NULL,
  user_reason TEXT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deduplicated_attention_buckets (
  day_ist TEXT PRIMARY KEY,
  laptop_only_seconds INTEGER NOT NULL DEFAULT 0 CHECK (laptop_only_seconds >= 0),
  phone_only_seconds INTEGER NOT NULL DEFAULT 0 CHECK (phone_only_seconds >= 0),
  concurrent_ambiguous_seconds INTEGER NOT NULL DEFAULT 0 CHECK (concurrent_ambiguous_seconds >= 0),
  dedup_digital_seconds INTEGER NOT NULL DEFAULT 0 CHECK (dedup_digital_seconds >= 0),
  confirmed_offline_learning_seconds INTEGER NOT NULL DEFAULT 0 CHECK (confirmed_offline_learning_seconds >= 0),
  self_reported_commitment_seconds INTEGER NOT NULL DEFAULT 0 CHECK (self_reported_commitment_seconds >= 0),
  digital_during_commitment_seconds INTEGER NOT NULL DEFAULT 0 CHECK (digital_during_commitment_seconds >= 0),
  idle_seconds INTEGER NOT NULL DEFAULT 0 CHECK (idle_seconds >= 0),
  unobserved_seconds INTEGER NOT NULL DEFAULT 0 CHECK (unobserved_seconds >= 0),
  coverage_pct REAL NOT NULL DEFAULT 0.0 CHECK (coverage_pct BETWEEN 0.0 AND 100.0),
  sync_completeness_status TEXT NOT NULL CHECK (sync_completeness_status IN ('complete','pending_mobile','pending_laptop','partial')),
  recomputed_at_utc TEXT NOT NULL,
  CHECK (dedup_digital_seconds <= 86400),
  CHECK (dedup_digital_seconds = laptop_only_seconds + phone_only_seconds + concurrent_ambiguous_seconds)
);

CREATE TABLE IF NOT EXISTS geofence_zones (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  zone_type TEXT NOT NULL CHECK (zone_type IN ('home','college','work','other')),
  latitude_coarse REAL NOT NULL,
  longitude_coarse REAL NOT NULL,
  radius_meters INTEGER NOT NULL CHECK (radius_meters >= 100),
  is_enabled INTEGER NOT NULL DEFAULT 0 CHECK (is_enabled IN (0,1)),
  sync_enabled INTEGER NOT NULL DEFAULT 0 CHECK (sync_enabled IN (0,1))
);

CREATE TABLE IF NOT EXISTS deletion_tombstones (
  id TEXT PRIMARY KEY,
  entity_table TEXT NOT NULL,
  record_key TEXT NOT NULL,
  deleted_by_device_id TEXT NOT NULL,
  deleted_at_utc TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending','acked','local_only')),
  UNIQUE(entity_table, record_key)
);

CREATE TABLE IF NOT EXISTS unresolved_sync_conflicts (
  id TEXT PRIMARY KEY,
  entity_table TEXT NOT NULL,
  record_key TEXT NOT NULL,
  local_payload_json TEXT NOT NULL,
  remote_payload_json TEXT NOT NULL,
  remote_device_id TEXT NOT NULL,
  conflict_reason TEXT NOT NULL,
  resolution_status TEXT NOT NULL DEFAULT 'pending' CHECK (resolution_status IN ('pending','resolved_local','resolved_remote','merged')),
  created_at_utc TEXT NOT NULL,
  resolved_at_utc TEXT NULL
);

-- ----------------------------------------------------------------------------
-- 4. Protection, Focus Modes & Commitment Friction
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS protection_rules (
  id TEXT PRIMARY KEY,
  rule_scope TEXT NOT NULL CHECK (rule_scope IN ('adult_list','custom_block','allowlist','youtube_channel','youtube_playlist')),
  pattern_or_domain TEXT NOT NULL,
  category TEXT NOT NULL,
  device_target TEXT NOT NULL DEFAULT 'all' CHECK (device_target IN ('all','windows','android')),
  schedule_json TEXT NULL,
  expires_at_utc TEXT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by_device_id TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS focus_sessions (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('instant','scheduled','strict','educational','custom','commitment')),
  device_id TEXT NOT NULL,
  sync_across_devices INTEGER NOT NULL DEFAULT 1 CHECK (sync_across_devices IN (0,1)),
  started_at_utc TEXT NOT NULL,
  scheduled_end_utc TEXT NOT NULL,
  actual_end_utc TEXT NULL,
  commitment_delay_minutes INTEGER NOT NULL DEFAULT 0 CHECK (commitment_delay_minutes IN (0,5,10,30,60)),
  override_requested_at_utc TEXT NULL,
  override_unlock_utc TEXT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','completed','ended_early','override_pending')),
  early_end_reason TEXT NULL,
  config_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS protection_events (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  day_ist TEXT NOT NULL,
  timestamp_utc TEXT NOT NULL,
  domain_or_target TEXT NOT NULL,
  rule_id TEXT NULL REFERENCES protection_rules(id) ON DELETE SET NULL,
  action_taken TEXT NOT NULL CHECK (action_taken IN ('blocked','allowed_exception','safesearch_enforced')),
  navigation_context TEXT NOT NULL CHECK (navigation_context IN ('explicit_navigation','background_or_embed','unknown'))
);
CREATE INDEX IF NOT EXISTS idx_prot_events_day ON protection_events(day_ist, navigation_context);

-- ----------------------------------------------------------------------------
-- 5. Versioned Scoring, Reports, AI Audit & Widget Projections
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS scoring_versions (
  version TEXT PRIMARY KEY,
  weights_json TEXT NOT NULL,
  rubric_hash TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_reports (
  id TEXT PRIMARY KEY,
  day_ist TEXT NOT NULL UNIQUE,
  availability_status TEXT NOT NULL CHECK (availability_status IN ('confirmed_activity','partially_recorded_activity','confirmed_inactivity','no_recorded_activity','planned_rest','missing_information','application_unavailable')),
  report_completeness_status TEXT NOT NULL CHECK (report_completeness_status IN ('final','provisional_pending_sync','retrospective')),
  scoring_version TEXT NOT NULL REFERENCES scoring_versions(version),
  performance_score REAL NULL CHECK (performance_score IS NULL OR (performance_score BETWEEN 0.0 AND 100.0)),
  performance_rank TEXT NOT NULL,
  score_confidence_status TEXT NOT NULL CHECK (score_confidence_status IN ('measured','provisional','unavailable')),
  coverage_pct REAL NOT NULL CHECK (coverage_pct BETWEEN 0.0 AND 100.0),
  current_revision INTEGER NOT NULL DEFAULT 1 CHECK (current_revision >= 1),
  summary_json TEXT NOT NULL,
  generated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS report_revisions (
  id TEXT PRIMARY KEY,
  report_scope TEXT NOT NULL CHECK (report_scope IN ('daily','weekly')),
  report_ref_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
  revision_reason TEXT NOT NULL CHECK (revision_reason IN ('initial_auto','retrospective_fill','late_reflection','delayed_mobile_sync','classification_correction')),
  payload_json TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  UNIQUE(report_scope, report_ref_id, revision_number)
);

CREATE TRIGGER IF NOT EXISTS trg_immutable_report_revisions_update
BEFORE UPDATE ON report_revisions
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'report_revisions rows are append-only and immutable');
END;

CREATE TABLE IF NOT EXISTS weekly_reports (
  id TEXT PRIMARY KEY,
  iso_week TEXT NOT NULL UNIQUE,
  week_start_ist TEXT NOT NULL,
  week_end_ist TEXT NOT NULL,
  scoring_version TEXT NOT NULL REFERENCES scoring_versions(version),
  weekly_score REAL NULL CHECK (weekly_score IS NULL OR (weekly_score BETWEEN 0.0 AND 100.0)),
  performance_rank TEXT NOT NULL,
  coverage_pct REAL NOT NULL CHECK (coverage_pct BETWEEN 0.0 AND 100.0),
  current_revision INTEGER NOT NULL DEFAULT 1 CHECK (current_revision >= 1),
  summary_json TEXT NOT NULL,
  generated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_inference_logs (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  task_type TEXT NOT NULL,
  sanitized_context_hash TEXT NOT NULL,
  tokens_in INTEGER NULL CHECK (tokens_in IS NULL OR tokens_in >= 0),
  tokens_out INTEGER NULL CHECK (tokens_out IS NULL OR tokens_out >= 0),
  status TEXT NOT NULL CHECK (status IN ('ok','rate_limited','schema_failed','offline_skipped')),
  validated_output_json TEXT NULL,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_cache_lookup ON ai_inference_logs(task_type, sanitized_context_hash, prompt_version, status);

CREATE TABLE IF NOT EXISTS widget_snapshots (
  widget_key TEXT PRIMARY KEY CHECK (widget_key IN ('daily_pursuit','attention','protection','quick_actions','weekly_performance')),
  payload_json TEXT NOT NULL,
  last_local_update_utc TEXT NOT NULL,
  last_laptop_sync_utc TEXT NULL,
  is_stale INTEGER NOT NULL DEFAULT 0 CHECK (is_stale IN (0,1)),
  updated_at_utc TEXT NOT NULL
);

-- ----------------------------------------------------------------------------
-- 6. Derived Views (Reporting, Neglect & Sync Health)
-- ----------------------------------------------------------------------------
CREATE VIEW IF NOT EXISTS v_discipline_activity_recency AS
SELECT
  d.id AS discipline_id,
  d.slug,
  d.name,
  d.current_stage,
  d.focus_priority,
  d.paused_until_ist,
  MAX(s.day_ist) AS last_active_day_ist,
  COALESCE(SUM(s.duration_seconds), 0) AS total_study_seconds
FROM disciplines d
LEFT JOIN study_sessions s ON s.discipline_id = d.id
GROUP BY d.id;

CREATE VIEW IF NOT EXISTS v_pending_sync_summary AS
SELECT
  device_id,
  COUNT(*) AS pending_event_count,
  MIN(day_ist) AS earliest_unsynced_day_ist,
  MAX(day_ist) AS latest_unsynced_day_ist
FROM activity_events_raw
WHERE sync_status IN ('pending','in_flight')
GROUP BY device_id;

-- ----------------------------------------------------------------------------
-- 7. Deterministic Reference Seeds (Scoring v1.0.0 & Classification Categories)
-- ----------------------------------------------------------------------------
INSERT OR IGNORE INTO scoring_versions (version, weights_json, rubric_hash, created_at_utc)
VALUES (
  'v1.0.0',
  '{"objective_completion":0.25,"practical_application":0.25,"knowledge_retention":0.20,"consistency":0.15,"depth_of_understanding":0.10,"reflection_quality":0.05}',
  'sha256:v1.0.0-baseline',
  '2026-12-17T00:00:00.000Z'
);

INSERT OR IGNORE INTO classification_categories (slug, display_name, category_group, is_system, display_order, description) VALUES
  ('goal_aligned_learning', 'Goal-Aligned Learning', 'learning', 1, 1, 'Structured lectures, reading, or curriculum work aligned with active objectives'),
  ('practical_skill_development', 'Practical Skill Development', 'skill', 1, 2, 'Active coding, labs, guitar drills, drawing studies, or design builds'),
  ('professional_work', 'Professional Work', 'work', 1, 3, 'Example Studio client design, implementation, and portfolio delivery'),
  ('business_development', 'Business Development', 'work', 1, 4, 'Market research, ICP analysis, offers, proposals, and ethical client outreach'),
  ('creative_practice', 'Creative Practice', 'skill', 1, 5, 'Exploratory original music, sketching, or creative web studies'),
  ('necessary_administration', 'Necessary Administration', 'neutral', 1, 6, 'College logistics, scheduling, commute, and system maintenance'),
  ('intentional_recreation', 'Intentional Recreation', 'recreation', 1, 7, 'Deliberate leisure, films, games, or social rest'),
  ('potential_distraction', 'Potential Distraction', 'distraction', 1, 8, 'Unplanned feeds, impulsive switching, or drift interfering with planned work'),
  ('idle_time', 'Idle Time', 'neutral', 1, 9, 'OS input inactivity, locked screen, or screen off'),
  ('unclassified_activity', 'Unclassified Activity', 'neutral', 1, 10, 'Insufficient metadata or genuinely ambiguous platform activity'),
  ('unavailable_observation', 'Unavailable Observation', 'unavailable', 1, 11, 'Collector paused, permission revoked, or device powered off');
