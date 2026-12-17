import { diffDaysIst } from './ist-clock.ts';
import type { AllocationFamily, DayIst, Discipline, LearningObjective } from './types.ts';

export const FAMILY_DEFAULT_SPLITS: Record<
  AllocationFamily,
  { theory: number; practical: number; recall: number; reflection: number }
> = {
  technical_lab: { theory: 0.25, practical: 0.50, recall: 0.15, reflection: 0.10 },
  physical_craft: { theory: 0.15, practical: 0.65, recall: 0.10, reflection: 0.10 },
  textual_dialectical: { theory: 0.30, practical: 0.45, recall: 0.15, reflection: 0.10 },
  design_business: { theory: 0.25, practical: 0.50, recall: 0.15, reflection: 0.10 },
};

export interface NeglectEvaluation {
  discipline_id: string;
  discipline_name: string;
  status:
    | 'active_priority'
    | 'intentionally_paused'
    | 'deliberate_specialization'
    | 'low_availability_window'
    | 'healthy_rotation'
    | 'gentle_drift'
    | 'neglected'
    | 'unvisited';
  days_since_last_study: number | null;
  effective_drift_threshold_days: number;
  effective_neglect_threshold_days: number;
  adaptation_reason: string;
}

export interface RecencyAdaptationContext {
  /** User focus strategy when prioritizing fewer deep specializations. */
  focus_strategy?: 'balanced' | 'deep_specialization' | 'exploratory';
  /** Active high-priority tracks when focus_strategy === 'deep_specialization'. */
  active_specialization_ids?: ReadonlySet<string>;
  /** Historical median gap in days for this specific discipline. */
  historical_median_gap_days?: number | null;
  /** Number of days within the gap where the user actually had available free time (excluding shutoff/exam/college load). */
  available_study_days_in_gap?: number | null;
  /** Optional explicit override overriding default family cadence. */
  intended_cadence_days?: number | null;
}

const FAMILY_DEFAULT_CADENCE_DAYS: Record<AllocationFamily, number> = {
  physical_craft: 5,
  technical_lab: 7,
  design_business: 10,
  textual_dialectical: 12,
};

const PREFERENCE_SCALE: Record<NonNullable<Discipline['user_preference']>, number> = {
  intensive: 0.75,
  standard: 1.0,
  relaxed: 1.65,
};

/** Create custom Nth (13+) discipline rows with visual metadata, experience declarations, and ratios summing to 1.0. */
export function buildCustomDiscipline(params: {
  id: string;
  slug: string;
  name: string;
  description?: string;
  icon_key?: string;
  accent_color_hex?: string | null;
  declared_experience?: string;
  desired_proficiency?: string;
  sort_order?: number;
  allocation_family: AllocationFamily;
  ratios?: { theory: number; practical: number; recall: number; reflection: number };
  created_at_utc: string;
}): Discipline {
  const r = params.ratios ?? FAMILY_DEFAULT_SPLITS[params.allocation_family];
  const sum = r.theory + r.practical + r.recall + r.reflection;
  if (Math.abs(sum - 1.0) > 0.001) {
    throw new Error(`Discipline allocation ratios must sum to 1.0 (received ${sum})`);
  }
  return {
    id: params.id,
    slug: params.slug,
    name: params.name,
    description: params.description ?? '',
    icon_key: params.icon_key ?? 'compass',
    accent_color_hex: params.accent_color_hex ?? null,
    declared_experience: params.declared_experience ?? 'beginner',
    desired_proficiency: params.desired_proficiency ?? 'advanced',
    status: 'active',
    archived_at_utc: null,
    sort_order: params.sort_order ?? 100,
    allocation_family: params.allocation_family,
    theory_ratio: r.theory,
    practical_ratio: r.practical,
    recall_ratio: r.recall,
    reflection_ratio: r.reflection,
    current_stage: 1,
    is_core: false,
    focus_priority: 0,
    paused_until_ist: null,
    pause_reason: null,
    created_at_utc: params.created_at_utc,
    updated_at_utc: params.created_at_utc,
  };
}

/**
 * Adaptive context-aware discipline recency evaluation:
 * Replaces rigid universal 14d/30d cutoffs by adapting thresholds to discipline family,
 * declared desired proficiency, intended frequency, historical cadence, available free time,
 * deliberate pauses, and active deep specialization.
 */
export function evaluateDisciplineRecency(
  discipline: Discipline,
  lastActiveDayIst: DayIst | null,
  referenceDayIst: DayIst,
  context: RecencyAdaptationContext = {}
): NeglectEvaluation {
  const baseCadence =
    context.intended_cadence_days ??
    discipline.intended_cadence_days ??
    FAMILY_DEFAULT_CADENCE_DAYS[discipline.allocation_family];
  const histFactor =
    context.historical_median_gap_days && context.historical_median_gap_days > 0
      ? Math.max(baseCadence, context.historical_median_gap_days * 1.15)
      : baseCadence;
  const prefScale = PREFERENCE_SCALE[discipline.user_preference ?? 'standard'];
  const proficiencyFactor =
    discipline.desired_proficiency === 'research' || discipline.desired_proficiency === 'top_0.1_pct' ? 0.85 : 1.0;

  const computedDrift = Math.max(5, Math.round(histFactor * 1.5 * prefScale * proficiencyFactor));
  const computedNeglect = Math.max(computedDrift + 5, Math.round(histFactor * 3.0 * prefScale * proficiencyFactor));
  const driftThreshold = discipline.custom_drift_threshold_days ?? computedDrift;
  const neglectThreshold = discipline.custom_neglect_threshold_days ?? computedNeglect;

  if (discipline.status === 'archived') {
    return {
      discipline_id: discipline.id,
      discipline_name: discipline.name,
      status: 'intentionally_paused',
      days_since_last_study: lastActiveDayIst ? diffDaysIst(lastActiveDayIst, referenceDayIst) : null,
      effective_drift_threshold_days: driftThreshold,
      effective_neglect_threshold_days: neglectThreshold,
      adaptation_reason: 'Discipline is archived; excluded from neglect nudges.',
    };
  }
  if (discipline.status === 'paused' || (discipline.paused_until_ist && discipline.paused_until_ist >= referenceDayIst)) {
    return {
      discipline_id: discipline.id,
      discipline_name: discipline.name,
      status: 'intentionally_paused',
      days_since_last_study: lastActiveDayIst ? diffDaysIst(lastActiveDayIst, referenceDayIst) : null,
      effective_drift_threshold_days: driftThreshold,
      effective_neglect_threshold_days: neglectThreshold,
      adaptation_reason: discipline.pause_reason
        ? `Deliberately paused (${discipline.pause_reason}).`
        : 'Deliberately paused by user.',
    };
  }

  const elapsed = lastActiveDayIst ? diffDaysIst(lastActiveDayIst, referenceDayIst) : null;

  // Distinguish deliberate deep specialization on other disciplines vs unintentional neglect
  if (
    context.focus_strategy === 'deep_specialization' &&
    discipline.focus_priority === 0 &&
    context.active_specialization_ids &&
    context.active_specialization_ids.size > 0 &&
    !context.active_specialization_ids.has(discipline.id)
  ) {
    return {
      discipline_id: discipline.id,
      discipline_name: discipline.name,
      status: 'deliberate_specialization',
      days_since_last_study: elapsed,
      effective_drift_threshold_days: driftThreshold,
      effective_neglect_threshold_days: neglectThreshold,
      adaptation_reason: 'Currently in deep specialization phase on priority tracks; inactivity treated as intentional.',
    };
  }

  if (elapsed === null) {
    return {
      discipline_id: discipline.id,
      discipline_name: discipline.name,
      status: discipline.focus_priority > 0 ? 'active_priority' : 'unvisited',
      days_since_last_study: null,
      effective_drift_threshold_days: driftThreshold,
      effective_neglect_threshold_days: neglectThreshold,
      adaptation_reason:
        discipline.focus_priority > 0 ? 'Priority track awaiting initial study session.' : 'Not started yet.',
    };
  }

  // Respect constrained free-time availability (college exams / travel / shutdown days)
  const effectiveElapsed =
    context.available_study_days_in_gap !== null && context.available_study_days_in_gap !== undefined
      ? Math.min(elapsed, Math.max(0, context.available_study_days_in_gap))
      : elapsed;

  if (elapsed >= driftThreshold && effectiveElapsed < Math.max(3, Math.floor(driftThreshold * 0.5))) {
    return {
      discipline_id: discipline.id,
      discipline_name: discipline.name,
      status: 'low_availability_window',
      days_since_last_study: elapsed,
      effective_drift_threshold_days: driftThreshold,
      effective_neglect_threshold_days: neglectThreshold,
      adaptation_reason: `${elapsed} calendar days elapsed, but only ${context.available_study_days_in_gap}d had available free time.`,
    };
  }

  if (effectiveElapsed >= neglectThreshold) {
    return {
      discipline_id: discipline.id,
      discipline_name: discipline.name,
      status: 'neglected',
      days_since_last_study: elapsed,
      effective_drift_threshold_days: driftThreshold,
      effective_neglect_threshold_days: neglectThreshold,
      adaptation_reason: `Elapsed effective gap (${effectiveElapsed}d) exceeded adaptive neglect limit (${neglectThreshold}d).`,
    };
  }
  if (effectiveElapsed >= driftThreshold) {
    return {
      discipline_id: discipline.id,
      discipline_name: discipline.name,
      status: 'gentle_drift',
      days_since_last_study: elapsed,
      effective_drift_threshold_days: driftThreshold,
      effective_neglect_threshold_days: neglectThreshold,
      adaptation_reason: `Elapsed effective gap (${effectiveElapsed}d) exceeded adaptive drift threshold (${driftThreshold}d).`,
    };
  }
  return {
    discipline_id: discipline.id,
    discipline_name: discipline.name,
    status: discipline.focus_priority > 0 ? 'active_priority' : 'healthy_rotation',
    days_since_last_study: elapsed,
    effective_drift_threshold_days: driftThreshold,
    effective_neglect_threshold_days: neglectThreshold,
    adaptation_reason: `Within discipline cadence (${effectiveElapsed}d <= ${driftThreshold}d).`,
  };
}

/** Detects prerequisite cycles cleanly via DFS before persisting topic/objective edges. */
export function detectPrerequisiteCycle(
  edges: ReadonlyArray<{ topic_id: string; prerequisite_topic_id: string }>,
  candidateEdge: { topic_id: string; prerequisite_topic_id: string }
): { hasCycle: boolean; path: string[] } {
  if (candidateEdge.topic_id === candidateEdge.prerequisite_topic_id) {
    return { hasCycle: true, path: [candidateEdge.topic_id, candidateEdge.topic_id] };
  }
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const arr = adj.get(e.topic_id) ?? [];
    arr.push(e.prerequisite_topic_id);
    adj.set(e.topic_id, arr);
  }
  const list = adj.get(candidateEdge.topic_id) ?? [];
  list.push(candidateEdge.prerequisite_topic_id);
  adj.set(candidateEdge.topic_id, list);

  // If reaching candidateEdge.topic_id from candidateEdge.prerequisite_topic_id is possible, adding edge closes a cycle.
  const visited = new Set<string>();
  const stack: Array<{ node: string; trail: string[] }> = [
    { node: candidateEdge.prerequisite_topic_id, trail: [candidateEdge.topic_id, candidateEdge.prerequisite_topic_id] },
  ];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur.node === candidateEdge.topic_id) {
      return { hasCycle: true, path: cur.trail };
    }
    if (visited.has(cur.node)) continue;
    visited.add(cur.node);
    for (const next of adj.get(cur.node) ?? []) {
      stack.push({ node: next, trail: [...cur.trail, next] });
    }
  }
  return { hasCycle: false, path: [] };
}

export interface PrerequisiteCheckResult {
  objective_id: string;
  all_prerequisites_met: boolean;
  blocked_by_hard_gates: string[];
  soft_prerequisite_gaps: string[];
}

/** Evaluates hard prerequisites vs curiosity-driven soft prerequisite flags. */
export function checkObjectivePrerequisites(
  objective: LearningObjective,
  completedObjectiveIds: ReadonlySet<string>
): PrerequisiteCheckResult {
  const hardSet = new Set(objective.hard_gate_prerequisite_ids);
  const blocked_by_hard_gates: string[] = [];
  const soft_prerequisite_gaps: string[] = [];

  for (const preId of objective.prerequisite_ids) {
    if (!completedObjectiveIds.has(preId)) {
      if (hardSet.has(preId)) blocked_by_hard_gates.push(preId);
      else soft_prerequisite_gaps.push(preId);
    }
  }
  return {
    objective_id: objective.id,
    all_prerequisites_met: blocked_by_hard_gates.length === 0 && soft_prerequisite_gaps.length === 0,
    blocked_by_hard_gates,
    soft_prerequisite_gaps,
  };
}
