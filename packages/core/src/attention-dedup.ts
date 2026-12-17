import { istTimeToUtc } from './ist-clock.ts';
import type { ActivityEventRecord, DayIst, DeduplicatedAttentionBucket, DeclaredCommitment, StudySessionRecord } from './types.ts';

interface TimeSpan {
  startMs: number;
  endMs: number;
  device: 'windows' | 'android';
}

function mergeSpans(spans: TimeSpan[]): Array<{ startMs: number; endMs: number }> {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => a.startMs - b.startMs);
  const merged: Array<{ startMs: number; endMs: number }> = [{ startMs: sorted[0]!.startMs, endMs: sorted[0]!.endMs }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const last = merged[merged.length - 1]!;
    if (cur.startMs <= last.endMs) {
      if (cur.endMs > last.endMs) last.endMs = cur.endMs;
    } else {
      merged.push({ startMs: cur.startMs, endMs: cur.endMs });
    }
  }
  return merged;
}

function sumOverlapSeconds(
  a: Array<{ startMs: number; endMs: number }>,
  b: Array<{ startMs: number; endMs: number }>
): number {
  let i = 0;
  let j = 0;
  let overlapMs = 0;
  while (i < a.length && j < b.length) {
    const sa = a[i]!;
    const sb = b[j]!;
    const lo = Math.max(sa.startMs, sb.startMs);
    const hi = Math.min(sa.endMs, sb.endMs);
    if (hi > lo) overlapMs += hi - lo;
    if (sa.endMs < sb.endMs) i++;
    else j++;
  }
  return Math.round(overlapMs / 1000);
}

/**
 * Deterministic O(N log N) sweep-line cross-device interval deduplicator.
 * - Guarantees dedup_digital_seconds = laptop_only + phone_only + concurrent_ambiguous <= 86400.
 * - Tracks offline confirmed learning and declared college/commute commitments on orthogonal axes.
 * - Explicitly measures digital_during_commitment_seconds without double-counting overlapping time.
 */
export function computeDeduplicatedAttentionBucket(params: {
  day_ist: DayIst;
  events: readonly ActivityEventRecord[];
  devicePlatforms: ReadonlyMap<string, 'windows' | 'android'>;
  offlineSessions: readonly StudySessionRecord[];
  commitments: readonly DeclaredCommitment[];
  syncCompletenessStatus: 'complete' | 'pending_mobile' | 'pending_laptop' | 'partial';
}): DeduplicatedAttentionBucket {
  const dayStartMs = Date.parse(istTimeToUtc(params.day_ist, 0, 0, 0));
  const dayEndMs = dayStartMs + 86400_000;

  const laptopSpans: TimeSpan[] = [];
  const phoneSpans: TimeSpan[] = [];
  let idleSeconds = 0;

  for (const ev of params.events) {
    if (ev.day_ist !== params.day_ist) continue;
    if (ev.event_type === 'win_idle_interval') {
      idleSeconds += ev.duration_seconds;
      continue;
    }
    if (ev.event_type === 'win_session_lock' || ev.event_type === 'android_screen_off') continue;
    const plat = params.devicePlatforms.get(ev.device_id);
    if (!plat) continue;

    const rawStart = Date.parse(ev.start_utc);
    const rawEnd = ev.end_utc ? Date.parse(ev.end_utc) : rawStart + ev.duration_seconds * 1000;
    const startMs = Math.max(dayStartMs, rawStart);
    const endMs = Math.min(dayEndMs, rawEnd);
    if (endMs <= startMs) continue;

    if (plat === 'windows') laptopSpans.push({ startMs, endMs, device: 'windows' });
    else phoneSpans.push({ startMs, endMs, device: 'android' });
  }

  const mLaptop = mergeSpans(laptopSpans);
  const mPhone = mergeSpans(phoneSpans);
  const laptopTotalSec = Math.round(mLaptop.reduce((s, x) => s + (x.endMs - x.startMs), 0) / 1000);
  const phoneTotalSec = Math.round(mPhone.reduce((s, x) => s + (x.endMs - x.startMs), 0) / 1000);
  const concurrentSec = sumOverlapSeconds(mLaptop, mPhone);

  const laptopOnly = Math.max(0, laptopTotalSec - concurrentSec);
  const phoneOnly = Math.max(0, phoneTotalSec - concurrentSec);
  const dedupDigital = laptopOnly + phoneOnly + concurrentSec;

  // Compute commitment windows orthogonally
  const d = new Date(Date.parse(params.day_ist + 'T12:00:00Z'));
  const isoWd = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  const commitSpans: Array<{ startMs: number; endMs: number }> = [];
  let selfReportedCommitSec = 0;

  for (const c of params.commitments) {
    if (!c.is_active) continue;
    const matches = c.day_ist === params.day_ist || (c.day_ist === null && (c.weekdays?.includes(isoWd) ?? false));
    if (!matches) continue;
    selfReportedCommitSec += c.duration_minutes * 60;
    const [sh, sm] = c.start_time_ist.split(':').map(Number);
    const [eh, em] = c.end_time_ist.split(':').map(Number);
    const cs = Date.parse(istTimeToUtc(params.day_ist, sh ?? 0, sm ?? 0, 0));
    const ce = Date.parse(istTimeToUtc(params.day_ist, eh ?? 0, em ?? 0, 0));
    if (ce > cs) commitSpans.push({ startMs: cs, endMs: ce });
  }

  const mergedDigitalAll = mergeSpans([
    ...mLaptop.map(s => ({ ...s, device: 'windows' as const })),
    ...mPhone.map(s => ({ ...s, device: 'android' as const })),
  ]);
  const digitalDuringCommitmentSec = sumOverlapSeconds(mergedDigitalAll, mergeSpans(commitSpans.map(s => ({ ...s, device: 'windows' as const }))));

  let offlineLearnSec = 0;
  for (const ses of params.offlineSessions) {
    if (ses.day_ist !== params.day_ist) continue;
    if (ses.session_source === 'offline_physical' || ses.session_source === 'manual_log') {
      offlineLearnSec += ses.duration_seconds;
    }
  }

  const observedTotal = Math.min(86400, dedupDigital + idleSeconds + offlineLearnSec);
  const unobservedSec = Math.max(0, 86400 - observedTotal - selfReportedCommitSec);
  const coveragePct =
    params.syncCompletenessStatus === 'complete'
      ? Math.min(100, Number((((observedTotal + selfReportedCommitSec) / 54000) * 100).toFixed(1))) // Waking ~15h baseline
      : Number(Math.min(75, ((observedTotal + selfReportedCommitSec) / 54000) * 100).toFixed(1));

  return {
    day_ist: params.day_ist,
    laptop_only_seconds: laptopOnly,
    phone_only_seconds: phoneOnly,
    concurrent_ambiguous_seconds: concurrentSec,
    dedup_digital_seconds: dedupDigital,
    confirmed_offline_learning_seconds: offlineLearnSec,
    self_reported_commitment_seconds: selfReportedCommitSec,
    digital_during_commitment_seconds: digitalDuringCommitmentSec,
    idle_seconds: idleSeconds,
    unobserved_seconds: unobservedSec,
    coverage_pct: coveragePct,
    sync_completeness_status: params.syncCompletenessStatus,
  };
}
