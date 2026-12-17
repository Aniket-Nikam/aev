import { minutesUntil2230Ist, toIsoUtc } from './ist-clock.ts';
import type {
  DeclaredCommitment,
  Discipline,
  EnergyLevel,
  GeneratedDailyPlan,
  LearningObjective,
  PlanTaskDraft,
  TaskCategory,
  VideoCandidate,
} from './types.ts';

export interface PlannerInput {
  now_utc: Date;
  day_ist: string;
  selected_disciplines: Discipline[];
  available_minutes_input: number;
  energy_level: EnergyLevel;
  commitments: DeclaredCommitment[];
  specific_topic_note?: string | null;
  is_rest_day?: boolean;
  unfinished_objectives: LearningObjective[];
  due_recall_count_by_discipline?: Record<string, number>;
  candidate_videos?: VideoCandidate[];
  historical_pace_multiplier?: number; // Default 1.0 (e.g., 1.2 if lectures normally run 20% over)
}

const VIDEO_PRACTICE_MULTIPLIER: Record<string, number> = {
  foundation: 1.5,
  developing: 1.7,
  intermediate: 1.9,
  advanced: 2.1,
  expert: 2.3,
  research: 2.5,
};

const ENERGY_SCALE: Record<EnergyLevel, number> = {
  low: 0.70,
  moderate: 1.0,
  high: 1.15,
};

/** Sums active commitments scheduled for today's day_ist or weekday. */
export function computeDeclaredCommitmentMinutes(
  commitments: readonly DeclaredCommitment[],
  day_ist: string,
  iso_weekday: number
): number {
  let total = 0;
  for (const c of commitments) {
    if (!c.is_active) continue;
    const matchesExact = c.day_ist === day_ist;
    const matchesRecurring = c.day_ist === null && Array.isArray(c.weekdays) && c.weekdays.includes(iso_weekday);
    if (matchesExact || matchesRecurring) total += c.duration_minutes;
  }
  return total;
}

/**
 * Deterministic adaptive planner implementing Section 8 & Section 54:
 * - Never schedules past 22:30 IST cutoff.
 * - Deducts declared commitments & active break buffer.
 * - Expands long lecture videos using difficulty + practice multipliers (a 90m university lecture occupies full practical slot).
 * - Adapts theory/practical/recall/reflection splits per selected discipline family.
 * - Separates Minimum, Target, and optional Stretch tiers without overloading.
 */
export function generateAdaptiveDailyPlan(input: PlannerInput): GeneratedDailyPlan {
  const created_at_utc = toIsoUtc(input.now_utc);
  const minsRemainingBeforeCutoff = minutesUntil2230Ist(input.now_utc);

  // Extract ISO weekday safely
  const d = new Date(Date.parse(input.day_ist + 'T12:00:00Z'));
  const jsDay = d.getUTCDay();
  const isoWeekday = jsDay === 0 ? 7 : jsDay;

  const commitmentMinutes = computeDeclaredCommitmentMinutes(input.commitments, input.day_ist, isoWeekday);

  if (input.is_rest_day) {
    return {
      day_ist: input.day_ist,
      prompt_status: 'planned_rest',
      available_minutes_input: 0,
      declared_commitment_minutes: commitmentMinutes,
      break_reserve_minutes: 0,
      net_study_minutes: 0,
      energy_level: input.energy_level,
      specific_topic_note: input.specific_topic_note ?? null,
      selected_discipline_ids: [],
      tasks: [],
      allocations_by_category: { lecture_theory: 0, practical: 0, recall_revision: 0, reflection: 0 },
      created_at_utc,
    };
  }

  if (input.selected_disciplines.length === 0) {
    return {
      day_ist: input.day_ist,
      prompt_status: 'no_selection',
      available_minutes_input: Math.max(0, input.available_minutes_input),
      declared_commitment_minutes: commitmentMinutes,
      break_reserve_minutes: 0,
      net_study_minutes: 0,
      energy_level: input.energy_level,
      specific_topic_note: input.specific_topic_note ?? null,
      selected_discipline_ids: [],
      tasks: [],
      allocations_by_category: { lecture_theory: 0, practical: 0, recall_revision: 0, reflection: 0 },
      created_at_utc,
    };
  }

  const boundedAvail = Math.min(Math.max(0, input.available_minutes_input), minsRemainingBeforeCutoff);
  const energyAdjusted = Math.round(boundedAvail * ENERGY_SCALE[input.energy_level]);
  const cappedByCutoff = Math.min(energyAdjusted, minsRemainingBeforeCutoff);
  const breakReserve = Math.round(cappedByCutoff * 0.12);
  const netStudyMinutes = Math.max(15, cappedByCutoff - breakReserve);

  // Average weighted category split across selected disciplines
  let sumTheory = 0;
  let sumPractical = 0;
  let sumRecall = 0;
  let sumReflection = 0;
  for (const disc of input.selected_disciplines) {
    sumTheory += disc.theory_ratio;
    sumPractical += disc.practical_ratio;
    sumRecall += disc.recall_ratio;
    sumReflection += disc.reflection_ratio;
  }
  const n = input.selected_disciplines.length;
  const avg = {
    lecture_theory: Math.round((netStudyMinutes * sumTheory) / n),
    practical: Math.round((netStudyMinutes * sumPractical) / n),
    recall_revision: Math.round((netStudyMinutes * sumRecall) / n),
    reflection: Math.max(5, Math.round((netStudyMinutes * sumReflection) / n)),
  };

  const pace = input.historical_pace_multiplier ?? 1.0;
  const tasks: PlanTaskDraft[] = [];
  let usedMinutes = 0;
  let seq = 1;

  // 1. Always reserve Minimum recall items first if any due or active discipline
  const recallTarget = Math.min(avg.recall_revision, Math.max(10, Math.round(netStudyMinutes * 0.2)));
  const primaryDisc = input.selected_disciplines[0]!;
  const dueRecallCount = input.due_recall_count_by_discipline?.[primaryDisc.id] ?? 0;
  if (dueRecallCount > 0 || recallTarget >= 10) {
    const mins = Math.min(recallTarget, 25);
    tasks.push({
      id: `task-${input.day_ist}-${seq++}`,
      discipline_id: primaryDisc.id,
      objective_id: null,
      resource_video_id: null,
      tier: 'minimum',
      task_category: 'recall_revision',
      title: `Closed-book spaced recall (${primaryDisc.name})`,
      estimated_minutes: mins,
      effort_weight: mins,
      in_original_plan: true,
      status: 'pending',
      completion_fraction: 0,
    });
    usedMinutes += mins;
  }

  // 2. Pack unfinished carried-over objectives and lecture-plus-practice blocks cleanly within netStudyMinutes
  const perDiscShare = Math.max(20, Math.floor((netStudyMinutes - usedMinutes - avg.reflection) / n));
  for (const disc of input.selected_disciplines) {
    let discRemaining = perDiscShare;
    const discUnfinished = input.unfinished_objectives.filter(o => o.discipline_id === disc.id && o.status !== 'completed');
    const discVideos = (input.candidate_videos ?? []).filter(v => v.discipline_id === disc.id);

    for (const obj of discUnfinished) {
      if (discRemaining < 15) break;
      const effMins = Math.min(discRemaining, Math.round(obj.estimated_minutes * (1 - obj.completion_fraction) * pace));
      if (effMins < 10) continue;
      tasks.push({
        id: `task-${input.day_ist}-${seq++}`,
        discipline_id: disc.id,
        objective_id: obj.id,
        resource_video_id: null,
        tier: tasks.filter(t => t.tier === 'minimum').length < 2 ? 'minimum' : 'target',
        task_category: obj.objective_type === 'recall' ? 'recall_revision' : obj.objective_type === 'theory' ? 'lecture_theory' : 'practical',
        title: `Carry-over: ${obj.title}`,
        estimated_minutes: effMins,
        effort_weight: effMins * 1.1,
        in_original_plan: true,
        status: 'pending',
        completion_fraction: 0,
      });
      discRemaining -= effMins;
      usedMinutes += effMins;
    }

    // Account honestly for long lecture videos: do not stack multiple 60m+ lectures into one small budget!
    if (discRemaining >= 20 && discVideos.length > 0) {
      const vid = discVideos[0]!;
      const mult = VIDEO_PRACTICE_MULTIPLIER[vid.difficulty] ?? 1.7;
      const totalRequired = Math.round(vid.duration_minutes * mult * pace);

      if (totalRequired <= discRemaining + 15) {
        const lectureMins = Math.min(discRemaining, vid.duration_minutes);
        const practiceMins = Math.max(15, discRemaining - lectureMins);
        tasks.push({
          id: `task-${input.day_ist}-${seq++}`,
          discipline_id: disc.id,
          objective_id: null,
          resource_video_id: vid.id,
          tier: 'target',
          task_category: 'lecture_theory',
          title: `Study: ${vid.title} (${vid.duration_minutes}m)`,
          estimated_minutes: lectureMins,
          effort_weight: lectureMins * 0.85,
          in_original_plan: true,
          status: 'pending',
          completion_fraction: 0,
        });
        tasks.push({
          id: `task-${input.day_ist}-${seq++}`,
          discipline_id: disc.id,
          objective_id: null,
          resource_video_id: null,
          tier: 'target',
          task_category: 'practical',
          title: `Active implementation / practice from: ${vid.title}`,
          estimated_minutes: practiceMins,
          effort_weight: practiceMins * 1.25,
          in_original_plan: true,
          status: 'pending',
          completion_fraction: 0,
        });
        usedMinutes += lectureMins + practiceMins;
      } else {
        // Split long lecture into segment + immediate active exercise rather than overloading!
        const segmentLecture = Math.max(15, Math.floor(discRemaining * disc.theory_ratio));
        const segmentPractice = Math.max(15, discRemaining - segmentLecture);
        tasks.push({
          id: `task-${input.day_ist}-${seq++}`,
          discipline_id: disc.id,
          objective_id: null,
          resource_video_id: vid.id,
          tier: 'target',
          task_category: 'lecture_theory',
          title: `Segment 1 (${segmentLecture}m of ${vid.duration_minutes}m): ${vid.title}`,
          estimated_minutes: segmentLecture,
          effort_weight: segmentLecture * 0.85,
          in_original_plan: true,
          status: 'pending',
          completion_fraction: 0,
        });
        tasks.push({
          id: `task-${input.day_ist}-${seq++}`,
          discipline_id: disc.id,
          objective_id: null,
          resource_video_id: null,
          tier: 'target',
          task_category: 'practical',
          title: `Hands-on lab / drill from Segment 1 (${disc.name})`,
          estimated_minutes: segmentPractice,
          effort_weight: segmentPractice * 1.25,
          in_original_plan: true,
          status: 'pending',
          completion_fraction: 0,
        });
        usedMinutes += segmentLecture + segmentPractice;
      }
    } else if (discRemaining >= 15) {
      tasks.push({
        id: `task-${input.day_ist}-${seq++}`,
        discipline_id: disc.id,
        objective_id: null,
        resource_video_id: null,
        tier: 'target',
        task_category: 'practical',
        title:
          disc.allocation_family === 'physical_craft'
            ? `Focused physical practice session (${disc.name})`
            : `Focused active practice & output (${disc.name})`,
        estimated_minutes: discRemaining,
        effort_weight: discRemaining * 1.25,
        in_original_plan: true,
        status: 'pending',
        completion_fraction: 0,
      });
      usedMinutes += discRemaining;
    }
  }

  // 3. Evening reflection slot (Minimum tier)
  const reflMins = Math.min(15, Math.max(5, avg.reflection));
  tasks.push({
    id: `task-${input.day_ist}-${seq++}`,
    discipline_id: primaryDisc.id,
    objective_id: null,
    resource_video_id: null,
    tier: 'minimum',
    task_category: 'reflection',
    title: '22:30 IST Evening Reflection & Closed-Book Summary',
    estimated_minutes: reflMins,
    effort_weight: reflMins * 0.75,
    in_original_plan: true,
    status: 'pending',
    completion_fraction: 0,
  });

  // 4. Optional Stretch task (excluded from penalty denominator if untouched!)
  tasks.push({
    id: `task-${input.day_ist}-${seq++}`,
    discipline_id: primaryDisc.id,
    objective_id: null,
    resource_video_id: null,
    tier: 'stretch',
    task_category: 'practical',
    title: `Optional stretch synthesis / extra drill (${primaryDisc.name})`,
    estimated_minutes: 25,
    effort_weight: 25,
    in_original_plan: true,
    status: 'pending',
    completion_fraction: 0,
  });

  return {
    day_ist: input.day_ist,
    prompt_status: 'selected',
    available_minutes_input: boundedAvail,
    declared_commitment_minutes: commitmentMinutes,
    break_reserve_minutes: breakReserve,
    net_study_minutes: netStudyMinutes,
    energy_level: input.energy_level,
    specific_topic_note: input.specific_topic_note ?? null,
    selected_discipline_ids: input.selected_disciplines.map(x => x.id),
    tasks,
    allocations_by_category: avg,
    created_at_utc,
  };
}

/**
 * Effort-weighted completion progress across the IMMUTABLE original denominator (Minimum + Target).
 * Ensures modifying or dropping tasks mid-day never inflates original completion %.
 */
export function calculateEffortWeightedCompletionPct(originalTasks: readonly PlanTaskDraft[], currentTasks: readonly PlanTaskDraft[]): number {
  const byId = new Map(currentTasks.map(t => [t.id, t]));
  let totalWeight = 0;
  let completedWeight = 0;
  for (const orig of originalTasks) {
    if (!orig.in_original_plan || orig.tier === 'stretch') continue;
    totalWeight += orig.effort_weight;
    const cur = byId.get(orig.id);
    if (cur && cur.status !== 'dropped_midday') {
      completedWeight += orig.effort_weight * Math.min(1, Math.max(0, cur.completion_fraction));
    }
  }
  if (totalWeight <= 0) return 0;
  return Number(((completedWeight / totalWeight) * 100).toFixed(1));
}
