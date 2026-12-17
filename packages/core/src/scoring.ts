import type { PerformanceRank, RelativeDeltaResult, ScoreConfidenceStatus, ScoringInputs, ScoringOutcome } from './types.ts';

export const SCORING_V1_WEIGHTS = {
  objective_completion: 0.25,
  practical_application: 0.25,
  knowledge_retention: 0.20,
  consistency: 0.15,
  depth_of_understanding: 0.10,
  reflection_quality: 0.05,
} as const;

export function mapScoreToRank(score: number | null): PerformanceRank {
  if (score === null) return 'Unavailable';
  if (score >= 90) return 'Exceptional';
  if (score >= 80) return 'Very good';
  if (score >= 70) return 'Good';
  if (score >= 60) return 'Satisfactory';
  if (score >= 40) return 'Needs improvement';
  return 'Poor';
}

/**
 * Computes versioned v1.0.0 transparent score strictly from measured inputs.
 * Never fabricates missing components: below 50% measured weight -> Unavailable;
 * 50%..84% -> Provisional (normalized across measured components with missing_components listed).
 */
export function computePerformanceScoreV1(inputs: ScoringInputs): ScoringOutcome {
  if (inputs.is_planned_rest) {
    return {
      scoring_version: 'v1.0.0',
      score: null,
      rank: 'Unavailable',
      confidence_status: 'unavailable',
      measured_weight_fraction: 0,
      coverage_pct: inputs.coverage_pct,
      missing_components: ['planned_rest_day'],
    };
  }

  const entries: Array<[keyof typeof SCORING_V1_WEIGHTS, number | null]> = [
    ['objective_completion', inputs.objective_completion_pct],
    ['practical_application', inputs.practical_application_pct],
    ['knowledge_retention', inputs.knowledge_retention_pct],
    ['consistency', inputs.consistency_pct],
    ['depth_of_understanding', inputs.depth_of_understanding_pct],
    ['reflection_quality', inputs.reflection_quality_pct],
  ];

  let measuredWeight = 0;
  let weightedSum = 0;
  const missing_components: string[] = [];

  for (const [key, val] of entries) {
    const w = SCORING_V1_WEIGHTS[key];
    if (val === null || Number.isNaN(val)) {
      missing_components.push(key);
    } else {
      const clamped = Math.min(100, Math.max(0, val));
      weightedSum += clamped * w;
      measuredWeight += w;
    }
  }

  if (measuredWeight < 0.499) {
    return {
      scoring_version: 'v1.0.0',
      score: null,
      rank: 'Unavailable',
      confidence_status: 'unavailable',
      measured_weight_fraction: Number(measuredWeight.toFixed(2)),
      coverage_pct: inputs.coverage_pct,
      missing_components,
    };
  }

  const normalized = Number((weightedSum / measuredWeight).toFixed(1));
  const confidence_status: ScoreConfidenceStatus =
    measuredWeight >= 0.849 && inputs.coverage_pct >= 70 ? 'measured' : 'provisional';

  return {
    scoring_version: 'v1.0.0',
    score: normalized,
    rank: mapScoreToRank(normalized),
    confidence_status,
    measured_weight_fraction: Number(measuredWeight.toFixed(2)),
    coverage_pct: Number(inputs.coverage_pct.toFixed(1)),
    missing_components,
  };
}

/**
 * Exact Section 14 improvement percentage calculator:
 * - Relative change = ((curr - prev) / prev) * 100
 * - Explicit percentage-point (pp) delta for percentage metrics
 * - Handles prev === 0 and null/missing values cleanly without Infinity/NaN.
 */
export function computeRelativeDelta(
  currentValue: number | null,
  previousValue: number | null,
  isPercentageMetric = false
): RelativeDeltaResult {
  if (currentValue === null || previousValue === null || Number.isNaN(currentValue) || Number.isNaN(previousValue)) {
    return {
      current_value: currentValue,
      previous_value: previousValue,
      absolute_change: null,
      relative_change_pct: null,
      percentage_point_change: null,
      status: 'missing_value',
      explanation: 'Comparison unavailable because current or previous period value is missing.',
    };
  }

  const abs = Number((currentValue - previousValue).toFixed(2));
  const pp = isPercentageMetric ? abs : null;

  if (previousValue === 0) {
    return {
      current_value: currentValue,
      previous_value: previousValue,
      absolute_change: abs,
      relative_change_pct: null,
      percentage_point_change: pp,
      status: 'baseline_zero',
      explanation:
        currentValue === 0
          ? 'Both current and previous baselines are 0.'
          : `Relative % undefined because previous baseline is 0 (+${abs} absolute${pp !== null ? `, +${pp} pp` : ''}).`,
    };
  }

  const rel = Number((((currentValue - previousValue) / previousValue) * 100).toFixed(1));
  return {
    current_value: currentValue,
    previous_value: previousValue,
    absolute_change: abs,
    relative_change_pct: rel,
    percentage_point_change: pp,
    status: 'computed',
    explanation: `Relative change ${rel >= 0 ? '+' : ''}${rel}%${pp !== null ? ` (${pp >= 0 ? '+' : ''}${pp} pp)` : ''}`,
  };
}
