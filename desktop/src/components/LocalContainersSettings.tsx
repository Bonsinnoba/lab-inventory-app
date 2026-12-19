import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/api/dialog';
import { FolderOpen, Play, Server } from 'lucide-react';
import { LocalContainerPolicy, LocalContainerPreferences, LocalContainerStatus, readLocalContainerPreferences, writeLocalContainerPreferences } from '../api/local-containers';

const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-sm border border-border px-3 py-2 text-sm text-text-primary hover:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50';

export default function LocalContainersSettings() {
  const [preferences, setPreferences] = useState(readLocalContainerPreferences);
  const [status, setStatus] = useState<LocalContainerStatus>(() => (window as any).__labosLocalContainerStatus || { state: 'disabled', message: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    const changed = (event: Event) => {
      const next = (event as CustomEvent<LocalContainerStatus>).detail;
      (window as any).__labosLocalContainerStatus = next;
      setStatus(next);
    };
    window.addEventListener('labos:local-container-status', changed);
    return () => window.removeEventListener('labos:local-container-status', changed);
  }, []);

  const update = (patch: Partial<LocalContainerPreferences>) => {
    setPreferences(current => {
      const next = { ...current, ...patch };
      writeLocalContainerPreferences(next);
      return next;
    });
    setError('');
  };

  const chooseProject = async () => {
    setError('');
    try {
      const selected = await open({ directory: true, multiple: false, title: 'Choose the LabOS project folder' });
      if (typeof selected !== 'string') return;
      update({ projectRoot: selected });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const setPolicy = (policy: LocalContainerPolicy) => update({ policy });
  const stateText: Record<LocalContainerStatus['state'], string> = {
    disabled: 'Automatic startup is off.',
    starting: 'Starting the LabOS containers…',
    checking: 'Waiting for the LabOS API to become healthy…',
    running: status.message || 'LabOS containers are running.',
    stopped: status.message || 'Containers stopped after the first successful sync.',
    error: status.message || 'Container startup failed.',
  };
  const isBusy = status.state === 'starting' || status.state === 'checking';

  return <section id="local-containers" className="scroll-mt-6 space-y-4 rounded-md border border-border bg-surface p-5 md:p-6">
    <div className="flex items-start gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-accent/10 text-accent"><Server size={18} /></div>
      <div className="min-w-0">
        <h3 className="font-semibold">Local containers</h3>
        <p className="mt-1 text-sm text-text-secondary">Temporarily run the LabOS API and database on this PC while you set up a dedicated server.</p>
      </div>
    </div>

    <label className="flex cursor-pointer items-start gap-3 rounded-sm border border-border p-3">
      <input className="mt-1 h-4 w-4 accent-accent" type="checkbox" checked={preferences.enabled}
        onChange={event => update({ enabled: event.target.checked })} />
      <span><span className="block text-sm font-medium text-text-primary">Start LabOS containers automatically when this app opens</span>
        <span className="mt-1 block text-xs text-text-secondary">Turning this off prevents automatic startup on the next launch. Containers already started by LabOS stay managed until the selected stop point or app exit.</span></span>
    </label>

    <div className="space-y-2">
      <div className="text-sm font-medium text-text-primary">Compose project folder</div>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Compose project folder" readOnly value={preferences.projectRoot} placeholder="Choose the folder containing deploy and backend" className="min-w-0 flex-1 rounded-sm border border-border bg-bg px-3 py-2 text-sm text-text-secondary" />
        <button type="button" className={buttonClass} onClick={() => void chooseProject()}><FolderOpen size={15} />Choose folder</button>
        {preferences.enabled && preferences.projectRoot && status.state !== 'running' && <button type="button" className={buttonClass} disabled={isBusy} onClick={() => window.dispatchEvent(new Event('labos:local-containers-retry'))}><Play size={15} />{isBusy ? 'Starting…' : 'Start now'}</button>}
      </div>
      <p className="text-xs text-text-secondary">Choose the repository folder containing <code>deploy/docker-compose.yml</code>, <code>deploy/Dockerfile.backend</code>, and your local <code>deploy/.env.production</code>. The environment file stays on this PC and is not copied into the app. App-started containers expose the API on this PC only.</p>
    </div>

    <fieldset disabled={!preferences.enabled} className="space-y-2 disabled:opacity-60">
      <legend className="text-sm font-medium text-text-primary">After sign-in</legend>
      <label className="flex cursor-pointer items-start gap-3 rounded-sm border border-border p-3">
        <input className="mt-1 h-4 w-4 accent-accent" type="radio" name="local-container-policy" checked={preferences.policy === 'stop-after-first-sync'} onChange={() => setPolicy('stop-after-first-sync')} />
        <span><span className="block text-sm text-text-primary">Stop after sign-in and the first successful sync</span><span className="mt-1 block text-xs text-text-secondary">Both must complete. If either fails, the containers stay available for retry.</span></span>
      </label>
      <label className="flex cursor-pointer items-start gap-3 rounded-sm border border-border p-3">
        <input className="mt-1 h-4 w-4 accent-accent" type="radio" name="local-container-policy" checked={preferences.policy === 'keep-until-exit'} onChange={() => setPolicy('keep-until-exit')} />
        <span><span className="block text-sm text-text-primary">Keep running after sign-in until LabOS exits</span><span className="mt-1 block text-xs text-text-secondary">If LabOS started the containers, it stops them when the app exits. Containers that were already running are left alone.</span></span>
      </label>
    </fieldset>

    <div role={status.state === 'error' || error ? 'alert' : 'status'} className={`rounded-sm border p-3 text-sm ${status.state === 'error' || error ? 'border-status-warn text-text-primary' : 'border-border text-text-secondary'}`}>
      {error || stateText[status.state]}
    </div>
  </section>;
}
