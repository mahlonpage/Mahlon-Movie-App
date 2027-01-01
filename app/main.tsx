import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Averages, Config, DiaryFile, FilmsFile, LetterboxdFile, ListsFile, Ticket } from '../shared/types.ts';
import { evaluate, personal, type Ctx } from '../shared/rules.ts';
import { nyNow } from '../shared/time.ts';
import * as auth from './auth.ts';
import { checkToken, keptTickets, loadAverages, loadConfig, loadDiary, loadFilms, loadLetterboxd, loadLists, loadTickets, OWNER, REPO, saveConfig, saveLetterboxd, saveTickets } from './github.ts';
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
      <img src="./icon.svg" alt="" width="72" height="72" />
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
const TABS: [Tab, string][] = [['films', 'Films'], ['times', 'Times'], ['tickets', 'Tickets'], ['rules', 'Rules'], ['settings', 'Settings']];

function Main({ token, onLock }: { token: string; onLock: () => void }) {
  const [files, setFiles] = useState<{ films: FilmsFile | null; lb: LetterboxdFile | null; lists: ListsFile | null; diary: DiaryFile | null; averages: Averages | null }>();
  const [config, setConfig] = useState<Config>();
  const [tickets, setTickets] = useState<Ticket[] | null>(keptTickets);
  const [error, setError] = useState('');
  const [save, setSave] = useState<'' | 'saving' | 'saved' | string>('');
  const [tab, setTab] = useState<Tab>('films');
  const [now, setNow] = useState(nyNow());
  const latest = useRef(config);
  latest.current = config;
  const pending = useRef<Config | undefined>(undefined);
  const ticketChanges = useRef<Parameters<ChangeTickets>[0][]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const writing = useRef(false);

  async function load() {
    try {
      const [films, lb, lists, diary, averages] = await Promise.all([loadFilms(), loadLetterboxd().catch(() => null), loadLists().catch(() => null), loadDiary().catch(() => null),
        loadAverages().then((f) => f && auth.unseal<Averages>(f)).catch(() => null)]);
      // GitHub's public copy can lag a few minutes behind an import made here, so keep the newer one.
      setFiles((was) => ({ films, lists, diary, averages, lb: was?.lb && (!lb || was.lb.importedAt > lb.importedAt) ? was.lb : lb })); setError('');
    } catch (e) { setError((e as Error).message); }
    setNow(nyNow());
    // A change not saved yet is newer than what GitHub has.
    const t = await loadTickets(token).catch(() => undefined);
    if (t !== undefined && !ticketChanges.current.length) setTickets(t);
  }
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
      if (Date.now() - last > 300_000) { last = Date.now(); load(); }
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
      <nav class="tabs">{TABS.map(([id, label]) =>
        <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); scrollTo(0, 0); }}>{label}</button>)}</nav>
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
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js');
