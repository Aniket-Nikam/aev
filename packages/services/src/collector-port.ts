/**
 * Clean Collector Port Contracts (Section 4 & 9 Architecture Boundary).
 * Real Win32, Chromium MV3, and Android UsageStats collectors remain disabled until explicit OS permissions are granted.
 */
import type { ActivityEventRecord, DayIst, IsoUtc } from '../../core/src/index.ts';

export type CollectorKind = 'win32_foreground' | 'chromium_mv3_browser' | 'android_usage_stats' | 'manual_offline';

export interface CollectorHealthSnapshot {
  kind: CollectorKind;
  permission_granted: boolean;
  is_active: boolean;
  last_event_utc: IsoUtc | null;
  status_note: string;
}

export interface ActivityCollectorPort {
  readonly kind: CollectorKind;
  getHealth(): CollectorHealthSnapshot;
  pollPendingEvents(sinceUtc: IsoUtc | null, dayIst: DayIst): Promise<ActivityEventRecord[]>;
}

/** Strict fail-safe disabled collector preventing any unapproved capture before authorization. */
export class DisabledPermissionCollector implements ActivityCollectorPort {
  readonly kind: CollectorKind;
  private readonly reason: string;

  constructor(kind: CollectorKind, reason = 'Disabled awaiting explicit user permission') {
    this.kind = kind;
    this.reason = reason;
  }

  getHealth(): CollectorHealthSnapshot {
    return {
      kind: this.kind,
      permission_granted: false,
      is_active: false,
      last_event_utc: null,
      status_note: this.reason,
    };
  }

  async pollPendingEvents(): Promise<ActivityEventRecord[]> {
    return [];
  }
}
