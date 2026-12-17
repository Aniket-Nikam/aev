import type { ClassificationCategorySlug, DayIst, IsoWeek } from '../../core/src/index.ts';

export interface CandidateModelProfile {
  model_id: string;
  provider: 'offline_deterministic' | 'groq';
  free_rpm: number | null;
  free_rpd: number | null;
  free_tpm: number | null;
  free_tpd: number | null;
  notes: string;
}

export const CANDIDATE_MODELS: readonly CandidateModelProfile[] = [
  {
    model_id: 'deterministic-offline-v1',
    provider: 'offline_deterministic',
    free_rpm: null,
    free_rpd: null,
    free_tpm: null,
    free_tpd: null,
    notes: 'Zero-network baseline adapter: rule classification + evidence-grounded fallback synthesis.',
  },
  {
    model_id: 'openai/gpt-oss-20b',
    provider: 'groq',
    free_rpm: 10,
    free_rpd: 100,
    free_tpm: 8000,
    free_tpd: 200000,
    notes: 'Primary fast classification candidate (console.groq.com verified 2026-12-17).',
  },
  {
    model_id: 'openai/gpt-oss-120b',
    provider: 'groq',
    free_rpm: 10,
    free_rpd: 100,
    free_tpm: 8000,
    free_tpd: 200000,
    notes: 'Primary deep daily/weekly synthesis candidate (test empirically against 20b/qwen3.8).',
  },
  {
    model_id: 'qwen/qwen3.8-27b',
    provider: 'groq',
    free_rpm: 10,
    free_rpd: 100,
    free_tpm: 8000,
    free_tpd: 200000,
    notes: 'Preview mid-size structured reasoning candidate for cost/latency/accuracy trade-off eval.',
  },
];

export interface SanitizedClassificationInputItem {
  item_ref_id: string;
  day_ist: DayIst;
  source: string;
  app_or_domain: string;
  sanitized_title: string;
  duration_seconds: number;
  device_platform: 'windows' | 'android';
  active_plan_disciplines: string[];
  matching_user_correction_category?: ClassificationCategorySlug | null;
  concurrent_device_flag: boolean;
  missing_in_app_visibility: boolean;
}

export interface ClassificationDecision {
  item_ref_id: string;
  category: ClassificationCategorySlug;
  confidence: number;
  uncertainty_flag: boolean;
  reasoning: string;
  evidence_refs: string[];
  alternative_hypothesis: string | null;
}

export interface SynthesisSummaryInput {
  scope: 'daily' | 'weekly';
  period_label: DayIst | IsoWeek;
  measured_study_hours: number;
  active_practice_pct: number | null;
  coverage_pct: number;
  completed_objectives: string[];
  incomplete_objectives: string[];
  missing_data_notes: string[];
  contradictory_notes: string[];
  score_value: number | null;
  score_delta_pct: number | null;
}

export interface AiSynthesisResult {
  model_id: string;
  prompt_version: string;
  observations: string[];
  recommendations: string[];
  uncertainty_notes: string[];
  evidence_citations: string[];
  attempted_numeric_invention: boolean;
}

export interface AiProvider {
  readonly model_id: string;
  classifyBatch(
    wrappedPromptBlock: string,
    items: readonly SanitizedClassificationInputItem[]
  ): Promise<{ decisions: ClassificationDecision[]; latency_ms: number; estimated_tokens_in: number }>;
  synthesizePeriod(
    input: SynthesisSummaryInput
  ): Promise<AiSynthesisResult & { latency_ms: number; estimated_tokens_in: number }>;
}
