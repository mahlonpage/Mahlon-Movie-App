import { useState } from 'preact/hooks';
import type { Averages, Config, DiaryFile, FilmsFile, LetterboxdFile, ListsFile } from '../shared/types.ts';
import { listUrl, THEATERS } from '../shared/config.ts';
import { parseExport } from '../shared/letterboxd.ts';
import { unzipCsv } from './unzip.ts';
import type { Update } from './main.tsx';

interface Props { config: Config; update: Update; file: FilmsFile | null; lb: LetterboxdFile | null; lists: ListsFile | null; diary: DiaryFile | null; averages: Averages | null; onImport: (lb: LetterboxdFile) => Promise<void>; onLock: () => void }

export function Settings({ config, update, file, lb, lists, diary, averages, onImport, onLock }: Props) {
  const [importing, setImporting] = useState('');
  const ago = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');

  return (
    <main class="settings">
      <h1>Settings</h1>
      <section><h2>Lists</h2>
        <p class="muted">Films on these get a badge, and you can give them points in Rules. Any public list on <a href="https://mdblist.com/toplists/" target="_blank" rel="noopener">mdblist.com</a> works, and is refreshed daily.</p>
        {(() => {
          const got = lists?.[config.watchlistUrl], uploaded = lb?.watchlist.length ?? 0;
          return <div class="item"><div><b>Watchlist</b>
            {got?.ids.length ? <span class="muted">{got.ids.length} films from MDBList, checked {ago(got.checkedAt)}</span> : <>
              <span class="error">{!config.watchlistUrl ? 'No link yet.' : !got ? 'Loads at the next check.' : /no movies/.test(got.error ?? '') ? 'MDBList has not filled this list yet.' : got.error}</span>
              {uploaded > 0 && <span class="muted">Using the {uploaded} films you uploaded until it does.</span>}</>}
            {!!got?.ids.length && got.error && <span class="error">{got.error}</span>}</div>
            {config.watchlistUrl && <a href={config.watchlistUrl} target="_blank" rel="noopener">View</a>}
            <button class="link" onClick={() => {
              const text = prompt('MDBList link to your watchlist, like mdblist.com/lists/you/external/123', config.watchlistUrl)?.trim();
              if (text === undefined) return;
              const url = text && listUrl(text);
              if (url === null) return alert('Paste a link like mdblist.com/lists/you/external/123');
              update((c) => ({ ...c, watchlistUrl: url }));
            }}>Change</button></div>;
        })()}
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
        <p class="muted">{lb ? `${Object.keys(lb.seen).length} seen, ${Object.values(lb.seen).filter((x) => x !== null).length} rated. Imported ${ago(lb.importedAt)}.` : 'Import your films and ratings.'}</p>
        <p class="muted">{averages ? `Averages: ${Object.values(averages).filter((a) => a.rating !== null).length} films have a Letterboxd rating.` : 'Letterboxd averages appear on this device after the next update. Until then you see TMDB ratings.'}</p>
        {config.letterboxdUser && <p class={diary?.error ? 'error' : 'muted'}>{diary?.error ? `Could not read your Letterboxd feed: ${diary.error}` : diary ? `Feed: ${Object.keys(diary.films).length} recent films, checked ${ago(diary.checkedAt)}.` : 'Your feed of newly logged films loads at the next check.'}</p>}
        <p class="muted">On <a href="https://letterboxd.com/settings/data/" target="_blank" rel="noopener">Letterboxd's data page</a>, choose Export your data, then pick that .zip here. Repeat if you rate films without logging them, or change old ratings.</p>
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
        <p class="muted">Checked between 8am and 8pm, New York time.</p>
        {THEATERS.map((t) => {
          const s = config.theaters[t.id] ?? { enabled: true, everyMinutes: 15 }, st = file?.theaters.find((x) => x.id === t.id);
          const set = (x: Partial<typeof s>) => update((c) => ({ ...c, theaters: { ...c.theaters, [t.id]: { ...s, ...x } } }));
          return <div key={t.id} class="item"><input type="checkbox" aria-label={`Use ${t.name}`} checked={s.enabled} onChange={(e) => set({ enabled: e.currentTarget.checked })} />
            <div><b>{t.name}</b><span class="muted">Checked {ago(st?.checkedAt)}</span>{st?.error && <span class="error">{st.error}</span>}</div>
            <select aria-label={`How often to check ${t.name}`} value={s.everyMinutes} onChange={(e) => set({ everyMinutes: +e.currentTarget.value })}>
              {[[15, '15 min'], [60, 'Hourly'], [360, '6 hours'], [1440, 'Daily']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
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
