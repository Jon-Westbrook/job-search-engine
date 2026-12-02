import { useCallback, useEffect, useState } from 'react';
import { APP_NAME } from '../shared/app.ts';
import type { RefreshStatus } from '../shared/types.ts';
import { api, ApiError } from './api.ts';
import { Inbox } from './inbox/Inbox.tsx';
import { SetupDialog } from './setup/SetupDialog.tsx';
import { WeightsDialog } from './settings/Weights.tsx';
import { Tracker } from './tracker/Tracker.tsx';
import { Network } from './network/Network.tsx';

type Tab = 'inbox' | 'network' | 'tracker';
const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'inbox', label: 'Inbox' },
  { key: 'network', label: 'Network' },
  { key: 'tracker', label: 'Tracker' },
];

export function App() {
  const [tab, setTab] = useState<Tab>('inbox');
  const [setupOpen, setSetupOpen] = useState(false);
  const [weightsOpen, setWeightsOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [status, setStatus] = useState<RefreshStatus | null>(null);
  const [fetching, setFetching] = useState(false);
  const [checking, setChecking] = useState(false);

  const flash = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 4000);
  }, []);

  const gmailErrors = [status?.last_error ?? '', ...(status?.last?.errors ?? []).map((e) => e.error)].join(' ');
  const gmailNeedsAttention = /gog|gmail|token|keyring/i.test(gmailErrors) && /(failed|token|keyring|auth)/i.test(gmailErrors);
  const aiNeedsAttention = status?.scoring?.ai_available === false;

  useEffect(() => {
    if (!fetching) return;
    const timer = window.setInterval(() => {
      void api.get<RefreshStatus>('refresh').then((next) => {
        setStatus(next);
        if (!next.running) {
          setFetching(false);
          setRefreshSignal((n) => n + 1);
          flash(`Fetch complete. ${next.last?.counts.inserted ?? 0} new postings; ${next.scoring?.scored ?? 0} scored.`);
        }
      }).catch(() => undefined);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [fetching, flash]);

  const fetchJobs = async () => {
    try {
      await api.post('refresh');
      setFetching(true);
    } catch (err) {
      flash(err instanceof ApiError ? err.message : 'Fetch could not start.');
    }
  };

  const refreshAvailability = async () => {
    setChecking(true);
    try {
      const result = await api.post<{ checked: number; open: number; closed: number; uncertain: number; skipped: number }>('availability/refresh');
      setRefreshSignal((n) => n + 1);
      flash(`Availability refreshed: ${result.open} open, ${result.closed} closed, ${result.uncertain + result.skipped} need review.`);
    } catch (err) {
      flash(err instanceof ApiError ? err.message : 'Availability refresh failed.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">{APP_NAME}</div>
        <nav className="tabs" aria-label="Workspaces">
          {TABS.map((t) => (
            <button key={t.key} type="button" className="tab" aria-current={tab === t.key ? 'page' : undefined} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="bar-r">
          <button type="button" className="btn" onClick={fetchJobs} disabled={fetching || Boolean(status?.running)}>
            {fetching || status?.running ? 'Fetching…' : 'Fetch'}
          </button>
          <button type="button" className="btn btn-dark" onClick={refreshAvailability} disabled={checking || fetching || Boolean(status?.running)}>
            {checking ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="btn btn-dark" onClick={() => setSetupOpen(true)}>
            Setup
          </button>
        </div>
      </header>

      <main className="main">
        {tab === 'inbox' ? (
          <Inbox
            refreshSignal={refreshSignal}
            onOpenSetup={() => setSetupOpen(true)}
            onOpenWeights={() => setWeightsOpen(true)}
            onRefreshStatus={setStatus}
            onNotice={flash}
            gmailNeedsAttention={gmailNeedsAttention}
            aiNeedsAttention={aiNeedsAttention}
          />
        ) : tab === 'network' ? (
          <Network onNotice={flash} refreshSignal={refreshSignal} />
        ) : (
          <Tracker onNotice={flash} />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Workspaces, phone">
        {TABS.map((t) => (
          <button key={t.key} type="button" aria-current={tab === t.key ? 'page' : undefined} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </nav>

      {notice && (
        <p className="notice-line" role="status" aria-live="polite">
          {notice}
        </p>
      )}
      {setupOpen && <SetupDialog onClose={() => setSetupOpen(false)} />}
      {weightsOpen && (
        <WeightsDialog
          onClose={() => setWeightsOpen(false)}
          onSaved={() => {
            flash('Weights saved as a new version. Existing scores keep their version.');
            setRefreshSignal((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
