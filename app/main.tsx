import { render, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Averages, Config, DiaryFile, FilmsFile, LetterboxdFile, ListsFile, Ticket } from '../shared/types.ts';
import { evaluate, personal, type Ctx } from '../shared/rules.ts';
import { nyNow } from '../shared/time.ts';
import * as auth from './auth.ts';
import { checkToken, keptTickets, loadConfig, loadDiary, loadFilms, loadLetterboxd, loadLists, loadSealed, OWNER, REPO, saveConfig, saveLetterboxd, saveTickets } from './github.ts';
import { Browse, type View } from './browse.tsx';
import { Rules } from './rules.tsx';
import { Tickets } from './tickets.tsx';
import { Settings } from './settings.tsx';
import './style.css';

function Login({ onToken }: { onToken: (t: string) => void }) {
  const [setup, setSetup] = useState(!auth.isSetUp());
  const [stay, setStay] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    const form = new FormData(e.currentTarget as HTMLFormElement);
    const password = String(form.get('password')), token = String(form.get('token') ?? '').trim();
    setBusy(true); setError('');
    try {
      if (setup) {
        if (password.length < 8) throw new Error('Use at least 8 characters for the password.');
        const problem = await checkToken(token);
        if (problem) throw new Error(problem);
        await auth.setUp(password, token, stay);
        onToken(token);
      } else {
        const t = await auth.unlock(password, stay);
        if (!t) throw new Error('Wrong password.');
        onToken(t);
      }
    } catch (x) { setError((x as Error).message); setBusy(false); }
  }
  return (
    <main class="login">
      <img class="logo" src="./icon.svg" alt="" width="84" height="84" />
      <h1>{setup ? 'Set up this device' : 'Movies'}</h1>
      <form onSubmit={submit}>
        {setup && <p class="muted">Choose a password, then paste a GitHub token. You only do this once per device.</p>}
        <input type="text" name="username" value="movies" autocomplete="username" hidden />
        <label>Password<input name="password" type="password" required autocomplete={setup ? 'new-password' : 'current-password'} /></label>
        {setup && <label>GitHub token<input name="token" type="password" required autocomplete="off" placeholder="github_pat_…" /></label>}
        {setup && <details><summary>How do I get a token?</summary><ol>
          <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub's token page</a>.</li>
          <li>Choose <b>Only select repositories</b> and pick <b>{OWNER}/{REPO}</b>.</li>
          <li>Under repository permissions, set <b>Contents</b> to <b>Read and write</b>.</li>
          <li>Generate it and paste it here. It is encrypted and stays on this device.</li>
        </ol></details>}
        <label class="check"><input type="checkbox" checked={stay} onChange={(e) => setStay(e.currentTarget.checked)} />Stay unlocked on this device</label>
        {error && <p class="error" role="alert">{error}</p>}
        <button class="primary" disabled={busy}>{busy ? 'Checking…' : setup ? 'Save and open' : 'Unlock'}</button>
        {!setup && <button type="button" class="link" onClick={() => {
          if (confirm('Remove the saved token from this device and set it up again?')) auth.forget().then(() => setSetup(true));
        }}>Forgot password</button>}
      </form>
    </main>
  );
}

export type Update = (change: (c: Config) => Config) => void;
export type ChangeTickets = (change: (t: Ticket[]) => Ticket[]) => void;
type Tab = View | 'tickets' | 'rules' | 'settings';
const TABS: [Tab, string, ComponentChildren][] = [
  ['films', 'Films', <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>],
  ['times', 'Times', <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>],
  ['tickets', 'Tickets', <><path d="M3 9V6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5V9a3 3 0 0 0 0 6v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5V15a3 3 0 0 0 0-6z" /><path d="M14.5 8.5v1.5M14.5 14v1.5" /></>],
  ['rules', 'Rules', <><path d="M3.5 7H11M17 7h3.5M3.5 17H7M13 17h7.5" /><circle cx="14" cy="7" r="2.8" /><circle cx="10" cy="17" r="2.8" /></>],
  ['settings', 'Settings', <><circle cx="12" cy="12" r="6.3" /><circle cx="12" cy="12" r="2.5" /><path stroke-width="3.4" stroke-linecap="butt" d="M12 5.6V2.8M12 21.2v-2.8M5.6 12H2.8M21.2 12h-2.8M7.5 7.5l-2-2M18.5 18.5l-2-2M7.5 16.5l-2 2M18.5 5.5l-2 2" /></>],
];

/** Reloads when a newer version of the app is out, unless that would interrupt something. */
async function refreshApp(busy: () => boolean) {
  const mine = document.querySelector<HTMLScriptElement>('script[type=module][src*="assets/"]')?.getAttribute('src');
  if (!mine) return;
  const page = await fetch('./?check', { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
  if (page.includes('assets/index-') && !page.includes(mine) && !busy() && !document.querySelector('dialog[open], form')) location.reload();
}

function Main({ token, onLock }: { token: string; onLock: () => void }) {
  const [files, setFiles] = useState<{ films: FilmsFile | null; lb: LetterboxdFile | null; lists: ListsFile | null; diary: DiaryFile | null; averages: Averages | null }>();
  const [config, setConfig] = useState<Config>();
  const [tickets, setTickets] = useState<Ticket[] | null>(keptTickets);
  const [readers, setReaders] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [save, setSave] = useState<'' | 'saving' | 'saved' | string>('');
  const [tab, setTab] = useState<Tab>('films');
  const [now, setNow] = useState(nyNow());
  const locked = useRef(false);
  locked.current = tickets === null;
  const latest = useRef(config);
  latest.current = config;
  const pending = useRef<Config | undefined>(undefined);
  const ticketChanges = useRef<Parameters<ChangeTickets>[0][]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const writing = useRef(false);

  async function load() {
    try {
      const [films, lb, lists, diary, { tickets: t, averages, readers }] = await Promise.all([loadFilms(), loadLetterboxd().catch(() => null), loadLists().catch(() => null), loadDiary().catch(() => null),
        loadSealed(token).catch(() => ({ tickets: undefined, averages: null, readers: null }))]);
      // A change not saved yet is newer than what GitHub has.
      if (t !== undefined && !ticketChanges.current.length) setTickets(t);
      if (t) setReaders(readers);
      // GitHub's public copy can lag a few minutes behind an import made here, so keep the newer one.
      setFiles((was) => ({ films, lists, diary, averages, lb: was?.lb && (!lb || was.lb.importedAt > lb.importedAt) ? was.lb : lb })); setError('');
    } catch (e) { setError((e as Error).message); }
    setNow(nyNow());
  }
  // While this device waits for its key, look again now and then.
  useEffect(() => {
    if (tickets !== null) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30_000);
    return () => clearInterval(t);
  }, [tickets === null]);
  // When another of my devices cannot read the tickets yet, save them again with a key for it.
  useEffect(() => {
    if (!config || !readers || config.devices.every((d) => readers.includes(d.id))) return;
    setReaders(null);
    changeTickets((t) => t);
  }, [config, readers]);
  useEffect(() => {
    load();
    loadConfig(token).then(async ({ config, fresh }) => {
      setConfig(config);
      // Let the next update encrypt Letterboxd averages for this device too.
      const mine = fresh ? await auth.myDevice().catch(() => null) : null;
      if (mine && !config.devices.some((d) => d.id === mine.device.id))
        update((c) => ({ ...c, devices: [...c.devices, mine.device].slice(-10) }));
    }).catch((e) => setError(e.message));
    let last = Date.now();
    const wake = () => {
      if (document.visibilityState === 'hidden') { flush(); return; }
      refreshApp(() => writing.current || !!pending.current || ticketChanges.current.length > 0);
      if (Date.now() - last > 300_000 || locked.current) { last = Date.now(); load(); }
    };
    document.addEventListener('visibilitychange', wake);
    return () => document.removeEventListener('visibilitychange', wake);
  }, []);

  async function flush() {
    clearTimeout(timer.current);
    if (writing.current || !(pending.current || ticketChanges.current.length)) return;
    writing.current = true;
    setSave('saving');
    try {
      // More can be changed while this saves.
      while (pending.current || ticketChanges.current.length) {
        const c = pending.current, changes = [...ticketChanges.current];
        if (c) {
          await saveConfig(token, c);
          if (pending.current === c) pending.current = undefined;
        }
        if (changes.length) {
          const t = await saveTickets(token, latest.current?.devices ?? [], (had) => changes.reduce((l, f) => f(l), had));
          ticketChanges.current = ticketChanges.current.slice(changes.length);
          if (!ticketChanges.current.length) setTickets(t);
        }
      }
      setSave('saved'); setTimeout(() => setSave((s) => (s === 'saved' ? '' : s)), 2000);
    } catch (e) { setSave((e as Error).message); }
    writing.current = false;
  }
  const saveSoon = () => { clearTimeout(timer.current); timer.current = setTimeout(flush, 1200); };
  const changeTickets: ChangeTickets = (change) => {
    ticketChanges.current.push(change);
    setTickets((t) => change(t ?? []));
    saveSoon();
  };
  const update: Update = (change) => {
    setConfig((c) => {
      const next = change(c!);
      pending.current = next;
      saveSoon();
      return next;
    });
  };

  const ctx: Ctx | null = useMemo(() => config ? { config, me: personal(files?.lb ?? null, files?.lists ?? null, config, files?.diary, files?.averages), now, tickets: tickets ?? [] } : null, [config, files, now, tickets]);
  const all = useMemo(() => (ctx && files?.films ? files.films.films.map((f) => evaluate(f, ctx)) : []), [ctx, files]);

  if (error && !(files && config)) return <main class="login"><p class="error">{error}</p><button class="primary" onClick={() => location.reload()}>Try again</button></main>;
  if (!files || !ctx) return <main class="login"><p class="muted">Loading…</p></main>;
  return (
    <>
      {tab === 'settings'
        ? <Settings config={ctx.config} update={update} file={files.films} lb={files.lb} lists={files.lists} diary={files.diary} averages={files.averages}
            onImport={async (lb) => { await saveLetterboxd(token, lb); setFiles((was) => ({ ...was!, lb })); }} onLock={onLock} />
        : tab === 'rules' ? <Rules config={ctx.config} update={update} films={all} ctx={ctx} />
        : files.films
          ? tab === 'tickets' ? <Tickets tickets={tickets} films={all} ctx={ctx} update={update} change={changeTickets} file={files.films} />
            : <Browse view={tab} films={all} ctx={ctx} update={update} change={changeTickets} file={files.films} />
          : <main class="login"><h1>No movies yet</h1><p class="muted">Run the “Update movies” action once on GitHub, then reload. It can take a few minutes the first time.</p></main>}
      {save && <div class={`toast ${save !== 'saving' && save !== 'saved' ? 'bad' : ''}`} role="status">
        {save === 'saving' ? 'Saving…' : save === 'saved' ? 'Saved' : <>{save} <button class="link" onClick={flush}>Retry</button></>}
      </div>}
      <nav class="tabs">{TABS.map(([id, label, icon]) =>
        <button key={id} aria-label={label} aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); scrollTo(0, 0); }}>
          <svg viewBox="0 0 24 24" width="27" height="27" aria-hidden="true">{icon}</svg></button>)}</nav>
    </>
  );
}

function App() {
  const [token, setToken] = useState<string | null>();
  useEffect(() => { auth.resume().then(setToken); }, []);
  if (token === undefined) return null;
  return token
    ? <Main token={token} onLock={() => auth.lock().then(() => setToken(null))} />
    : <Login onToken={setToken} />;
}

// iPhones can ignore the no-zoom settings in the page, but not this.
document.addEventListener('gesturestart', (e) => e.preventDefault());

render(<App />, document.getElementById('app')!);
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js');
  // A new worker may load posters the last one could not.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    for (const i of document.images) if (i.complete && !i.naturalWidth) { i.style.visibility = ''; i.src = i.src; }
  });
}
