import { useState } from 'preact/hooks';
import type { Action, Condition, Config, Field, Film, Op, Rule, Trigger } from '../shared/types.ts';
import { ATTRS, THEATERS } from '../shared/config.ts';
import { attrsOf, isSeen, listsOf, matches, onWatchlist, type Ctx, type Evaluated } from '../shared/rules.ts';
import { canGo } from '../shared/when.ts';
import type { Update } from './main.tsx';

type Kind = 'flag' | 'pick' | 'text' | 'number';
const FIELDS: Record<Field, [string, Kind]> = {
  watchlist: ['On my watchlist', 'flag'], seen: ['I have seen it', 'flag'], list: ['On list', 'pick'],
  myRating: ['My rating (of 5)', 'number'], lbRating: ['Letterboxd average (of 5)', 'number'], rating: ['TMDB rating (of 10)', 'number'], attr: ['Attribute', 'pick'],
  director: ['Director', 'text'], title: ['Title', 'text'], year: ['Year', 'number'], runtime: ['Minutes long', 'number'],
  theater: ['Theater', 'pick'], wide: ['Wide release', 'flag'], new: ['Newly added', 'flag'], workHours: ['During work hours', 'flag'], score: ['My score', 'number'], any: ['Every film', 'flag'],
};
const OPS: Record<Kind, [Op, string][]> = {
  flag: [['is', 'yes'], ['not', 'no']], pick: [['is', 'is'], ['not', 'is not']],
  text: [['is', 'contains'], ['not', 'does not contain']], number: [['gte', 'at least'], ['lte', 'at most'], ['is', 'exactly']],
};
const TRIGGERS: Record<Trigger, string> = { film: 'Tickets first go on sale for a film', special: 'A Q&A, guest or special format goes on sale', screening: 'More showtimes go on sale' };
const opText = (c: Condition) => OPS[FIELDS[c.field][1]].find(([o]) => o === c.op)?.[1] ?? '';
function describe(r: Rule): string {
  const parts = r.conditions.map((c) => {
    const [label, kind] = FIELDS[c.field];
    if (kind === 'flag') return c.op === 'not' ? `not “${label.toLowerCase()}”` : label.toLowerCase();
    const v = c.field === 'theater' ? THEATERS.find((t) => t.id === c.value)?.name : c.value;
    return `${label.toLowerCase()} ${opText(c)} ${v ?? '…'}`;
  });
  return parts.join(r.match === 'any' ? ' or ' : ' and ') || 'No conditions yet';
}

const fold = (s: unknown) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
export const points = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** One thing a rule can be about, offered as a single tap. */
interface Topic { label: string; group: string; c: Condition }
const topic = (group: string, label: string, field: Field, value: Condition['value'] = null, op: Op = 'is'): Topic => ({ group, label, c: { field, op, value } });

const topics = (config: Config): Topic[] => [
  topic('Lists', 'On my watchlist', 'watchlist'),
  topic('Mine', 'Seen it', 'seen'),
  topic('Mine', 'Not seen', 'seen', null, 'not'),
  topic('Mine', 'I rated it 4+', 'myRating', 4, 'gte'),
  topic('Mine', 'I rated it 2.5 or less', 'myRating', 2.5, 'lte'),
  ...config.lists.map((l) => topic('Lists', l.label, 'list', l.label)),
  ...ATTRS.map((a) => topic('Format and events', a, 'attr', a)),
  topic('Letterboxd average', '4+', 'lbRating', 4, 'gte'),
  topic('Letterboxd average', '3.5+', 'lbRating', 3.5, 'gte'),
  topic('Letterboxd average', '3 or less', 'lbRating', 3, 'lte'),
  ...THEATERS.map((t) => topic('Theater', t.short, 'theater', t.id)),
  topic('Other', 'Newly added', 'new'),
  topic('Other', 'Wide release', 'wide'),
  topic('Other', 'During work hours', 'workHours'),
  topic('Other', '90 min or less', 'runtime', 90, 'lte'),
  topic('Other', '150 min or more', 'runtime', 150, 'gte'),
  topic('Other', '1970 or earlier', 'year', 1970, 'lte'),
];
/** A topic's label has to make sense away from its heading. */
const nameOf = (t: Topic) => (t.group === 'Letterboxd average' ? `Letterboxd ${t.label}` : t.label);
const directorsOf = (f: Film) => (f.director ?? '').split(/,\s*|\s+&\s+|\s+and\s+/).map((d) => d.trim()).filter(Boolean);
const byDirector = (d: string) => topic('Director', d, 'director', d);

type Type = Action['type'];
const isFor = (r: Rule, t: Topic, type: Type) => {
  const c = r.conditions[0];
  return r.action.type === type && r.conditions.length === 1 && c!.field === t.c.field && c!.op === t.c.op && fold(c!.value) === fold(t.c.value);
};
/** Leaves a plain panel, not a broken-picture icon. */
export const noImage = (ev: Event) => { (ev.currentTarget as HTMLElement).style.visibility = 'hidden'; };

const newRule = (t: Topic, action: Action): Rule => ({ id: crypto.randomUUID(), name: nameOf(t), enabled: true, match: 'all', conditions: [t.c], action });
const change = (c: Config, id: string, x: Partial<Rule>): Config => ({ ...c, rules: c.rules.map((r) => (r.id === id ? { ...r, ...x } : r)) });
const drop = (c: Config, id: string): Config => ({ ...c, rules: c.rules.filter((r) => r.id !== id) });
/** A rule that is switched off counts as 0. */
const worth = (r: Rule) => (r.enabled && r.action.type === 'score' ? r.action.points : 0);

function Stepper({ value, name, onChange }: { value: number; name: string; onChange: (n: number) => void }) {
  return <span class="stepper" role="group" aria-label={`Points for ${name}`}>
    <button type="button" aria-label="Take away a point" onClick={() => onChange(value - 1)}>−</button>
    <b class={value > 0 ? 'up' : value < 0 ? 'down' : ''} aria-live="polite">{points(value)}</b>
    <button type="button" aria-label="Add a point" onClick={() => onChange(value + 1)}>+</button>
  </span>;
}

/** On a film's page: points for each thing that is true of it. Changes apply to every film. */
export function FilmPoints({ film, ctx, update }: { film: Film; ctx: Ctx; update: Update }) {
  const { me, config } = ctx, lists = listsOf(film, me), attrs = attrsOf(film, null), known = topics(config);
  const mine = [
    ...known.filter((t) => (t.c.field === 'watchlist' && onWatchlist(film, me)) || (t.c.field === 'seen' && isSeen(film, me) === (t.c.op === 'is'))),
    ...directorsOf(film).map(byDirector),
    ...known.filter((t) => t.c.field === 'list' && lists.includes(String(t.c.value))),
    ...attrs.map((a) => topic('Format and events', a, 'attr', a)),
    ...known.filter((t) => t.c.field === 'theater' && film.sources.some((s) => s.theater === t.c.value)),
  ];
  return <div class="points">
    <p class="muted">These points count for every film they fit, not just this one.</p>
    {mine.map((t) => {
      const r = config.rules.find((x) => isFor(x, t, 'score'));
      return <div key={nameOf(t)} class="item"><div><b>{nameOf(t)}</b>{t.group === 'Director' && <span class="muted">Director</span>}</div>
        <Stepper name={nameOf(t)} value={r ? worth(r) : 0} onChange={(n) => update((c) => {
          const old = c.rules.find((x) => isFor(x, t, 'score'));
          return !old ? { ...c, rules: [...c.rules, newRule(t, { type: 'score', points: n })] }
            : n ? change(c, old.id, { enabled: true, action: { type: 'score', points: n } }) : drop(c, old.id);
        })} /></div>;
    })}
  </div>;
}

/** Everything not used yet, as chips. Typing narrows it and finds directors. */
function Picker({ type, config, films, onPick, placeholder }: { type: Type; config: Config; films: Evaluated[]; onPick: (t: Topic) => void; placeholder: string }) {
  const [text, setText] = useState('');
  const q = fold(text);
  const free = (t: Topic) => !config.rules.some((r) => isFor(r, t, type));
  const names = q.length > 1 ? [...new Set(films.flatMap((e) => directorsOf(e.film)))].filter((d) => fold(d).includes(q)).sort().slice(0, 8) : [];
  const list = [
    ...topics(config).filter((t) => !q || fold(`${t.group} ${nameOf(t)}`).includes(q)),
    ...names.map(byDirector),
    ...(q.length > 1 ? [
      ...(names.some((d) => fold(d) === q) ? [] : [{ ...topic('Anything with', text.trim(), 'director', text.trim()), label: `Director “${text.trim()}”` }]),
      { ...topic('Anything with', text.trim(), 'title', text.trim()), label: `Title “${text.trim()}”` }] : []),
  ].filter(free);
  return <div class="picker">
    <input type="search" value={text} placeholder={placeholder} aria-label={placeholder} onInput={(e) => setText(e.currentTarget.value)} />
    {[...new Set(list.map((t) => t.group))].map((g) => <div key={g}>
      <h3>{g}</h3>
      <div class="chips">{list.filter((t) => t.group === g).map((t) =>
        <button key={t.label} type="button" onClick={() => { onPick(t); setText(''); }}>{t.label}</button>)}</div>
    </div>)}
  </div>;
}

/** "Anything scoring at least …": one rule behind a menu. */
function ByScore({ type, config, count, update }: { type: 'alert' | 'hide'; config: Config; count: (r: Rule) => number; update: Update }) {
  const op = type === 'alert' ? 'gte' : 'lte';
  const rule = config.rules.find((r) => isScoreRule(r, type));
  const now = rule?.enabled ? Number(rule.conditions[0]!.value) : null;
  const steps = type === 'alert' ? [1, 2, 3, 4, 5, 6, 8, 10] : [-1, -2, -3, -4, -5];
  const text = (n: number) => `${points(n)} or ${type === 'alert' ? 'more' : 'less'}`;
  return <div class="item"><div><b>{type === 'alert' ? 'Any film scoring' : 'Films scoring'}</b>
    {now !== null && <span class="muted">{films(count(rule!))} now</span>}</div>
    <select aria-label={type === 'alert' ? 'Notify me by score' : 'Hide by score'} value={now === null ? '' : String(now)} onChange={(e) => {
      const v = e.currentTarget.value;
      update((c) => {
        const rest = c.rules.filter((r) => !isScoreRule(r, type));
        if (!v) return { ...c, rules: rest };
        return { ...c, rules: [...rest, { id: `${type}-score`, name: `Scores ${text(+v)}`, enabled: true, match: 'all', conditions: [{ field: 'score', op, value: +v }], action: type === 'alert' ? { type, on: ['film', 'special'] } : { type } }] };
      });
    }}>
      <option value="">Off</option>
      {[...new Set([...steps, ...(now === null ? [] : [now])])].map((n) => <option key={n} value={n}>{text(n)}</option>)}
    </select></div>;
}
const EVERY: Rule = { id: 'alert-every', name: 'Every new film', enabled: true, match: 'all', conditions: [{ field: 'any', op: 'is', value: null }], action: { type: 'alert', on: ['film'] } };
const isScoreRule = (r: Rule, type: Type) => r.id === `${type}-score`;
const films = (n: number) => `${n} film${n === 1 ? '' : 's'}`;

export const hideFilm = (c: Config, f: Film): Config =>
  ({ ...c, hiddenFilms: [...c.hiddenFilms.filter((k) => k !== f.key), f.key], hiddenTitles: { ...c.hiddenTitles, [f.key]: f.title } });
export const unhideFilm = (c: Config, key: string): Config =>
  ({ ...c, hiddenFilms: c.hiddenFilms.filter((k) => k !== key), hiddenTitles: Object.fromEntries(Object.entries(c.hiddenTitles).filter(([k]) => k !== key)) });

export function Rules({ config, update, films: all, ctx }: { config: Config; update: Update; films: Evaluated[]; ctx: Ctx }) {
  const [editing, setEditing] = useState<{ rule: Rule; y: number } | null>(null);
  const [adding, setAdding] = useState<Type | null>('score');
  const count = (r: Rule) => all.filter(({ film, screenings }) =>
    screenings.length ? screenings.some((x) => matches(r, film, x.s, ctx)) : matches(r, film, null, ctx)).length;
  const edit = (rule: Rule) => { setEditing({ rule, y: scrollY }); scrollTo(0, 0); };
  const done = () => { const y = editing!.y; setEditing(null); requestAnimationFrame(() => scrollTo(0, y)); };

  if (editing) return <RuleEditor rule={editing.rule} config={config} count={count}
    isNew={!config.rules.some((r) => r.id === editing.rule.id)} onCancel={done}
    onDelete={() => { update((c) => drop(c, editing.rule.id)); done(); }}
    onSave={(r) => { update((c) => (c.rules.some((x) => x.id === r.id) ? change(c, r.id, r) : { ...c, rules: [...c.rules, r] })); done(); }} />;

  const of = (type: Type) => config.rules.filter((r) => r.action.type === type && !isScoreRule(r, type) && r.id !== EVERY.id);
  const about = (r: Rule) => {
    const text = describe(r), simple = r.conditions.length === 1 && topics(config).some((t) => isFor(r, t, r.action.type) && nameOf(t) === r.name);
    const c = r.conditions[0];
    if (r.conditions.length === 1 && c!.op === 'is' && (c!.field === 'director' || c!.field === 'title') && r.name.includes(String(c!.value))) return `${FIELDS[c!.field][0]} · ${films(count(r))} now`;
    return [simple || fold(text) === fold(r.name) ? '' : text, `${films(count(r))} now`].filter(Boolean).join(' · ');
  };
  const custom = (action: Action) => <button class="link" onClick={() => edit({ id: crypto.randomUUID(), name: '', enabled: true, match: 'all', conditions: [{ field: 'watchlist', op: 'is', value: null }], action })}>Combine conditions, like 35mm at Metrograph</button>;
  const add = (type: Type, action: Action, placeholder: string) => adding === type
    ? <><Picker type={type} config={config} films={all} placeholder={placeholder} onPick={(t) => update((c) => ({ ...c, rules: [...c.rules, newRule(t, action)] }))} />{custom(action)}</>
    : <button class="add" onClick={() => setAdding(type)}>{type === 'score' ? 'Add points for something' : type === 'alert' ? 'Add an alert' : 'Hide something'}</button>;
  const row = (r: Rule) => <div key={r.id} class="item">
    <input type="checkbox" aria-label={`Use ${r.name}`} checked={r.enabled} onChange={(e) => { const enabled = e.currentTarget.checked; update((c) => change(c, r.id, { enabled })); }} />
    <button onClick={() => edit(r)}><b>{r.name}</b><span class="muted">{about(r)}</span></button>
    <button class="link x" aria-label={`Remove ${r.name}`} onClick={() => update((c) => drop(c, r.id))}>✕</button>
  </div>;
  const top = all.filter((e) => !e.hiddenBy && e.score !== 0 && e.screenings.some((x) => canGo(x.s))).sort((a, b) => b.score - a.score || a.film.title.localeCompare(b.film.title)).slice(0, 12);

  return (
    <main class="settings">
      <h1>Rules</h1>
      <section>
        <h2>Scoring</h2>
        <p class="muted">A film's points add up. Films are sorted by the total.</p>
        {of('score').map((r) => { const n = worth(r); return <div key={r.id} class={`item ${n ? '' : 'zero'}`}>
          <button onClick={() => edit(r)}><b>{r.name}</b><span class="muted">{about(r)}</span></button>
          {n === 0 && <button class="link" aria-label={`Remove ${r.name}`} onClick={() => update((c) => drop(c, r.id))}>Remove</button>}
          <Stepper value={n} name={r.name} onChange={(points) => update((c) => change(c, r.id, { enabled: true, action: { type: 'score', points } }))} />
        </div>; })}
        {top.length > 0 && <div class="top"><h3>Top films with these points</h3>
          <ol class="strip">{top.map((e) => <li key={e.film.key}>
            <span class="thumb">{e.film.poster && <img src={e.film.poster.replace('/w500/', '/w154/')} alt="" loading="lazy" onError={noImage} />}</span>
            <b>{points(e.score)}</b><span>{e.film.title}</span></li>)}</ol></div>}
        {add('score', { type: 'score', points: 1 }, 'Search, or type a director')}
      </section>

      <section>
        <h2>Alerts</h2>
        <p class="muted">Notify your phone when tickets go on sale, or a Q&A or special format is added, for:</p>
        <label class="item every"><input type="checkbox" checked={config.rules.some((r) => r.id === EVERY.id && r.enabled)} onChange={(e) => {
          const on = e.currentTarget.checked;
          update((c) => ({ ...c, rules: [...c.rules.filter((r) => r.id !== EVERY.id), ...(on ? [EVERY] : [])] }));
        }} /><div><b>Every new film</b><span class="muted">When its first tickets go on sale at a theater</span></div></label>
        <ByScore type="alert" config={config} count={count} update={update} />
        {of('alert').map(row)}
        {add('alert', { type: 'alert', on: ['film', 'special'] }, 'Search, or type a director')}
      </section>

      <section>
        <h2>Hide</h2>
        <p class="muted">Keep these out of Films and Times, and out of alerts.</p>
        <ByScore type="hide" config={config} count={count} update={update} />
        {of('hide').map(row)}
        {add('hide', { type: 'hide' }, 'Search, or type a director or title')}
        {config.hiddenFilms.length > 0 && <details><summary>{films(config.hiddenFilms.length)} hidden forever</summary>
          {[...config.hiddenFilms].reverse().map((k) => { const name = config.hiddenTitles[k] ?? all.find((e) => e.film.key === k)?.film.title ?? k; return <div key={k} class="item">
            <div><b>{name}</b></div><button class="link" aria-label={`Unhide ${name}`} onClick={() => update((c) => unhideFilm(c, k))}>Unhide</button></div>; })}</details>}
        <p class="muted">To hide one film for good, open it and tap Hide forever.</p>
        <h3>Showtimes during work hours</h3>
        <p class="muted">Monday to Friday, 9am to 5pm, except stock market holidays.</p>
        <div class="seg">{(['show', 'dim', 'hide'] as const).map((m) =>
          <button key={m} aria-pressed={config.workHours === m} onClick={() => update((c) => ({ ...c, workHours: m }))}>{m[0]!.toUpperCase() + m.slice(1)}</button>)}</div>
      </section>
    </main>
  );
}

function RuleEditor({ rule, config, count, isNew, onSave, onCancel, onDelete }: {
  rule: Rule; config: Config; count: (r: Rule) => number; isNew: boolean;
  onSave: (r: Rule) => void; onCancel: () => void; onDelete: () => void;
}) {
  const [r, setR] = useState(rule);
  const setC = (i: number, x: Partial<Condition>) => setR({ ...r, conditions: r.conditions.map((c, j) => (j === i ? { ...c, ...x } : c)) });
  const options = (f: Field): [string, string][] =>
    f === 'theater' ? THEATERS.map((t) => [t.id, t.name]) : (f === 'attr' ? ATTRS : config.lists.map((l) => l.label)).map((x) => [x, x]);
  const incomplete = !r.conditions.length || r.conditions.some((c) => FIELDS[c.field][1] !== 'flag' && (c.value === null || c.value === ''))
    || (r.action.type === 'alert' && !r.action.on.length) || (r.action.type === 'score' && !r.action.points);
  const n = count(r), a = r.action;
  return (
    <main class="settings">
      <h1>{isNew ? 'New' : 'Edit'} {a.type === 'score' ? 'scoring' : a.type} rule</h1>
      <form class="stack" onSubmit={(e) => { e.preventDefault(); onSave({ ...r, name: r.name.trim() || describe(r).replace(/^./, (x) => x.toUpperCase()) }); }}>
        {a.type === 'score' && <label>Points<input type="number" step="any" inputMode="text" value={a.points} onInput={(e) => setR({ ...r, action: { type: 'score', points: Number(e.currentTarget.value) } })} /></label>}
        {a.type === 'alert' && <fieldset><legend>Notify me when</legend>{(Object.keys(TRIGGERS) as Trigger[]).map((t) =>
          <label key={t} class="check"><input type="checkbox" checked={a.on.includes(t)}
            onChange={(e) => setR({ ...r, action: { type: 'alert', on: e.currentTarget.checked ? [...a.on, t] : a.on.filter((x) => x !== t) } })} />{TRIGGERS[t]}</label>)}</fieldset>}
        <label>Applies when<select value={r.match} onChange={(e) => setR({ ...r, match: e.currentTarget.value as Rule['match'] })}>
          <option value="all">all of these are true</option><option value="any">any of these is true</option></select></label>
        {r.conditions.map((c, i) => {
          const kind = FIELDS[c.field][1];
          return <div key={i} class="cond">
            <select aria-label="Condition" value={c.field} onChange={(e) => {
              const field = e.currentTarget.value as Field, k = FIELDS[field][1];
              setC(i, { field, op: OPS[k][0]![0], value: k === 'pick' ? options(field)[0]?.[0] ?? null : null });
            }}>{(Object.keys(FIELDS) as Field[]).filter((f) => f !== 'any' && (f !== 'score' || a.type !== 'score')).map((f) => <option key={f} value={f}>{FIELDS[f][0]}</option>)}</select>
            <select aria-label="Comparison" value={c.op} onChange={(e) => setC(i, { op: e.currentTarget.value as Op })}>{OPS[kind].map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select>
            {kind === 'pick' && (options(c.field).length
              ? <select aria-label="Value" value={String(c.value)} onChange={(e) => setC(i, { value: e.currentTarget.value })}>{options(c.field).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              : <span class="muted">Add a list in Settings first</span>)}
            {kind === 'text' && <input aria-label="Value" value={c.value ?? ''} onInput={(e) => setC(i, { value: e.currentTarget.value })} />}
            {kind === 'number' && <input aria-label="Value" type="number" step="any" inputMode="decimal" value={c.value ?? ''} onInput={(e) => setC(i, { value: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })} />}
            <button type="button" aria-label="Remove condition" onClick={() => setR({ ...r, conditions: r.conditions.filter((_, j) => j !== i) })}>✕</button>
          </div>;
        })}
        <button type="button" class="add" onClick={() => setR({ ...r, conditions: [...r.conditions, { field: 'attr', op: 'is', value: ATTRS[0]! }] })}>Add condition</button>
        <label>Name (optional)<input value={r.name} placeholder={describe(r)} onInput={(e) => setR({ ...r, name: e.currentTarget.value })} /></label>
        <p class="notice">Matches {n} film{n === 1 ? '' : 's'} right now.</p>
        <button class="primary" disabled={incomplete}>Save rule</button>
        <div class="row"><button type="button" class="link" onClick={onCancel}>Cancel</button>
          {!isNew && <button type="button" class="link bad" onClick={() => { if (confirm('Delete this rule?')) onDelete(); }}>Delete rule</button>}</div>
      </form>
    </main>
  );
}
