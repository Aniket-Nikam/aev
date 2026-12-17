import type {
  DailyReportPayload,
  DeduplicatedAttentionBucket,
  Discipline,
  GeneratedDailyPlan,
  PrimaryDestination,
  TopicNode,
  WeeklyReportPayload,
} from '../../core/src/index.ts';
import type { NeglectEvaluation } from '../../core/src/index.ts';

/**
 * Runtime- and style-agnostic UI ViewModel presenters centered on the 6 Primary Destinations:
 * Today · Learn · Attention · Insights · Focus · Settings.
 * Designed to scale dynamically from 12 core disciplines to 20+ custom user tracks & nested topic trees.
 */

export const PRIMARY_NAV_DESTINATIONS: ReadonlyArray<{ id: PrimaryDestination; label: string; shortcut: string }> = [
  { id: 'today', label: 'Today', shortcut: '1' },
  { id: 'learn', label: 'Learn', shortcut: '2' },
  { id: 'attention', label: 'Attention', shortcut: '3' },
  { id: 'insights', label: 'Insights', shortcut: '4' },
  { id: 'focus', label: 'Focus', shortcut: '5' },
  { id: 'settings', label: 'Settings', shortcut: '6' },
];

export type AsyncViewState<T> =
  | { kind: 'loading'; label: string }
  | { kind: 'empty'; title: string; subtitle: string; actionLabel?: string }
  | { kind: 'error'; title: string; detail: string; recoverable: boolean }
  | { kind: 'missing_data'; reason: string; partial: T }
  | { kind: 'ready'; data: T };

export interface MorningDisciplineCardVM {
  id: string;
  name: string;
  icon_key: string;
  accent_color_hex: string | null;
  stageLabel: string;
  neglectTag: string | null;
  isPaused: boolean;
  isCustom: boolean;
}

export interface MorningSelectionVM {
  day_ist: string;
  headline: string;
  cards: MorningDisciplineCardVM[];
  archived_count: number;
  default_available_minutes: number;
}

export function buildMorningSelectionViewModel(
  dayIst: string,
  disciplines: readonly Discipline[],
  recencyMap: ReadonlyMap<string, NeglectEvaluation>
): MorningSelectionVM {
  const active = disciplines.filter(d => d.status !== 'archived');
  const archivedCount = disciplines.length - active.length;
  const cards: MorningDisciplineCardVM[] = active.map(d => {
    const rec = recencyMap.get(d.id);
    const isPaused = d.status === 'paused' || rec?.status === 'intentionally_paused';
    const neglectTag =
      rec?.status === 'neglected' && rec.days_since_last_study !== null
        ? `${rec.days_since_last_study}d idle`
        : rec?.status === 'gentle_drift' && rec.days_since_last_study !== null
          ? `${rec.days_since_last_study}d idle`
          : null;
    return {
      id: d.id,
      name: d.name,
      icon_key: d.icon_key ?? 'compass',
      accent_color_hex: d.accent_color_hex ?? null,
      stageLabel: `Stage ${d.current_stage}`,
      neglectTag,
      isPaused,
      isCustom: !d.is_core,
    };
  });

  return {
    day_ist: dayIst,
    headline: 'What are you curious about today?',
    cards,
    archived_count: archivedCount,
    default_available_minutes: 180,
  };
}

export interface LearnLibraryVM {
  total_active_disciplines: number;
  total_archived_disciplines: number;
  visible_disciplines: Array<{
    discipline: Discipline;
    topics: TopicNode[];
  }>;
  supports_search_filter: boolean;
}

export function buildLearnLibraryViewModel(
  disciplines: readonly Discipline[],
  topicsByDiscipline: ReadonlyMap<string, readonly TopicNode[]>,
  searchQuery = '',
  includeArchived = false
): LearnLibraryVM {
  const q = searchQuery.trim().toLowerCase();
  const filtered = disciplines.filter(d => {
    if (!includeArchived && d.status === 'archived') return false;
    if (!q) return true;
    const topics = topicsByDiscipline.get(d.id) ?? [];
    return d.name.toLowerCase().includes(q) || topics.some(t => t.title.toLowerCase().includes(q));
  });

  return {
    total_active_disciplines: disciplines.filter(d => d.status !== 'archived').length,
    total_archived_disciplines: disciplines.filter(d => d.status === 'archived').length,
    visible_disciplines: filtered.map(d => ({
      discipline: d,
      topics: [...(topicsByDiscipline.get(d.id) ?? [])],
    })),
    supports_search_filter: disciplines.length > 12,
  };
}

/** Bounded widget summary ensuring Samsung 4×2 / 2×2 Glance widgets never overflow at 20+ disciplines. */
export interface DailyWidgetSummaryVM {
  primary_line: string;
  overflow_discipline_badge: string | null;
  progress_pct: number;
  remaining_minutes: number;
}

export function buildBoundedWidgetSummary(
  selectedDisciplines: readonly Discipline[],
  completedCount: number,
  totalCount: number,
  remainingMinutes: number
): DailyWidgetSummaryVM {
  const names = selectedDisciplines.map(d => d.name);
  const shown = names.slice(0, 2);
  const extra = names.length - shown.length;
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  return {
    primary_line: shown.length ? shown.join(' · ') : 'Select disciplines for today',
    overflow_discipline_badge: extra > 0 ? `+${extra} more` : null,
    progress_pct: pct,
    remaining_minutes: remainingMinutes,
  };
}

export interface DailyWorkspaceVM {
  plan_state: AsyncViewState<GeneratedDailyPlan>;
  attention_state: AsyncViewState<DeduplicatedAttentionBucket>;
}

export function buildDailyWorkspaceViewModel(
  plan: GeneratedDailyPlan | null,
  attention: DeduplicatedAttentionBucket | null
): DailyWorkspaceVM {
  const plan_state: AsyncViewState<GeneratedDailyPlan> =
    plan === null
      ? {
          kind: 'empty',
          title: 'No daily plan generated yet',
          subtitle: 'Select disciplines of interest from the 09:00 IST prompt or log an offline session directly.',
          actionLabel: 'Select Disciplines',
        }
      : { kind: 'ready', data: plan };

  const attention_state: AsyncViewState<DeduplicatedAttentionBucket> =
    attention === null
      ? {
          kind: 'empty',
          title: 'No attention telemetry recorded today',
          subtitle: 'Collectors are disabled until explicitly enabled; offline manual study remains active.',
        }
      : attention.sync_completeness_status !== 'complete'
        ? {
            kind: 'missing_data',
            reason: `Cross-device sync pending (${attention.sync_completeness_status})`,
            partial: attention,
          }
        : { kind: 'ready', data: attention };

  return { plan_state, attention_state };
}

export interface ReportSummaryVM {
  daily: AsyncViewState<DailyReportPayload>;
  weekly: AsyncViewState<WeeklyReportPayload>;
}

export function buildReportSummaryViewModel(
  daily: DailyReportPayload | null,
  weekly: WeeklyReportPayload | null
): ReportSummaryVM {
  return {
    daily:
      daily === null
        ? { kind: 'empty', title: 'First daily report pending', subtitle: 'Generates automatically at 22:30 IST.' }
        : daily.completeness_status === 'provisional_pending_sync'
          ? { kind: 'missing_data', reason: 'Mobile activity pending sync', partial: daily }
          : { kind: 'ready', data: daily },
    weekly:
      weekly === null
        ? { kind: 'empty', title: 'No weekly report yet', subtitle: 'First Monday–Sunday brief generates Sunday 22:30 IST.' }
        : weekly.reporting_coverage_pct < 70
          ? { kind: 'missing_data', reason: `Partial telemetry coverage (${weekly.reporting_coverage_pct}%)`, partial: weekly }
          : { kind: 'ready', data: weekly },
  };
}
