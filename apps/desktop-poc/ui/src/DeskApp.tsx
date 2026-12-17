import { useEffect, useState, useRef } from 'react';
import type { Desk } from '../../../../packages/services/src/desk.ts';
import { brand, Icon, Landscape } from './parts';
import './desk.css';
type Data = ReturnType<Desk['snapshot']>;
const pages = ['Today', 'Library', 'Attention', 'Insights'] as const;
type Page = (typeof pages)[number];
const duration = (s: number) => (s < 60 ? s + 's' : Math.floor(s / 60) + ' min');
let token = '';
async function api(body?: object) {
  const response = await fetch('/api/desk', {
    method: body ? 'POST' : 'GET',
    headers: token ? { 'x-pursuit-token': token } : { 'x-preview': 'local' },
    body: body ? JSON.stringify(body) : null,
  });
  if (!response.ok) throw Error();
  return response.json();
}
function Review({ data, attention }: { data: Data; attention: boolean }) {
  const [index, choose] = useState(6);
  const series = data.week.map(({ date, rows, bucket: b }) => {
    const values = attention
      ? [b.laptop_only_seconds, b.phone_only_seconds, b.concurrent_ambiguous_seconds]
      : [0, 1].map((p) => rows.filter((r) => r.is_active_practice === p).reduce((a, r) => a + r.seconds, 0));
    return { date, values, total: values.reduce((a, n) => a + n, 0), rows };
  });
  const current = series[index]!,
    max = Math.max(60, ...series.map((r) => r.total));
  const labels = attention ? ['Laptop only', 'Phone only', 'Concurrent'] : ['Study', 'Practice'];
  return (
    <>
      <h2>Last seven days</h2>
      <p>
        {attention
          ? 'Device activity · Overlapping intervals count once. Collectors are paused and phone sync is unavailable.'
          : 'Logged sessions · Self-reported time, including practice. Missing entries stay blank.'}
      </p>
      <div className="chart">
        {series.map(({ date, values, total }, i) => (
          <button
            key={date}
            aria-pressed={index === i}
            title={date + ' · ' + (total ? duration(total) : 'No records')}
            onClick={() => choose(i)}
          >
            {total ? duration(total) : '—'}
            <div className="bar">
              {values.map((v, j) => (
                <i key={j} className={'c' + j} style={{ height: (100 * v) / max + '%' }} />
              ))}
            </div>
            {date.slice(8)}
          </button>
        ))}
      </div>
      <h3>
        {current.date} · {current.total ? duration(current.total) : 'No records'}
      </h3>
      <div className="row legend">
        {labels.map((l, j) => (
          <span key={l}>
            <i className={'key c' + j} />
            {l} {current.total ? duration(current.values[j]!) : '—'}
          </span>
        ))}
      </div>
      {attention ? (
        <p>Coverage is partial. Unobserved time cannot be classified as rest or distraction.</p>
      ) : (
        current.rows.map((r, i) => (
          <div className="line" key={i}>
            {
              data.library.visible_disciplines.find((d) => d.discipline.id === r.discipline_id)?.discipline
                .name
            }{' '}
            · {labels[r.is_active_practice]} <b>{duration(r.seconds)}</b>
          </div>
        ))
      )}
    </>
  );
}
export default function DeskApp() {
  const [data, set] = useState<Data>(),
    [page, go] = useState<Page>('Today'),
    [query, search] = useState(''),
    [selected, pick] = useState<string[]>([]),
    [focus, open] = useState(''),
    [modal, show] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [archive, toggle] = useState(false);
  const [dark, theme] = useState(() =>
    localStorage.theme ? localStorage.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  async function load() {
    try {
      set(await api());
      fail('');
    } catch {
      fail('Local service unavailable. Reopen the workspace or retry.');
    }
  }
  useEffect(() => {
    document.title = brand.name + ' · ' + brand.tagline;
    const w = window.chrome?.webview;
    if (!w) {
      void load();
      return;
    }
    const ready = (e: { data: unknown }) => {
      const msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (msg?.type === 'host_handshake') {
        token = msg.apiToken;
        void load();
      }
    };
    w.addEventListener('message', ready);
    w.postMessage(JSON.stringify({ type: 'ui_ready' }));
    return () => w.removeEventListener('message', ready);
  }, []);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  async function save(action: string, body: object) {
    if (busy) return;
    wait(true);
    fail('');
    try {
      const result = await api({ day: data?.day, action, disc: focus, ...body });
      show('');
      if (action === 'plan') window.scrollTo(0, 0);
      if (result.created) {
        open(result.created);
        toggle(false);
        search('');
      }
      if (action === 'archive' || action === 'restore') {
        open('');
        pick(selected.filter((id) => id !== focus));
      }
      await load();
    } catch {
      fail('Could not save. Check the values and try again. Refresh if the day changed.');
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    const timer = setInterval(() => {
      if (
        data &&
        new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date()) !== data.day
      ) {
        show('');
        pick([]);
        void load();
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [data]);
  if (!data)
    return (
      <main role="status">
        {error || 'Opening your workspace…'}
        {error && <button onClick={load}>Retry</button>}
      </main>
    );
  const { day, plan, done, library, resources } = data;
  const all = library.visible_disciplines,
    active = all.filter((x) => x.discipline.status !== 'archived');
  const detail = all.find((x) => x.discipline.id === focus);
  const required = plan?.tasks.filter((t) => t.tier !== 'stretch') ?? [];
  const count = required.filter((t) => done.includes(t.id)).length;
  const today = page === 'Today';
  const matches = all.filter(
    ({ discipline: d, topics }) =>
      (d.status === 'archived') === (!today && archive) &&
      [d.name, ...topics.map((t) => t.title)].some((v) =>
        v.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  const log = () => {
    fail('');
    show('Log activity');
  };
  const nav = (p: Page, id = '') => {
    go(p);
    search('');
    open(id);
    toggle(false);
    fail('');
    window.scrollTo(0, 0);
  };
  const list = (
    <>
      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          aria-label="Search disciplines"
          placeholder="Search disciplines or topics"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="list">
        {matches.map(({ discipline: d, topics }) => {
          const on = selected.includes(d.id);
          return (
            <button
              className="line"
              key={d.id}
              aria-pressed={today ? on : undefined}
              onClick={() =>
                today ? pick(on ? selected.filter((x) => x !== d.id) : [...selected, d.id]) : open(d.id)
              }
            >
              <span className={'monogram ' + d.allocation_family}>
                {d.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join('')
                  .toUpperCase()}
              </span>
              <strong>{d.name}</strong>
              {!today && (
                <small>
                  {topics.length} topics · {resources.filter((r) => r.discipline_id === d.id).length}{' '}
                  resources
                </small>
              )}
              {today ? <span className="box">{on && <Icon name="check" />}</span> : <Icon name="arrow" />}
            </button>
          );
        })}
        {!matches.length && (
          <p>
            {query
              ? 'No matches. Try another search.'
              : archive
                ? 'No archived disciplines.'
                : 'Add a discipline in Library to get started.'}
          </p>
        )}
      </div>
    </>
  );
  const message = error && <p role="alert">{error}</p>;
  const links = resources.filter((r) => r.discipline_id === focus);
  function tree(parent: string | null): React.ReactNode {
    return detail?.topics
      .filter((t) => t.parent_topic_id === parent)
      .map((t) => (
        <div className="branch" key={t.id}>
          <strong>{t.title}</strong>
          <p>{t.description}</p>
          {tree(t.id)}
        </div>
      ));
  }
  const date = new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Kolkata',
  });
  return (
    <div className={dark ? 'shell dark' : 'shell'}>
      <aside>
        <div className="logo">
          <Icon name="logo" />
          {brand.wordmark}
        </div>
        <nav>
          {pages.map((p) => (
            <button key={p} onClick={() => nav(p)} aria-current={page === p ? 'page' : undefined}>
              <Icon name={p} />
              {p}
            </button>
          ))}
        </nav>
        <footer>
          <button
            onClick={() => {
              localStorage.theme = dark ? 'light' : 'dark';
              theme(!dark);
            }}
            aria-label="Switch appearance"
          >
            <Icon name={dark ? 'Today' : 'moon'} />
            <span>{dark ? 'Light' : 'Dark'} mode</span>
          </button>
          <small>
            {token ? 'Local workspace' : 'Temporary preview'}
            <br />
            Monitoring off
          </small>
        </footer>
      </aside>
      <main>
        <header>
          <div>
            <small>{date} · IST</small>
            <h1>{page}</h1>
          </div>
          {page === 'Library' ? (
            <button className="primary" onClick={() => show('Add discipline')}>
              <Icon name="add" />
              Add discipline
            </button>
          ) : (
            <button className="outline" onClick={log}>
              <Icon name="add" />
              Log activity
            </button>
          )}
        </header>
        {!modal && message}
        {today ? (
          <>
            <section className="hero">
              <Landscape />
              <div>
                <b>{plan ? 'DAILY PLAN' : '09:00  /  MORNING CHECK-IN'}</b>
                <h2>{plan ? 'Your learning plan' : 'What draws you in today?'}</h2>
                <span>
                  {plan
                    ? count +
                      ' of ' +
                      required.length +
                      ' core tasks complete · ' +
                      plan.net_study_minutes +
                      ' min budget'
                    : 'Choose what to explore. Leave room for breaks.'}
                </span>
              </div>
            </section>
            {!plan ? (
              <div className="split">
                <section>
                  <div className="row">
                    <h2>Disciplines</h2>
                    <small>{selected.length} selected</small>
                  </div>
                  {list}
                </section>
                <form
                  className="panel"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const minutes = Number(f.get('minutes')),
                      reserved = Number(f.get('reserved'));
                    if (minutes - reserved < selected.length * (f.get('energy') === 'low' ? 45 : 30))
                      return fail('Allow 30 free minutes per discipline, or 45 minutes at low energy.');
                    void save('plan', { ids: selected, minutes, reserved, energy: f.get('energy') });
                  }}
                >
                  <h2>Time & energy</h2>
                  <label>
                    Available time (min)
                    <input
                      required
                      type="number"
                      name="minutes"
                      min="30"
                      max={data.remaining}
                      defaultValue={Math.min(data.remaining, 90)}
                    />
                  </label>
                  <label>
                    Reserved for commitments (min)
                    <input type="number" name="reserved" min="0" defaultValue="0" />
                  </label>
                  <label>
                    Energy
                    <select name="energy" defaultValue="moderate">
                      <option value="low">Low</option>
                      <option value="moderate">Moderate</option>
                      <option value="high">High</option>
                    </select>
                  </label>
                  <button disabled={!selected.length || busy || data.remaining < 30} className="primary">
                    Create plan <Icon name="arrow" />
                  </button>
                  <small>
                    {data.remaining < 30
                      ? 'Planning closes at 22:30 IST.'
                      : 'One plan per day · 22:30 IST cutoff'}
                  </small>
                </form>
              </div>
            ) : (
              <>
                <h2>Objectives</h2>
                <progress aria-label="Core tasks completed" value={count} max={required.length || 1} />
                {plan.tasks.map((t) => (
                  <button
                    disabled={busy}
                    key={t.id}
                    className="line"
                    aria-pressed={done.includes(t.id)}
                    onClick={() => save('task', { id: t.id, complete: !done.includes(t.id) })}
                  >
                    <span className="box">{done.includes(t.id) && <Icon name="check" />}</span>
                    <strong>{t.title}</strong>
                    <small>{t.estimated_minutes} min</small>
                  </button>
                ))}
                <h2>Study materials</h2>
                {plan.selected_discipline_ids.map((id) => (
                  <button key={id} className="line" onClick={() => nav('Library', id)}>
                    {all.find((x) => x.discipline.id === id)?.discipline.name}
                    <Icon name="arrow" />
                  </button>
                ))}
                <p>{data.due} recall items due · Review and evening journal unavailable in this build.</p>
              </>
            )}
          </>
        ) : page === 'Library' ? (
          detail ? (
            <>
              <button onClick={() => open('')}>← All disciplines</button>
              <h2>{detail.discipline.name}</h2>
              <p>{detail.discipline.description}</p>
              <div className="row">
                {detail.discipline.status !== 'archived' ? (
                  <>
                    <button className="outline" onClick={() => show('Add topic')}>
                      Add topic
                    </button>
                    <button className="outline" onClick={() => show('Add resource')}>
                      Add resource
                    </button>
                    <button onClick={() => save('archive', {})}>Archive</button>
                  </>
                ) : (
                  <button className="primary" onClick={() => save('restore', {})}>
                    Restore
                  </button>
                )}
              </div>
              <h3>Topics</h3>
              {detail.topics.length ? tree(null) : <p>No topics yet. AI proposals are unavailable.</p>}
              <h3>Resources · {links.length}</h3>
              {links
                .filter((r) => /^https?:\/\//i.test(r.canonical_url))
                .map((r) => (
                  <a
                    key={r.canonical_url}
                    className="line"
                    href={r.canonical_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {r.title}
                    {r.verification_status !== 'verified_live' ? ' (unverified)' : ''} ↗
                  </a>
                ))}
            </>
          ) : (
            <>
              <div className="row tabs">
                {[false, true].map((a) => (
                  <button key={String(a)} aria-pressed={archive === a} onClick={() => toggle(a)}>
                    {a ? 'Archived · ' + library.total_archived_disciplines : 'Active · ' + active.length}
                  </button>
                ))}
              </div>
              {list}
            </>
          )
        ) : (
          <Review key={page} data={data} attention={page === 'Attention'} />
        )}
      </main>
      <dialog
        ref={dialog}
        onCancel={() => {
          show('');
          fail('');
        }}
        aria-label={modal}
      >
        {modal && (
          <form
            key={modal}
            onSubmit={(e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget));
              if (modal === 'Log activity')
                void save('log', { ...f, minutes: Number(f.minutes), practice: !!f.practice });
              else
                void save(
                  modal === 'Add topic' ? 'topic' : modal === 'Add resource' ? 'resource' : 'create',
                  f,
                );
            }}
          >
            <div className="row">
              <h2>{modal}</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => {
                  show('');
                  fail('');
                }}
              >
                <Icon name="close" />
              </button>
            </div>
            {modal === 'Log activity' ? (
              <>
                <label>
                  Discipline
                  <select name="disc" required defaultValue={focus || selected[0]}>
                    {active.map(({ discipline: d }) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Minutes ending now
                  <input type="number" name="minutes" min="1" max="1440" required />
                </label>
                <label>
                  <input type="checkbox" name="practice" /> Active practice
                </label>
                <small>Self-reported · Today only</small>
              </>
            ) : (
              <>
                <label>
                  Name
                  <input name={modal === 'Add discipline' ? 'name' : 'title'} maxLength={160} required />
                </label>
                {modal === 'Add resource' ? (
                  <>
                    <label>
                      Educator
                      <input required name="author" />
                    </label>
                    <label>
                      HTTPS link
                      <input type="url" required name="url" />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      Learning objective
                      <input required name="goal" maxLength={500} />
                    </label>
                    {modal === 'Add topic' ? (
                      <label>
                        Parent topic
                        <select name="parent">
                          <option value="">Top level</option>
                          {detail?.topics.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <>
                        <label>
                          Experience
                          <select name="level">
                            <option>beginner</option>
                            <option>intermediate</option>
                            <option>advanced</option>
                          </select>
                        </label>
                        <label>
                          Practice style
                          <select name="family">
                            <option value="technical_lab">Technical lab</option>
                            <option value="physical_craft">Physical craft</option>
                            <option value="design_business">Design & business</option>
                            <option value="textual_dialectical">Reading & discussion</option>
                          </select>
                        </label>
                      </>
                    )}
                  </>
                )}
              </>
            )}
            {message}
            <button disabled={busy} className="primary">
              Save
            </button>
          </form>
        )}
      </dialog>
    </div>
  );
}
