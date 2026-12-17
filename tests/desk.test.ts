import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PursuitSqliteConnection, runMigrations, seedCurriculumFromJson } from '../packages/db/src/index.ts';
import { PursuitApplicationService } from '../packages/services/src/index.ts';
import { Desk } from '../packages/services/src/desk.ts';
test('Daily workspace persists real plans, curriculum and self reports independently of observation', () => {
  const c = new PursuitSqliteConnection(':memory:');
  runMigrations(c, 'docs/schema');
  seedCurriculumFromJson(c, 'docs/RESOURCE-LIBRARY.json');
  c.db.exec(
    "INSERT INTO devices(id,device_name,platform,hardware_model) VALUES ('desk','Local','windows','Test')",
  );
  const desk = new Desk(c, new PursuitApplicationService(c, 'desk'), 'desk');
  const now = new Date('2026-06-10T04:00:00Z');
  const snap = () => desk.snapshot(now);
  const act = (action: string, fields: Record<string, unknown>) =>
    desk.apply({ action, day: '2026-06-10', ...fields }, now);
  assert.equal(snap().resources.length, 127);
  for (const size of [12, 20, 50, 117]) {
    for (let i = snap().library.total_active_disciplines; i < size; i++)
      act('create', {
        name: 'Music ' + i,
        goal: 'Sight reading',
        family: 'physical_craft',
        level: 'beginner',
      });
    const start = performance.now();
    assert.equal(snap().library.visible_disciplines.length, size);
    console.log(size, 'snapshot ms', performance.now() - start);
  }
  const disc = snap().library.visible_disciplines.at(-1)!.discipline.id;
  act('topic', { disc, title: 'Scales', goal: 'Play by ear' });
  act('plan', { ids: [disc], minutes: 90, energy: 'high', reserved: 10 });
  const plan = snap().plan!;
  assert.equal(plan.available_minutes_input, 80);
  assert.ok(plan.net_study_minutes + plan.break_reserve_minutes <= 80);
  act('resource', {
    disc,
    title: 'Example lesson',
    author: 'Test',
    url: 'https://example.org/lessons/scales',
  });
  assert.equal(snap().resources.length, 128);
  act('task', { id: plan.tasks[0]!.id, complete: true });
  assert.equal(snap().done.length, 1);
  act('log', { disc, minutes: 15, practice: true });
  assert.equal(snap().week[6]!.rows[0]?.seconds, 900);
  assert.equal(snap().week[6]!.bucket.dedup_digital_seconds, 0);
  act('archive', { disc });
  assert.equal(snap().library.total_archived_disciplines, 1);
  act('restore', { disc });
  assert.equal(snap().library.total_archived_disciplines, 0);
  assert.throws(() => act('log', { disc, minutes: -1 }));
  c.close();
});
