import { addDaysIst, toIsoUtc } from './ist-clock.ts';
import type { DayIst, IsoUtc, StageIndex } from './types.ts';

export type RecallOutcome = 'pass' | 'partial' | 'fail';

export interface RecallItemState {
  id: string;
  discipline_id: string;
  objective_id: string | null;
  prompt_text: string;
  answer_reference: string;
  interval_days: number;
  ease_factor: number; // Floored at 1.3 matching SQLite CHECK (ease_factor >= 1.3)
  next_review_ist: DayIst;
  last_outcome: RecallOutcome | null;
  last_reviewed_utc: IsoUtc | null;
}

export interface StageEvidenceSummary {
  discipline_id: string;
  target_next_stage: StageIndex;
  completed_theory_videos: number;
  completed_practical_deliverables: number;
  closed_book_recall_passed: number;
  closed_book_recall_total: number;
  verified_artifact_rubric_levels: number[]; // each 0..4
}

export interface MasteryGateEvaluation {
  discipline_id: string;
  target_stage: StageIndex;
  eligible_for_promotion: boolean;
  missing_gates: string[];
  passive_only_blocked: boolean;
  recall_accuracy_pct: number | null;
  highest_rubric_depth: number | null;
}

/**
 * Deterministic closed-book SM-2 style spaced recall scheduler matching SQLite constraints cleanly.
 */
export function scheduleRecallReview(
  item: RecallItemState,
  outcome: RecallOutcome,
  reviewDayIst: DayIst,
  nowUtc: Date
): RecallItemState {
  const prevEase = Math.max(1.3, item.ease_factor);
  let nextEase = prevEase;
  let nextInterval = item.interval_days;

  if (outcome === 'fail') {
    nextEase = Math.max(1.3, Number((prevEase - 0.25).toFixed(2)));
    nextInterval = 1;
  } else if (outcome === 'partial') {
    nextEase = Math.max(1.3, Number((prevEase - 0.1).toFixed(2)));
    nextInterval = Math.max(1, Math.round(item.interval_days * 1.25));
  } else {
    nextEase = Math.min(3.2, Number((prevEase + 0.08).toFixed(2)));
    nextInterval = item.interval_days <= 1 ? 3 : Math.round(item.interval_days * nextEase);
  }

  return {
    ...item,
    interval_days: nextInterval,
    ease_factor: nextEase,
    next_review_ist: addDaysIst(reviewDayIst, nextInterval),
    last_outcome: outcome,
    last_reviewed_utc: toIsoUtc(nowUtc),
  };
}

export function filterDueRecallItems(items: readonly RecallItemState[], dayIst: DayIst): RecallItemState[] {
  return items
    .filter(item => item.next_review_ist <= dayIst)
    .sort((a, b) => a.next_review_ist.localeCompare(b.next_review_ist));
}

/**
 * Strict mastery gate enforcing Section 3:
 * "Do not equate completing a course with mastering a subject."
 * Passive video completion alone NEVER unlocks Stage advancement without practical artifacts & closed-book recall.
 */
export function evaluateMasteryProgressionGate(summary: StageEvidenceSummary): MasteryGateEvaluation {
  const missing_gates: string[] = [];
  const requiredPractical = summary.target_next_stage >= 4 ? 2 : 1;
  const minRubric = summary.target_next_stage >= 5 ? 3 : 2;
  const recallPct =
    summary.closed_book_recall_total > 0
      ? Number(((summary.closed_book_recall_passed / summary.closed_book_recall_total) * 100).toFixed(1))
      : null;
  const highestRubric =
    summary.verified_artifact_rubric_levels.length > 0
      ? Math.max(...summary.verified_artifact_rubric_levels)
      : null;

  if (summary.completed_practical_deliverables < requiredPractical) {
    missing_gates.push(
      `Requires at least ${requiredPractical} practical implementation/deliverable artifact(s) (currently ${summary.completed_practical_deliverables}).`
    );
  }
  if (recallPct === null || recallPct < 70) {
    missing_gates.push(
      recallPct === null
        ? 'No closed-book active recall checks recorded yet.'
        : `Closed-book recall accuracy (${recallPct}%) below 70% mastery threshold.`
    );
  }
  if (highestRubric === null || highestRubric < minRubric) {
    missing_gates.push(
      highestRubric === null
        ? `Requires verified practical evidence artifact at rubric depth >= ${minRubric}/4.`
        : `Highest evidence rubric depth (${highestRubric}/4) below required level ${minRubric}/4 for Stage ${summary.target_next_stage}.`
    );
  }

  const passiveOnlyBlocked =
    summary.completed_theory_videos > 0 &&
    summary.completed_practical_deliverables === 0 &&
    summary.closed_book_recall_total === 0;

  return {
    discipline_id: summary.discipline_id,
    target_stage: summary.target_next_stage,
    eligible_for_promotion: missing_gates.length === 0,
    missing_gates,
    passive_only_blocked: passiveOnlyBlocked,
    recall_accuracy_pct: recallPct,
    highest_rubric_depth: highestRubric,
  };
}

export interface StandardizedAssessmentComparison {
  comparable: boolean;
  score_delta: number | null;
  reason: string;
}

/** Ensures Longitudinal Assessments never falsely compare scores from modified/unstandardized rubrics. */
export function compareStandardizedAssessments(
  earlier: { assessment_version_id: string; measured_score: number | null; is_standardized_comparable: boolean },
  later: { assessment_version_id: string; measured_score: number | null; is_standardized_comparable: boolean }
): StandardizedAssessmentComparison {
  if (!earlier.is_standardized_comparable || !later.is_standardized_comparable) {
    return { comparable: false, score_delta: null, reason: 'One or both assessments are non-standardized/non-comparable.' };
  }
  if (earlier.assessment_version_id !== later.assessment_version_id) {
    return {
      comparable: false,
      score_delta: null,
      reason: `Version mismatch (${earlier.assessment_version_id} vs ${later.assessment_version_id}); rubric change prevents raw diff.`,
    };
  }
  if (earlier.measured_score === null || later.measured_score === null) {
    return { comparable: false, score_delta: null, reason: 'Missing measured score on one evaluation.' };
  }
  return {
    comparable: true,
    score_delta: Number((later.measured_score - earlier.measured_score).toFixed(2)),
    reason: 'Same standardized assessment rubric version compared cleanly.',
  };
}
