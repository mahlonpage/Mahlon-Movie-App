import { useState } from 'preact/hooks';
import type { Action, Averages, Condition, Config, DiaryFile, Field, FilmsFile, LetterboxdFile, ListsFile, Op, Rule, Trigger } from '../shared/types.ts';
import { ATTRS, listUrl, THEATERS } from '../shared/config.ts';
import { parseExport } from '../shared/letterboxd.ts';
import { matches, type Ctx, type Evaluated } from '../shared/rules.ts';
import { unzipCsv } from './unzip.ts';
import type { Update } from './main.tsx';

type Kind = 'flag' | 'pick' | 'text' | 'number';
const FIELDS: Record<Field, [string, Kind]> = {
  watchlist: ['On my watchlist', 'flag'], seen: ['I have seen it', 'flag'], list: ['On list', 'pick'],
  myRating: ['My rating (of 5)', 'number'], lbRating: ['Letterboxd average (of 5)', 'number'], rating: ['TMDB rating (of 10)', 'number'], attr: ['Attribute', 'pick'],
  director: ['Director', 'text'], title: ['Title', 'text'], year: ['Year', 'number'], runtime: ['Minutes long', 'number'],
  theater: ['Theater', 'pick'], wide: ['Wide release', 'flag'], new: ['Newly added', 'flag'], workHours: ['During work hours', 'flag'],
};
const OPS: Record<Kind, [Op, string][]> = {
  flag: [['is', 'yes'], ['not', 'no']], pick: [['is', 'is'], ['not', 'is not']],
  text: [['is', 'contains'], ['not', 'does not contain']], number: [['gte', 'at least'], ['lte', 'at most'], ['is', 'exactly']],
};
const TRIGGERS: Record<Trigger, string> = { film: 'Tickets first go on sale for a film', special: 'A Q&A, guest or special format goes on sale', screening: 'More showtimes go on sale' };
const SECTIONS: [Action['type'], string, string, Action][] = [
  ['score', 'Scoring', 'Add or take away points.', { type: 'score', points: 1 }],
  ['hide', 'Hide', 'Keep films and showtimes out of the way.', { type: 'hide' }],
  ['alert', 'Alerts', 'Notify your phone, only when there are tickets to buy online.', { type: 'alert', on: ['film'] }],
];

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

interface Props { config: Config; update: Update; films: Evaluated[]; file: FilmsFile | null; lb: LetterboxdFile | null; lists: ListsFile | null; diary: DiaryFile | null; averages: Averages | null; onImport: (lb: LetterboxdFile) => Promise<void>; ctx: Ctx; onLock: () => void }

export function Settings({ config, update, films, file, lb, lists, diary, averages, onImport, ctx, onLock }: Props) {
  const [editing, setEditing] = useState<Rule | null>(null);
  const [importing, setImporting] = useState('');
  const count = (r: Rule) => films.filter(({ film, screenings }) =>
    screenings.length ? screenings.some((x) => matches(r, film, x.s, ctx)) : matches(r, film, null, ctx)).length;
  const ago = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');

  if (editing) return <RuleEditor rule={editing} config={config} count={count}
    isNew={!config.rules.some((r) => r.id === editing.id)}
    onCancel={() => setEditing(null)}
    onDelete={() => { update((c) => ({ ...c, rules: c.rules.filter((r) => r.id !== editing.id) })); setEditing(null); }}
    onSave={(r) => {
      update((c) => ({ ...c, rules: c.rules.some((x) => x.id === r.id) ? c.rules.map((x) => (x.id === r.id ? r : x)) : [...c.rules, r] }));
      setEditing(null);
    }} />;

  return (
    <main class="settings">
      <h1>Settings</h1>
      {SECTIONS.map(([type, title, help, blank]) => <section key={type}>
        <h2>{title}</h2><p class="muted">{help}</p>
        {config.rules.filter((r) => r.action.type === type).map((r) => <div key={r.id} class="item">
          <input type="checkbox" aria-label={`Use rule ${r.name}`} checked={r.enabled}
            onChange={(e) => { const enabled = e.currentTarget.checked; update((c) => ({ ...c, rules: c.rules.map((x) => (x.id === r.id ? { ...x, enabled } : x)) })); }} />
          <button onClick={() => setEditing(r)}>
            <b>{r.action.type === 'score' ? `${r.action.points > 0 ? '+' : ''}${r.action.points}  ` : ''}{r.name}</b>
            <span class="muted">{describe(r)} · {count(r)} film{count(r) === 1 ? '' : 's'} now</span>
          </button>
        </div>)}
        <button class="add" onClick={() => setEditing({ id: crypto.randomUUID(), name: '', enabled: true, match: 'all', conditions: [{ field: 'watchlist', op: 'is', value: null }], action: blank })}>Add {type === 'score' ? 'scoring' : type} rule</button>
      </section>)}

      <section><h2>Work hours</h2>
        <p class="muted">Showtimes starting Monday to Friday, 9am to 5pm, except stock market holidays.</p>
        <div class="seg">{(['show', 'dim', 'hide'] as const).map((m) =>
          <button key={m} aria-pressed={config.workHours === m} onClick={() => update((c) => ({ ...c, workHours: m }))}>{m[0]!.toUpperCase() + m.slice(1)}</button>)}</div>
      </section>

      <section><h2>Lists</h2>
        <p class="muted">Films on these get a badge, and you can use them in rules. Any public list on <a href="https://mdblist.com/toplists/" target="_blank" rel="noopener">mdblist.com</a> works, and is refreshed daily.</p>
        {config.lists.map((l) => {
          const got = lists?.[l.url];
          const used = config.rules.filter((r) => r.conditions.some((c) => c.field === 'list' && c.value === l.label));
          return <div key={l.url} class="item"><div><b>{l.label}</b>
            <span class="muted">{got?.ids.length ? `${got.ids.length} films, checked ${ago(got.checkedAt)}` : got?.error ? '' : 'Loads at the next check'}</span>
            {got?.error && <span class="error">{got.error}</span>}</div>
            <a href={l.url} target="_blank" rel="noopener">View</a>
            <button class="link" onClick={() => {
              if (used.length && !confirm(`${used.map((r) => r.name).join(', ')} uses this list and will stop matching. Remove it?`)) return;
              update((c) => ({ ...c, lists: c.lists.filter((x) => x.url !== l.url) }));
            }}>Remove</button></div>;
        })}
        <form class="stack" onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget as HTMLFormElement, d = new FormData(form);
          const label = String(d.get('label')).trim(), url = listUrl(String(d.get('url')));
          if (!url) return alert('Paste a link like mdblist.com/lists/someone/list-name');
          if (!label || config.lists.some((l) => l.label === label || l.url === url)) return alert('You already have that list or label.');
          update((c) => ({ ...c, lists: [...c.lists, { label, url }] }));
          form.reset();
        }}>
          <label>List link<input name="url" required inputMode="url" autocapitalize="none" placeholder="mdblist.com/lists/…" /></label>
          <label>Badge<input name="label" required maxLength={24} placeholder="Sight & Sound" /></label>
          <button class="add">Add list</button>
        </form>
      </section>

      <section><h2>Letterboxd</h2>
        <p class="muted">{lb ? `${Object.keys(lb.seen).length} seen, ${Object.values(lb.seen).filter((x) => x !== null).length} rated, ${lb.watchlist.length} on watchlist. Imported ${ago(lb.importedAt)}.` : 'Import your films, ratings and watchlist.'}</p>
        <p class="muted">{averages ? `Averages: ${Object.values(averages).filter((a) => a.rating !== null).length} films have a Letterboxd rating.` : 'Letterboxd averages appear on this device after the next update. Until then you see TMDB ratings.'}</p>
        {config.letterboxdUser && <p class={diary?.error ? 'error' : 'muted'}>{diary?.error ? `Could not read your Letterboxd feed: ${diary.error}` : diary ? `Feed: ${Object.keys(diary.films).length} recent films, checked ${ago(diary.checkedAt)}.` : 'Your feed of newly logged films loads at the next check.'}</p>}
        <p class="muted">On <a href="https://letterboxd.com/settings/data/" target="_blank" rel="noopener">Letterboxd's data page</a>, choose Export your data, then pick that .zip here. Repeat if you rate films without logging them, or change old ratings.</p>
        <label>Auto-updating watchlist (MDBList link)<input key={config.watchlistUrl} defaultValue={config.watchlistUrl} inputMode="url" autocapitalize="none" placeholder="mdblist.com/lists/you/external/…" onChange={(e) => {
          const text = e.currentTarget.value.trim(), url = text && listUrl(text);
          if (url === null) { e.currentTarget.value = config.watchlistUrl; return alert('Paste a link like mdblist.com/lists/you/external/123'); }
          update((c) => ({ ...c, watchlistUrl: url }));
        }} /></label>
        {config.watchlistUrl && (() => {
          const got = lists?.[config.watchlistUrl];
          return <p class={got?.error ? 'error' : 'muted'}>{got?.ids.length ? `${got.ids.length} films linked, checked ${ago(got.checkedAt)}` : got?.error ?? 'Loads at the next check'}</p>;
        })()}
        <label class="add file">{importing === 'busy' ? 'Importing…' : 'Import Letterboxd .zip'}
          <input type="file" accept=".zip,application/zip" disabled={importing === 'busy'} onChange={async (e) => {
            const input = e.currentTarget, zip = input.files?.[0];
            if (!zip) return;
            setImporting('busy');
            try { await onImport(parseExport(await unzipCsv(zip))); setImporting(''); }
            catch (x) { setImporting((x as Error).message); }
            input.value = '';
          }} /></label>
        {importing && importing !== 'busy' && <p class="error" role="alert">{importing}</p>}
      </section>

      <section><h2>Theaters</h2>
        {THEATERS.map((t) => {
          const s = config.theaters[t.id] ?? { enabled: true, everyMinutes: 15 }, st = file?.theaters.find((x) => x.id === t.id);
          const set = (x: Partial<typeof s>) => update((c) => ({ ...c, theaters: { ...c.theaters, [t.id]: { ...s, ...x } } }));
          return <div key={t.id} class="item"><input type="checkbox" aria-label={`Use ${t.name}`} checked={s.enabled} onChange={(e) => set({ enabled: e.currentTarget.checked })} />
            <div><b>{t.name}</b><span class="muted">Checked {ago(st?.checkedAt)}</span>{st?.error && <span class="error">{st.error}</span>}</div>
            <select aria-label={`How often to check ${t.name}`} value={s.everyMinutes} onChange={(e) => set({ everyMinutes: +e.currentTarget.value })}>
              {[[15, '15 min'], [30, '30 min'], [60, 'Hourly'], [360, '6 hours'], [1440, 'Daily']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></div>;
        })}
        <label>Count a film as new for<select value={config.newDays} onChange={(e) => { const newDays = +e.currentTarget.value; update((c) => ({ ...c, newDays })); }}>
          {[3, 7, 14, 30].map((n) => <option key={n} value={n}>{n} days</option>)}</select></label>
      </section>

      <section>
        <button class="add" onClick={onLock}>Lock this device</button>
        <p class="muted small">This product uses the TMDB API but is not endorsed or certified by TMDB. Lists and Letterboxd averages are from <a href="https://mdblist.com" target="_blank" rel="noopener">MDBList</a>. “Wide release” is an estimate.</p>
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
            }}>{(Object.keys(FIELDS) as Field[]).map((f) => <option key={f} value={f}>{FIELDS[f][0]}</option>)}</select>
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
