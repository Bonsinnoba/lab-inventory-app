import { useEffect, useState } from 'react';
import { Search, Command, PauseCircle, PlayCircle } from 'lucide-react';
import SyncStatus from './SyncStatus';
import { setBackgroundPollingPaused, useBackgroundPollingPaused } from '../lib/backgroundPolling';

interface TopBarProps { title: string; labName: string; onOpenCommandPalette: () => void; onOpenSearchModal: () => void; }

export default function TopBar({ title, labName, onOpenCommandPalette, onOpenSearchModal }: TopBarProps) {
  const [now, setNow] = useState(() => new Date());
  const pollingPaused = useBackgroundPollingPaused();
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <header className="desktop-topbar h-14 bg-surface border-b border-border flex items-center justify-between px-4 md:px-6 gap-4">
      <div className="min-w-0 flex items-center gap-3">
        <div className="topbar-page-mark" aria-hidden="true" />
        <div className="min-w-0">
          <div className="page-kicker truncate" title={labName}>{labName} / Workspace</div>
          <h1 className="text-sm font-ui font-semibold truncate mt-0.5">{title}</h1>
        </div>
      </div>

      <div className="flex items-center gap-1.5 ml-auto">
        <button
          type="button"
          onClick={() => setBackgroundPollingPaused(!pollingPaused)}
          aria-pressed={pollingPaused}
          aria-label={pollingPaused ? 'Resume background polling' : 'Pause background polling'}
          title={pollingPaused ? 'Background polling paused — click to resume' : 'Pause automatic background polling'}
          className={`flex items-center gap-1.5 rounded-sm px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${pollingPaused ? 'text-accent bg-accent/10' : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised'}`}
        >
          {pollingPaused ? <PlayCircle size={17} aria-hidden="true" /> : <PauseCircle size={17} aria-hidden="true" />}
          <span className="hidden md:inline text-[10px] font-medium">{pollingPaused ? 'Refresh paused' : 'Pause polls'}</span>
        </button>
        <SyncStatus />

        <button
          type="button"
          onClick={onOpenSearchModal}
          className="topbar-search hidden md:flex items-center gap-2 px-3 py-1.5 rounded-sm text-text-secondary hover:text-text-primary hover:bg-surface-raised transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          title="Search laboratory"
          aria-label="Search laboratory"
        >
          <Search size={15} aria-hidden="true" />
          <span className="text-xs flex-1">Search laboratory…</span>
          <span className="font-mono text-[10px] border border-border rounded px-1.5 py-0.5 flex items-center gap-1" aria-hidden="true">
            <Command size={10} />K
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="topbar-search-link p-2 rounded-sm transition-colors text-text-secondary hover:text-text-primary hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          title="Open command palette"
          aria-label="Open command palette"
        >
          <Search size={19} aria-hidden="true" />
        </button>

        <time className="ml-1 flex min-w-[82px] flex-col items-end leading-tight tabular-nums" dateTime={now.toISOString()}>
          <span className="text-[10px] text-text-secondary">{now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
          <span className="text-xs font-medium text-text-primary">{now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
        </time>
      </div>
    </header>
  );
}
