import type { IsoUtc } from './types.ts';

export type FocusModeKind = 'instant' | 'scheduled' | 'strict' | 'educational' | 'custom' | 'commitment';
export type RuleScope = 'adult_list' | 'custom_block' | 'allowlist' | 'youtube_channel' | 'youtube_playlist';

export interface ProtectionRuleRecord {
  id: string;
  rule_scope: RuleScope;
  pattern_or_domain: string;
  category: string;
  device_target: 'all' | 'windows' | 'android';
  schedule_json: string | null;
  expires_at_utc: IsoUtc | null;
  is_enabled: boolean;
  version: number;
}

export interface FocusSessionState {
  id: string;
  mode: FocusModeKind;
  started_at_utc: IsoUtc;
  scheduled_end_utc: IsoUtc;
  actual_end_utc: IsoUtc | null;
  commitment_delay_minutes: 0 | 5 | 10 | 30 | 60;
  override_requested_at_utc: IsoUtc | null;
  override_unlock_utc: IsoUtc | null;
  status: 'active' | 'completed' | 'ended_early' | 'override_pending';
  early_end_reason: string | null;
}

export interface TargetAccessEvaluation {
  allowed: boolean;
  action: 'allow' | 'block_adult' | 'block_focus_strict' | 'block_focus_distraction' | 'allow_educational_exception';
  matched_rule_id: string | null;
  reason: string;
  independent_of_network_or_ai: true;
}

export function normalizeDomain(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0] ?? '';
  return cleaned.replace(/^www\./, '').replace(/:\d+$/, '');
}

/** Matches exact domain, subdomain hierarchy, or explicit wildcard without brittle regex traps. */
export function hostMatchesPattern(host: string, pattern: string): boolean {
  const h = normalizeDomain(host);
  const rawP = pattern.trim().toLowerCase();
  if (!h || !rawP) return false;
  if (rawP.startsWith('*.')) {
    const base = normalizeDomain(rawP.slice(2));
    return h === base || h.endsWith('.' + base);
  }
  const p = normalizeDomain(rawP);
  return h === p || h.endsWith('.' + p);
}

/**
 * Fully offline, zero-AI protection evaluator supporting Windows & Android filter rules,
 * continuous Adult Content Guard with explicit medical/art allowlists, Strict Focus allowlist-only mode,
 * and Educational YouTube playlist exceptions.
 */
export function evaluateTargetAccess(params: {
  url_or_domain: string;
  youtube_playlist_id?: string | null;
  now_utc: IsoUtc;
  adult_guard_enabled: boolean;
  active_focus: FocusSessionState | null;
  rules: readonly ProtectionRuleRecord[];
  device_platform: 'windows' | 'android';
}): TargetAccessEvaluation {
  const lowerUrl = params.url_or_domain.toLowerCase();
  const host = normalizeDomain(params.url_or_domain);
  const nowMs = Date.parse(params.now_utc);

  const activeRules = params.rules.filter(r => {
    if (!r.is_enabled) return false;
    if (r.device_target !== 'all' && r.device_target !== params.device_platform) return false;
    if (r.expires_at_utc && Date.parse(r.expires_at_utc) <= nowMs) return false;
    return true;
  });

  // Always preserve localhost runtime traffic cleanly
  if (host === '127.0.0.1' || host === 'localhost') {
    return {
      allowed: true,
      action: 'allow',
      matched_rule_id: null,
      reason: 'Loopback local host traffic always allowed.',
      independent_of_network_or_ai: true,
    };
  }

  // 1. Check explicit user allowlist overrides (e.g., medical/artistic exceptions or core study docs)
  const allowMatch = activeRules.find(r => r.rule_scope === 'allowlist' && hostMatchesPattern(host, r.pattern_or_domain));
  if (allowMatch) {
    return {
      allowed: true,
      action: 'allow',
      matched_rule_id: allowMatch.id,
      reason: `Matched explicit allowlist exception (${allowMatch.pattern_or_domain}).`,
      independent_of_network_or_ai: true,
    };
  }

  // 2. Continuous Adult Content Protection operates independently even without focus sessions
  if (params.adult_guard_enabled) {
    const adultMatch = activeRules.find(r => r.rule_scope === 'adult_list' && hostMatchesPattern(host, r.pattern_or_domain));
    if (adultMatch) {
      return {
        allowed: false,
        action: 'block_adult',
        matched_rule_id: adultMatch.id,
        reason: `Blocked by continuous local Adult Content Guard (${adultMatch.pattern_or_domain}).`,
        independent_of_network_or_ai: true,
      };
    }
  }

  const focusActive =
    params.active_focus !== null &&
    (params.active_focus.status === 'active' || params.active_focus.status === 'override_pending') &&
    Date.parse(params.active_focus.scheduled_end_utc) > nowMs;

  if (!focusActive || !params.active_focus) {
    // Apply custom always-on non-focus block rules if expired check didn't skip
    const blockMatch = activeRules.find(r => r.rule_scope === 'custom_block' && hostMatchesPattern(host, r.pattern_or_domain));
    if (blockMatch) {
      return {
        allowed: false,
        action: 'block_focus_distraction',
        matched_rule_id: blockMatch.id,
        reason: `Matched custom persistent restriction (${blockMatch.pattern_or_domain}).`,
        independent_of_network_or_ai: true,
      };
    }
    return {
      allowed: true,
      action: 'allow',
      matched_rule_id: null,
      reason: 'No active Focus session or blocking rule applies.',
      independent_of_network_or_ai: true,
    };
  }

  // 3. Educational Focus YouTube exception & Shorts restraint
  if (params.active_focus.mode === 'educational' && (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be')) {
    if (lowerUrl.includes('/shorts')) {
      return {
        allowed: false,
        action: 'block_focus_distraction',
        matched_rule_id: null,
        reason: 'YouTube Shorts feed blocked cleanly during Educational Focus.',
        independent_of_network_or_ai: true,
      };
    }
    if (params.youtube_playlist_id) {
      const plAllowed = activeRules.find(
        r => r.rule_scope === 'youtube_playlist' && r.pattern_or_domain === params.youtube_playlist_id
      );
      if (plAllowed) {
        return {
          allowed: true,
          action: 'allow_educational_exception',
          matched_rule_id: plAllowed.id,
          reason: `Preserved verified educational playlist (${plAllowed.pattern_or_domain}) during Educational Focus.`,
          independent_of_network_or_ai: true,
        };
      }
    }
  }

  // 4. Strict Focus blocks anything not explicitly in allowlist
  if (params.active_focus.mode === 'strict') {
    return {
      allowed: false,
      action: 'block_focus_strict',
      matched_rule_id: null,
      reason: 'Strict Focus allows only explicitly approved educational domains.',
      independent_of_network_or_ai: true,
    };
  }

  // 5. Standard custom_block checks during active focus
  const focusBlockMatch = activeRules.find(r => {
    if (r.rule_scope !== 'custom_block') return false;
    if (r.pattern_or_domain.includes('/')) {
      return lowerUrl.includes(r.pattern_or_domain.toLowerCase());
    }
    return hostMatchesPattern(host, r.pattern_or_domain);
  });

  if (focusBlockMatch) {
    return {
      allowed: false,
      action: 'block_focus_distraction',
      matched_rule_id: focusBlockMatch.id,
      reason: `Held cleanly during active ${params.active_focus.mode} Focus session.`,
      independent_of_network_or_ai: true,
    };
  }

  return {
    allowed: true,
    action: 'allow',
    matched_rule_id: null,
    reason: 'Allowed under current Focus configuration.',
    independent_of_network_or_ai: true,
  };
}

/**
 * Initiates a user-configured Commitment Mode restriction-release timer (5/10/30/60m).
 * Keeps override factual and never disables emergency/OS administrative control.
 */
export function requestCommitmentOverride(
  session: FocusSessionState,
  nowUtc: Date,
  reasonNote: string | null
): FocusSessionState {
  const unlockMs = nowUtc.getTime() + session.commitment_delay_minutes * 60_000;
  return {
    ...session,
    status: session.commitment_delay_minutes === 0 ? 'ended_early' : 'override_pending',
    override_requested_at_utc: nowUtc.toISOString(),
    override_unlock_utc: new Date(unlockMs).toISOString(),
    actual_end_utc: session.commitment_delay_minutes === 0 ? nowUtc.toISOString() : null,
    early_end_reason: reasonNote?.trim() || null,
  };
}

export function completeCommitmentOverrideIfReady(
  session: FocusSessionState,
  nowUtc: Date
): { released: boolean; remaining_seconds: number; updated: FocusSessionState } {
  if (session.status !== 'override_pending' || !session.override_unlock_utc) {
    return { released: session.status !== 'active', remaining_seconds: 0, updated: session };
  }
  const remMs = Date.parse(session.override_unlock_utc) - nowUtc.getTime();
  if (remMs > 0) {
    return { released: false, remaining_seconds: Math.ceil(remMs / 1000), updated: session };
  }
  return {
    released: true,
    remaining_seconds: 0,
    updated: {
      ...session,
      status: 'ended_early',
      actual_end_utc: nowUtc.toISOString(),
    },
  };
}

/** Compiles deterministic Chromium MV3 & DNS domain rulesets for offline execution. */
export function compileLocalProtectionPayload(rules: readonly ProtectionRuleRecord[], platform: 'windows' | 'android'): {
  blocked_domains: string[];
  blocked_url_substrings: string[];
  allowlist_domains: string[];
  youtube_allow_playlists: string[];
} {
  const blockedDomains = new Set<string>();
  const blockedPaths = new Set<string>();
  const allowDomains = new Set<string>();
  const ytAllow = new Set<string>();

  for (const r of rules) {
    if (!r.is_enabled || (r.device_target !== 'all' && r.device_target !== platform)) continue;
    if (r.rule_scope === 'allowlist') allowDomains.add(normalizeDomain(r.pattern_or_domain));
    else if (r.rule_scope === 'youtube_playlist') ytAllow.add(r.pattern_or_domain.trim());
    else if (r.rule_scope === 'adult_list' || r.rule_scope === 'custom_block') {
      if (r.pattern_or_domain.includes('/')) blockedPaths.add(r.pattern_or_domain.trim().toLowerCase());
      else blockedDomains.add(normalizeDomain(r.pattern_or_domain));
    }
  }

  return {
    blocked_domains: [...blockedDomains].sort(),
    blocked_url_substrings: [...blockedPaths].sort(),
    allowlist_domains: [...allowDomains].sort(),
    youtube_allow_playlists: [...ytAllow].sort(),
  };
}
