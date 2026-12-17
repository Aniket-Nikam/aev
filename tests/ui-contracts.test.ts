import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDailyWorkspaceViewModel,
  buildMorningSelectionViewModel,
  buildReportSummaryViewModel,
} from '../packages/ui-contracts/src/index.ts';
import { CORE_DISCIPLINES } from '../packages/db/src/index.ts';

test('UI ViewModel presenters separate empty, missing-data, and ready states without final CSS lock-in', () => {
  const discs = CORE_DISCIPLINES.slice(0, 2).map(d => ({
    ...d,
    current_stage: 1 as const,
    is_core: true,
    focus_priority: 0,
    paused_until_ist: null,
    pause_reason: null,
    created_at_utc: '2026-12-17T00:00:00.000Z',
  }));
  const morning = buildMorningSelectionViewModel('2026-12-17', discs, new Map());
  assert.equal(morning.headline, 'What are you curious about today?');
  assert.equal(morning.cards.length, 2);

  const emptyWs = buildDailyWorkspaceViewModel(null, null);
  assert.equal(emptyWs.plan_state.kind, 'empty');
  assert.equal(emptyWs.attention_state.kind, 'empty');

  const emptyRep = buildReportSummaryViewModel(null, null);
  assert.equal(emptyRep.daily.kind, 'empty');
  assert.equal(emptyRep.weekly.kind, 'empty');
});
