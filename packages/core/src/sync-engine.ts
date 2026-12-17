import crypto from 'node:crypto';
import type { ActivityEventRecord, IsoUtc, StudySessionRecord } from './types.ts';

export interface SyncDeletionTombstone {
  id: string;
  entity_table: string;
  record_key: string;
  deleted_by_device_id: string;
  deleted_at_utc: IsoUtc;
}

export interface SyncPacketEnvelope {
  schema_version: '1.0.0';
  packet_id: string;
  sender_device_id: string;
  sender_clock_utc: IsoUtc;
  chunk_index: number;
  total_chunks: number;
  min_sync_seq: number;
  max_sync_seq: number;
  events: ActivityEventRecord[];
  sessions: StudySessionRecord[];
  tombstones: SyncDeletionTombstone[];
  payload_sha256: string;
}

export interface SyncPacketVerificationResult {
  valid: boolean;
  clock_skew_ms: number;
  excessive_clock_skew: boolean;
  error: string | null;
}

export interface AndroidWidgetSnapshots {
  daily_pursuit: {
    selected_summary: string;
    extra_disciplines_badge: string | null;
    completed_count: number;
    planned_count: number;
    progress_pct: number;
    next_objective: string;
    remaining_minutes: number;
    is_stale: boolean;
  };
  attention: {
    phone_minutes_today: number;
    aligned_minutes: number;
    distraction_minutes: number;
    delta_vs_baseline_minutes: number | null;
    is_stale: boolean;
  };
  protection: {
    adult_guard_on: boolean;
    focus_mode: string | null;
    remaining_focus_minutes: number;
    overrides_today: number;
  };
  quick_actions: {
    actions: ReadonlyArray<'start_session' | 'log_offline' | 'open_objectives' | 'open_reflection' | 'toggle_focus'>;
  };
  weekly_performance: {
    score: number | null;
    rank: string;
    delta_pct: number | null;
    missing_days_count: number;
    is_stale: boolean;
  };
}

function canonicalPacketHashInput(pkt: Omit<SyncPacketEnvelope, 'payload_sha256'>): string {
  return JSON.stringify({
    schema_version: pkt.schema_version,
    packet_id: pkt.packet_id,
    sender_device_id: pkt.sender_device_id,
    sender_clock_utc: pkt.sender_clock_utc,
    chunk_index: pkt.chunk_index,
    total_chunks: pkt.total_chunks,
    min_sync_seq: pkt.min_sync_seq,
    max_sync_seq: pkt.max_sync_seq,
    events: pkt.events,
    sessions: pkt.sessions,
    tombstones: pkt.tombstones,
  });
}

/** Splits unsynchronized records cleanly into deterministic resumable SHA-256 verified transfer chunks. */
export function buildResumableSyncChunks(params: {
  sender_device_id: string;
  sender_clock_utc: IsoUtc;
  events: readonly ActivityEventRecord[];
  sessions: readonly StudySessionRecord[];
  tombstones: readonly SyncDeletionTombstone[];
  chunk_size?: number;
}): SyncPacketEnvelope[] {
  const size = Math.max(1, params.chunk_size ?? 250);
  const sortedEvents = [...params.events].sort((a, b) => a.sync_seq - b.sync_seq);
  const totalEventChunks = Math.max(1, Math.ceil(sortedEvents.length / size));
  const packets: SyncPacketEnvelope[] = [];

  for (let i = 0; i < totalEventChunks; i++) {
    const slice = sortedEvents.slice(i * size, (i + 1) * size);
    const minSeq = slice.length > 0 ? slice[0]!.sync_seq : 0;
    const maxSeq = slice.length > 0 ? slice[slice.length - 1]!.sync_seq : 0;
    const base: Omit<SyncPacketEnvelope, 'payload_sha256'> = {
      schema_version: '1.0.0',
      packet_id: `${params.sender_device_id}-c${i + 1}-${minSeq}-${maxSeq}`,
      sender_device_id: params.sender_device_id,
      sender_clock_utc: params.sender_clock_utc,
      chunk_index: i + 1,
      total_chunks: totalEventChunks,
      min_sync_seq: minSeq,
      max_sync_seq: maxSeq,
      events: slice,
      sessions: i === 0 ? [...params.sessions] : [],
      tombstones: i === 0 ? [...params.tombstones] : [],
    };
    const payload_sha256 = crypto.createHash('sha256').update(canonicalPacketHashInput(base)).digest('hex');
    packets.push({ ...base, payload_sha256 });
  }
  return packets;
}

/** Verifies packet SHA-256 checksum & clock skew before touching SQLite WAL state. */
export function verifySyncPacketEnvelope(
  pkt: SyncPacketEnvelope,
  receiverNowUtc: Date
): SyncPacketVerificationResult {
  const expectedHash = crypto.createHash('sha256').update(canonicalPacketHashInput(pkt)).digest('hex');
  if (expectedHash.length !== pkt.payload_sha256.length) {
    return { valid: false, clock_skew_ms: 0, excessive_clock_skew: false, error: 'CHECKSUM_FORMAT_INVALID' };
  }
  const hashOk = crypto.timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(pkt.payload_sha256, 'hex'));
  if (!hashOk) {
    return { valid: false, clock_skew_ms: 0, excessive_clock_skew: false, error: 'CHECKSUM_MISMATCH_CORRUPT_PACKET' };
  }
  const skewMs = Date.parse(pkt.sender_clock_utc) - receiverNowUtc.getTime();
  return {
    valid: true,
    clock_skew_ms: skewMs,
    excessive_clock_skew: Math.abs(skewMs) > 60_000,
    error: null,
  };
}

/** Generates deterministic offline-capable widget payloads cleanly for all 5 Android Glance widgets. */
export function projectAndroidWidgetSnapshots(params: {
  selected_discipline_names: readonly string[];
  completed_objectives: number;
  planned_objectives: number;
  next_objective_title: string;
  remaining_minutes: number;
  phone_minutes_today: number;
  aligned_minutes_today: number;
  distraction_minutes_today: number;
  baseline_delta_minutes: number | null;
  adult_guard_on: boolean;
  focus_mode: string | null;
  remaining_focus_minutes: number;
  overrides_today: number;
  weekly_score: number | null;
  weekly_rank: string;
  weekly_delta_pct: number | null;
  weekly_missing_days: number;
  last_laptop_sync_utc: IsoUtc | null;
  now_utc: Date;
}): AndroidWidgetSnapshots {
  const isStale =
    !params.last_laptop_sync_utc ||
    params.now_utc.getTime() - Date.parse(params.last_laptop_sync_utc) > 4 * 3600 * 1000;
  const shown = params.selected_discipline_names.slice(0, 2);
  const extra = params.selected_discipline_names.length - shown.length;
  const pct =
    params.planned_objectives > 0
      ? Math.round((params.completed_objectives / params.planned_objectives) * 100)
      : 0;

  return {
    daily_pursuit: {
      selected_summary: shown.length > 0 ? shown.join(' · ') : 'Select discipline',
      extra_disciplines_badge: extra > 0 ? `+${extra} more` : null,
      completed_count: params.completed_objectives,
      planned_count: params.planned_objectives,
      progress_pct: pct,
      next_objective: params.next_objective_title,
      remaining_minutes: params.remaining_minutes,
      is_stale: isStale,
    },
    attention: {
      phone_minutes_today: params.phone_minutes_today,
      aligned_minutes: params.aligned_minutes_today,
      distraction_minutes: params.distraction_minutes_today,
      delta_vs_baseline_minutes: params.baseline_delta_minutes,
      is_stale: isStale,
    },
    protection: {
      adult_guard_on: params.adult_guard_on,
      focus_mode: params.focus_mode,
      remaining_focus_minutes: params.remaining_focus_minutes,
      overrides_today: params.overrides_today,
    },
    quick_actions: {
      actions: ['start_session', 'log_offline', 'open_objectives', 'open_reflection', 'toggle_focus'],
    },
    weekly_performance: {
      score: params.weekly_score,
      rank: params.weekly_rank,
      delta_pct: params.weekly_delta_pct,
      missing_days_count: params.weekly_missing_days,
      is_stale: isStale,
    },
  };
}
