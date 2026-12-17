import { computeDeduplicatedAttentionBucket, toDayIst, minutesUntil2230Ist } from '../../core/src/index.ts';
import type { ActivityEventRecord, GeneratedDailyPlan, AllocationFamily } from '../../core/src/types.ts';
import type { PursuitSqliteConnection } from '../../db/src/index.ts';
import type { PursuitApplicationService } from './pursuit-app-service.ts';

export class Desk {
  private db;
  private app;
  private device;
  constructor(conn: PursuitSqliteConnection, app: PursuitApplicationService, device: string) {
    this.db = conn.db;
    this.app = app;
    this.device = device;
  }
  snapshot(now = new Date()) {
    const day = toDayIst(now);
    const library = this.app.getLearnLibrarySnapshot('', true);
    const saved = this.db.prepare('SELECT original_plan_json FROM daily_plans WHERE day_ist=?').get(day);
    const plan: GeneratedDailyPlan | null = saved ? JSON.parse(String(saved.original_plan_json)) : null;
    const done = this.db
      .prepare("SELECT id FROM plan_tasks WHERE day_ist=? AND status='completed'")
      .all(day)
      .map((r) => String(r.id));
    const resources = this.db
      .prepare(
        'SELECT DISTINCT a.discipline_id,r.title,r.canonical_url,r.verification_status,r.recommended_sequence FROM resources r JOIN resource_associations a ON a.resource_id=r.id ORDER BY recommended_sequence',
      )
      .all() as {
      discipline_id: string;
      title: string;
      canonical_url: string;
      verification_status: string;
    }[];
    const devices = new Map(
      this.db
        .prepare("SELECT id,platform FROM devices WHERE platform IN ('windows','android')")
        .all()
        .map((r) => [String(r.id), r.platform as 'windows' | 'android']),
    );
    const sessions = this.db.prepare(
      'SELECT discipline_id,is_active_practice,sum(duration_seconds) seconds FROM study_sessions WHERE day_ist=? AND ended_at_utc IS NOT NULL GROUP BY 1,2',
    );
    const events = this.db.prepare(
      'SELECT device_id,day_ist,event_type,start_utc,end_utc,duration_seconds FROM activity_events_raw WHERE day_ist=?',
    );
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = toDayIst(new Date(now.getTime() - (6 - i) * 86400000));
      const rows = sessions.all(date) as {
        discipline_id: string;
        is_active_practice: number;
        seconds: number;
      }[];
      const obs = events.all(date) as unknown as ActivityEventRecord[];
      const bucket = computeDeduplicatedAttentionBucket({
        day_ist: date,
        events: obs,
        devicePlatforms: devices,
        offlineSessions: [],
        commitments: [],
        syncCompletenessStatus: 'partial',
      });
      return { date, rows, bucket };
    });
    return {
      day,
      library,
      resources,
      plan,
      done,
      week,
      remaining: minutesUntil2230Ist(now),
      due: this.app.repo.listDueRecallItemsFromDb(day).length,
    };
  }
  apply(b: Record<string, unknown>, now = new Date()) {
    const day = toDayIst(now),
      stamp = now.toISOString(),
      id = crypto.randomUUID();
    function str(v: unknown, max = 160) {
      if (typeof v !== 'string' || !v.trim() || v.length > max) throw Error();
      return v.trim();
    }
    function num(v: unknown, max = 1440) {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > max) throw Error();
      return v;
    }
    const active = this.app.repo.listDisciplines(false);
    const disc = active.find((d) => d.id === b.disc);
    if (b.day !== day) throw Error();
    switch (b.action) {
      case 'create': {
        const family = str(b.family);
        if (!['technical_lab', 'physical_craft', 'textual_dialectical', 'design_business'].includes(family))
          throw Error();
        return this.app.createDiscipline({
          name: str(b.name),
          description: str(b.goal, 500),
          declared_experience: str(b.level),
          allocation_family: family as AllocationFamily,
          nowUtc: now,
        }).id;
      }
      case 'restore':
        this.app.repo.restoreDiscipline(str(b.disc), stamp);
        return;
      case 'plan': {
        const ids = active.filter((d) => Array.isArray(b.ids) && b.ids.includes(d.id)).map((d) => d.id);
        const reserved = num(b.reserved),
          minutes = Math.min(num(b.minutes), minutesUntil2230Ist(now)) - reserved;
        if (
          !ids.length ||
          minutes < (b.energy === 'low' ? 45 : 30) * ids.length ||
          !(b.energy === 'moderate' || b.energy === 'low' || b.energy === 'high')
        )
          throw Error();
        this.app.generateAndPersistDailyPlan({
          day_ist: day,
          selected_discipline_ids: ids,
          available_minutes: minutes,
          energy_level: b.energy,
          commitments: reserved
            ? [
                {
                  id,
                  day_ist: day,
                  title: 'Reserved time',
                  commitment_type: 'personal_obligation',
                  start_time_ist: '',
                  end_time_ist: '',
                  duration_minutes: reserved,
                  weekdays: null,
                  is_active: true,
                },
              ]
            : [],
          now_utc: now,
        });
        return;
      }
      case 'task': {
        const complete = b.complete === true;
        this.db
          .prepare(
            'UPDATE plan_tasks SET status=?,completion_fraction=?,updated_at_utc=? WHERE day_ist=? AND id=?',
          )
          .run(complete ? 'completed' : 'pending', Number(complete), stamp, day, str(b.id, 512));
        return;
      }
    }
    if (!disc) throw Error();
    switch (b.action) {
      case 'archive':
        this.app.repo.archiveDiscipline(disc.id, stamp);
        return;
      case 'topic': {
        const topics = this.app.repo.listTopicsForDiscipline(disc.id);
        if (b.parent && !topics.some((t) => t.id === b.parent)) throw Error();
        this.app.addTopicWithCycleCheck({
          id,
          slug: id,
          discipline_id: disc.id,
          title: str(b.title),
          description: str(b.goal, 500),
          parent_topic_id: b.parent ? str(b.parent) : null,
          stage_index: 1,
          sort_order: topics.length,
          declared_experience: null,
          desired_proficiency: null,
          status: 'active',
          archived_at_utc: null,
          origin_device_id: this.device,
          created_at_utc: stamp,
          updated_at_utc: stamp,
        });
        return;
      }
      case 'resource': {
        const url = str(b.url, 2048);
        if (
          !/^https:\/\//i.test(url) ||
          !this.app.addManualResourceByUrl({
            disciplineId: disc.id,
            title: str(b.title),
            educatorOrInstitution: str(b.author),
            canonicalUrl: url,
            subjectSubtopic: disc.name,
            nowUtc: now,
          }).ok
        )
          throw Error();
        return;
      }
      case 'log': {
        const minutes = num(b.minutes);
        const start = new Date(+now - minutes * 60000);
        if (!minutes || toDayIst(start) !== day) throw Error();
        this.app.recordOfflineStudySession({
          id,
          day_ist: day,
          discipline_id: disc.id,
          plan_task_id: null,
          device_id: this.device,
          session_source: 'manual_log',
          is_active_practice: b.practice === true,
          started_at_utc: start.toISOString(),
          ended_at_utc: stamp,
          duration_seconds: minutes * 60,
          is_self_reported: true,
          last_heartbeat_utc: null,
        });
        return;
      }
      default:
        throw Error();
    }
  }
}
