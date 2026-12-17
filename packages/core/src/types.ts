/**
 * Canonical runtime-independent domain models for The Pursuit.
 * Zero dependency on Windows tray/WebView2/Tauri, Android, or external HTTP providers.
 */

export type DayIst = string; // YYYY-MM-DD in Asia/Kolkata
export type IsoWeek = string; // YYYY-Www (Monday–Sunday IST)
export type IsoUtc = string; // ISO-8601 UTC timestamp

export type AllocationFamily =
  | 'technical_lab'
  | 'physical_craft'
  | 'textual_dialectical'
  | 'design_business';

export type StageIndex = 1 | 2 | 3 | 4 | 5 | 6;

export type EnergyLevel = 'low' | 'moderate' | 'high';

export type PromptStatus =
  | 'pending'
  | 'selected'
  | 'no_selection'
  | 'dismissed'
  | 'planned_rest'
  | 'unavailable';

export type AvailabilityStatus =
  | 'confirmed_activity'
  | 'partially_recorded_activity'
  | 'confirmed_inactivity'
  | 'no_recorded_activity'
  | 'planned_rest'
  | 'missing_information'
  | 'application_unavailable';

export type ScoreConfidenceStatus = 'measured' | 'provisional' | 'unavailable';

export type ReportCompletenessStatus = 'final' | 'provisional_pending_sync' | 'retrospective';

export type PerformanceRank =
  | 'Exceptional'
  | 'Very good'
  | 'Good'
  | 'Satisfactory'
  | 'Needs improvement'
  | 'Poor'
  | 'Unavailable';

export type TaskTier = 'minimum' | 'target' | 'stretch';
export type TaskCategory = 'lecture_theory' | 'practical' | 'recall_revision' | 'reflection';
export type TaskStatus = 'pending' | 'in_progress' | 'partial' | 'completed' | 'deferred' | 'dropped_midday';

export type DevicePlatform = 'windows' | 'android';
export type SyncStatus = 'pending' | 'in_flight' | 'acked' | 'local_only';

export type CommitmentType =
  | 'college_class'
  | 'commute'
  | 'studio_meeting'
  | 'appointment'
  | 'personal_obligation';

export type ClassificationCategorySlug =
  | 'goal_aligned_learning'
  | 'practical_skill_development'
  | 'professional_work'
  | 'business_development'
  | 'creative_practice'
  | 'necessary_administration'
  | 'intentional_recreation'
  | 'potential_distraction'
  | 'idle_time'
  | 'unclassified_activity'
  | 'unavailable_observation';

export type PrimaryDestination = 'today' | 'learn' | 'attention' | 'insights' | 'focus' | 'settings';

export type DisciplineStatus = 'active' | 'paused' | 'archived';

export type ResourceVerificationStatus =
  | 'verified_live'
  | 'unverified_ai_suggestion'
  | 'manual_unverified'
  | 'unavailable_replaced';

export interface Discipline {
  id: string;
  slug: string;
  name: string;
  description?: string;
  icon_key?: string;
  accent_color_hex?: string | null;
  declared_experience?: string;
  desired_proficiency?: string;
  status?: DisciplineStatus;
  archived_at_utc?: IsoUtc | null;
  sort_order?: number;
  allocation_family: AllocationFamily;
  theory_ratio: number;
  practical_ratio: number;
  recall_ratio: number;
  reflection_ratio: number;
  current_stage: StageIndex;
  is_core: boolean;
  focus_priority: number;
  paused_until_ist: DayIst | null;
  pause_reason: string | null;
  intended_cadence_days?: number | null;
  custom_drift_threshold_days?: number | null;
  custom_neglect_threshold_days?: number | null;
  user_preference?: 'standard' | 'relaxed' | 'intensive';
  created_at_utc: IsoUtc;
  updated_at_utc?: IsoUtc | null;
}

export type KnownStudyTimeState =
  | 'measured'
  | 'confirmed_zero_inactivity'
  | 'no_recorded_activity'
  | 'unknown_device_unavailable'
  | 'unknown_missing_observations'
  | 'intentional_rest';

export interface TopicNode {
  id: string;
  discipline_id: string;
  parent_topic_id: string | null;
  slug: string;
  title: string;
  description: string;
  stage_index: StageIndex;
  sort_order: number;
  declared_experience: string | null;
  desired_proficiency: string | null;
  status: DisciplineStatus;
  archived_at_utc: IsoUtc | null;
  origin_device_id: string;
  created_at_utc: IsoUtc;
  updated_at_utc: IsoUtc;
}

export interface ResourceAssociation {
  id: string;
  resource_id: string;
  discipline_id: string;
  topic_id: string | null;
  association_role: 'primary' | 'shared_cross_discipline' | 'supplementary' | 'prerequisite';
  sequence_order: number;
  origin_device_id: string;
  created_at_utc: IsoUtc;
  updated_at_utc: IsoUtc;
}

export interface LearningObjective {
  id: string;
  discipline_id: string;
  stage_index: StageIndex;
  resource_id: string | null; // yt:pl:... or ext:...
  title: string;
  objective_type: 'theory' | 'practical' | 'recall' | 'milestone' | 'studio_deliverable';
  estimated_minutes: number;
  effort_weight: number;
  status: 'pending' | 'in_progress' | 'partial' | 'completed' | 'archived';
  completion_fraction: number;
  prerequisite_ids: string[];
  hard_gate_prerequisite_ids: string[];
}

export interface DeclaredCommitment {
  id: string;
  day_ist: DayIst | null;
  title: string;
  commitment_type: CommitmentType;
  start_time_ist: string; // HH:MM
  end_time_ist: string;   // HH:MM
  duration_minutes: number;
  weekdays: number[] | null; // ISO weekdays 1=Mon..7=Sun for recurring items
  is_active: boolean;
}

export interface VideoCandidate {
  id: string; // <resource_id>::<video_id>
  stable_video_id: string; // yt:vid:<VIDEO_ID>
  resource_id: string;
  discipline_id: string;
  title: string;
  duration_minutes: number;
  difficulty: 'foundation' | 'developing' | 'intermediate' | 'advanced' | 'expert' | 'research';
}

export interface PlanTaskDraft {
  id: string;
  discipline_id: string;
  objective_id: string | null;
  resource_video_id: string | null;
  tier: TaskTier;
  task_category: TaskCategory;
  title: string;
  estimated_minutes: number;
  effort_weight: number;
  in_original_plan: boolean;
  status: TaskStatus;
  completion_fraction: number;
}

export interface GeneratedDailyPlan {
  day_ist: DayIst;
  prompt_status: PromptStatus;
  available_minutes_input: number;
  declared_commitment_minutes: number;
  break_reserve_minutes: number;
  net_study_minutes: number;
  energy_level: EnergyLevel;
  specific_topic_note: string | null;
  selected_discipline_ids: string[];
  tasks: PlanTaskDraft[];
  allocations_by_category: Record<TaskCategory, number>;
  created_at_utc: IsoUtc;
}

export interface StudySessionRecord {
  id: string;
  day_ist: DayIst;
  discipline_id: string | null;
  plan_task_id: string | null;
  device_id: string;
  session_source: 'app_timer' | 'manual_log' | 'offline_physical' | 'college_class';
  is_active_practice: boolean;
  started_at_utc: IsoUtc;
  ended_at_utc: IsoUtc | null;
  duration_seconds: number;
  is_self_reported: boolean;
  last_heartbeat_utc: IsoUtc | null;
}

export interface ActivityEventRecord {
  event_id: string;
  device_id: string;
  sync_seq: number;
  schema_version: string;
  event_type: string;
  data_source: string;
  start_utc: IsoUtc;
  end_utc: IsoUtc | null;
  duration_seconds: number;
  day_ist: DayIst;
  collected_at_utc: IsoUtc;
  metadata_json: string;
  confidence: number;
  sync_status: SyncStatus;
}

export interface DeduplicatedAttentionBucket {
  day_ist: DayIst;
  laptop_only_seconds: number;
  phone_only_seconds: number;
  concurrent_ambiguous_seconds: number;
  dedup_digital_seconds: number;
  confirmed_offline_learning_seconds: number;
  self_reported_commitment_seconds: number;
  digital_during_commitment_seconds: number;
  idle_seconds: number;
  unobserved_seconds: number;
  coverage_pct: number;
  sync_completeness_status: 'complete' | 'pending_mobile' | 'pending_laptop' | 'partial';
}

export interface ScoringInputs {
  objective_completion_pct: number | null;
  practical_application_pct: number | null;
  knowledge_retention_pct: number | null;
  consistency_pct: number | null;
  depth_of_understanding_pct: number | null;
  reflection_quality_pct: number | null;
  is_planned_rest: boolean;
  coverage_pct: number;
}

export interface ScoringOutcome {
  scoring_version: string;
  score: number | null;
  rank: PerformanceRank;
  confidence_status: ScoreConfidenceStatus;
  measured_weight_fraction: number;
  coverage_pct: number;
  missing_components: string[];
}

export interface RelativeDeltaResult {
  current_value: number | null;
  previous_value: number | null;
  absolute_change: number | null;
  relative_change_pct: number | null;
  percentage_point_change: number | null;
  status: 'computed' | 'baseline_zero' | 'missing_value';
  explanation: string;
}

export interface DailyReportPayload {
  day_ist: DayIst;
  availability_status: AvailabilityStatus;
  known_study_time_state: KnownStudyTimeState;
  completeness_status: ReportCompletenessStatus;
  selected_discipline_ids: string[];
  original_plan_tasks: PlanTaskDraft[];
  revised_plan_tasks: PlanTaskDraft[] | null;
  completed_objectives: PlanTaskDraft[];
  incomplete_objectives: PlanTaskDraft[];
  recorded_study_seconds: number | null;
  active_practice_seconds: number | null;
  passive_study_seconds: number | null;
  offline_learning_seconds: number | null;
  offline_learning_confirmed: boolean;
  recall_passed: number;
  recall_total: number;
  evidence_artifact_count: number;
  scoring: ScoringOutcome;
  attention: DeduplicatedAttentionBucket | null;
  strengths: string[];
  weaknesses: string[];
  unresolved_questions: string[];
  recommended_next_steps: string[];
  missing_or_unverified: string[];
  generated_at_utc: IsoUtc;
}

export interface WeeklyReportPayload {
  iso_week: IsoWeek;
  week_start_ist: DayIst;
  week_end_ist: DayIst;
  total_recorded_learning_hours: number | null;
  hours_by_discipline: Record<string, number>;
  active_learning_days: number;
  planned_rest_days: number;
  unknown_unobserved_days: number;
  confirmed_inactivity_days: number;
  offline_learning_hours: number;
  unplanned_missed_commitments: number;
  reporting_coverage_pct: number;
  completed_lectures: number;
  completed_practical_assignments: number;
  objective_completion_rate_pct: number | null;
  knowledge_retention_pct: number | null;
  depth_of_understanding_pct: number | null;
  consistency_pct: number | null;
  weekly_score: number | null;
  performance_rank: PerformanceRank;
  strongest_discipline: string | null;
  weakest_measured_discipline: string | null;
  most_improved_discipline: string | null;
  neglected_disciplines: string[];
  passive_ratio_pct: number | null;
  active_ratio_pct: number | null;
  vs_previous_week_hours: RelativeDeltaResult;
  vs_previous_week_score: RelativeDeltaResult;
  four_week_scores: Array<{ iso_week: IsoWeek; score: number | null }>;
  recommendations: string[];
  insufficient_evidence_notes: string[];
  generated_at_utc: IsoUtc;
}
