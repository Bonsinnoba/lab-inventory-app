import { useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/tauri';
import { captureAccountSession, getToken, isAccountSessionCurrent } from '../api/auth';
import { refreshLocalFileAccess } from '../api/resource-uploads';
import { setHideOnlineOnlyResources, useHideOnlineOnlyResources } from '../hooks/useOnlineOnlyResources';

type CopyStorage = {
  quota_bytes: number;
  allocated_bytes: number;
  current_copies: number;
  incomplete_copy_reserved_bytes: number;
  retirement_candidates: number;
  reclaimed_bytes: number;
  pending_protected: boolean;
  scope: string;
};
type CleanupPreview = { snapshot: string; files: number; estimated_bytes: number; pending_protected: boolean };
type CurrentPreview = Omit<CleanupPreview,'pending_protected'>;

const gib = 1024 ** 3;
const mib = 1024 ** 2;
const button = 'rounded border border-border px-2 py-1 disabled:opacity-50';

export default function DeviceCopyStorage() {
  const hideOnlineOnly = useHideOnlineOnlyResources();
  const [storage, setStorage] = useState<CopyStorage | null>(null);
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [currentPreview, setCurrentPreview] = useState<CurrentPreview | null>(null);
  const [quota, setQuota] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const lock = useRef(false);

  async function currentCopies(action: 'preview' | 'remove' | 'resume') {
    const owner = captureAccountSession();
    if (!owner || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    setPreview(null);
    try {
      const token = await invoke<string>('local_authorization_guard', { expectedAccountId: owner.accountId });
      if (!isAccountSessionCurrent(owner)) return;
      const args = { action, expectedAccountId:owner.accountId, expectedSessionToken:token,
        reviewedSnapshot:action === 'remove' ? currentPreview?.snapshot : null,
        serverToken:action === 'remove' ? getToken() : null };
      setCurrentPreview(null);
      if (action === 'preview') {
        const result = await invoke<CurrentPreview>('manage_current_resource_copies', args);
        if (isAccountSessionCurrent(owner)) setCurrentPreview(result);
      } else {
        const result = await invoke<{ removed?:number; reclaimed_bytes?:number; skipped?:number }>('manage_current_resource_copies', args);
        if (!isAccountSessionCurrent(owner)) return;
        window.dispatchEvent(new Event('labos:copy-preferences-updated'));
        setStorage(null);
        setMessage(action === 'resume' ? 'Automatic downloads resumed for released copies.' :
          `Removed ${result.removed} PC copies (${((result.reclaimed_bytes ?? 0) / mib).toFixed(1)} MiB). ${result.skipped} kept.`);
        await refreshLocalFileAccess();
        if (isAccountSessionCurrent(owner)) window.dispatchEvent(new Event('labos:resource-copies-updated'));
      }
    } catch (cause) {
      if (isAccountSessionCurrent(owner)) setError(cause instanceof Error ? cause.message : String(cause));
    } finally { lock.current = false; setBusy(false); }
  }

  async function run(action: 'inspect' | 'save' | 'preview' | 'reclaim') {
    const owner = captureAccountSession();
    if (!owner || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    setCurrentPreview(null);
    try {
      const amount = Number(quota);
      if (action === 'save' && (!quota.trim() || !Number.isFinite(amount) || amount < 0 || amount > 1024)) {
        throw new Error('Enter 0–1024 GiB. Zero means unlimited.');
      }
      const token = await invoke<string>('local_authorization_guard', { expectedAccountId: owner.accountId });
      if (!isAccountSessionCurrent(owner)) return;
      const args = {
        expectedAccountId: owner.accountId,
        expectedSessionToken: token,
        reclaim: action === 'reclaim',
        reclaimPreview: action === 'preview',
        reviewedCleanup: action === 'reclaim' ? preview?.snapshot : null,
        quotaBytes: action === 'save' ? Math.round(amount * gib) : null,
      };
      if (action === 'preview') {
        const result = await invoke<CleanupPreview>('manage_local_resource_storage', args);
        if (isAccountSessionCurrent(owner)) setPreview(result);
        return;
      }
      setPreview(null);
      const result = await invoke<CopyStorage>('manage_local_resource_storage', args);
      if (!isAccountSessionCurrent(owner)) return;
      setStorage(result);
      setQuota(String(result.quota_bytes / gib));
      if (action === 'save') setMessage('Device quota saved.');
      if (action === 'reclaim') setMessage(`Reclaimed ${(result.reclaimed_bytes / mib).toFixed(1)} MiB.`);
    } catch (cause) {
      if (isAccountSessionCurrent(owner)) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={hideOnlineOnly} onChange={event=>setHideOnlineOnlyResources(event.target.checked)} />
        Hide online-only resources
      </label>
      <p className="text-xs text-text-secondary">Use the Availability filter in Resources to show them when connected.</p>
      <button type="button" disabled={busy} onClick={() => void run('inspect')} className={button}>
        {storage ? 'Refresh device copies' : 'Inspect device copies'}
      </button>
      {storage && <>
        <p>{storage.current_copies} current copies with {(storage.allocated_bytes / mib).toFixed(1)} MiB allocated.</p>
        <p>{(storage.incomplete_copy_reserved_bytes / mib).toFixed(1)} MiB reserved for incomplete copies.</p>
        <p>{storage.retirement_candidates} older copy records awaiting cleanup checks.</p>
        <p className="text-text-secondary">{storage.scope}</p>
        {storage.pending_protected && <p>Pending resource work currently protects retained copies.</p>}
        <label className="block">Current copy quota in GiB (0 = unlimited)
          <input type="number" min="0" max="1024" step="any" value={quota} disabled={busy}
            onChange={event => setQuota(event.target.value)} className="mt-1 block w-full max-w-48 rounded border border-border bg-surface p-1" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void run('save')} className={button}>Save quota</button>
          <button type="button" disabled={busy || storage.pending_protected}
            onClick={() => void run('preview')} className={button}>Preview cleanup</button>
        </div>
        {preview && <div className="space-y-2 rounded border border-border p-2">
          {preview.pending_protected
            ? <p>Pending resource work currently protects retained copies.</p>
            : <p>{preview.files} older files in this batch · up to {(preview.estimated_bytes / mib).toFixed(1)} MiB. LabOS checks each file before removal.</p>}
          <button type="button" disabled={busy || !preview.files || preview.pending_protected}
            onClick={() => void run('reclaim')} className={button}>Reclaim reviewed copies</button>
        </div>}
      </>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={button} onClick={()=>void currentCopies('preview')}>Review current copies</button>
        <button type="button" disabled={busy} className={button} onClick={()=>void currentCopies('resume')}>Resume downloads for released copies</button>
      </div>
      {currentPreview && <div className="space-y-2 rounded border border-border p-2">
        <p>{currentPreview.files} unheld PC copies in this batch · up to {(currentPreview.estimated_bytes / mib).toFixed(1)} MiB.</p>
        <p>LabOS checks the server copy online before removing each local copy. Released copies stay off this PC until downloads are resumed.</p>
        <button type="button" disabled={busy || !currentPreview.files} className={button}
          onClick={()=>void currentCopies('remove')}>Remove reviewed copies from this PC</button>
      </div>}
      {busy && <p role="status">Checking device storage…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="text-status-danger break-words">{error}</p>}
    </div>
  );
}
