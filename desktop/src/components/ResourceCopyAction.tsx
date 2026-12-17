import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DownloadCloud, Loader2, Trash2 } from 'lucide-react';
import { changeDeviceResourceCopy } from '../api/resource-replication';
import type { Resource } from '../api/resources';
import { useToast } from '../contexts/ToastContext';

export default function ResourceCopyAction({ resource, reachable, onDelete, className = '' }: {
  resource: Resource;
  reachable: boolean;
  onDelete?: () => Promise<void>;
  className?: string;
}) {
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const released = resource.local_copy?.state === 'released';
  const local = !!resource.local_file_available && (resource.kind === 'file' || !!resource.local_media_filename);

  async function run(action: 'remove' | 'restore' | 'delete') {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    setProgress(null);
    try {
      if (action === 'delete') await onDelete?.();
      else {
        await changeDeviceResourceCopy(resource.id, action, setProgress);
        showToast(action === 'restore' ? 'Available on this PC' : 'Removed from this PC');
      }
      setOpen(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (action === 'restore') showToast(message, 'error');
      else setError(message);
    } finally {
      setBusy(false);
      running.current = false;
    }
  }

  if (!released && !local && !onDelete) return null;
  const label = released ? `Restore ${resource.name} to this device` : `Remove or delete ${resource.name}`;
  return <div className={className} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <button type="button" aria-label={label} title={progress !== null && busy ? `Restoring… ${progress}%` : label}
      disabled={busy || (released && !reachable)} onClick={() => {
        if (released) void run('restore');
        else { setError(''); setOpen(true); }
      }} className="rounded-sm border border-border bg-surface-raised p-1.5 hover:border-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-50">
      {busy ? <Loader2 size={14} className="animate-spin" /> : released ? <DownloadCloud size={14} /> : <Trash2 size={14} />}
    </button>
    {released && busy && <span role="status" className="sr-only">{progress === null ? 'Starting restore' : `Restoring ${progress}%`}</span>}
    {open && <CopyDialog resource={resource} local={local} reachable={reachable} canDelete={!!onDelete}
      busy={busy} error={error} close={() => setOpen(false)} run={run} />}
  </div>;
}

function CopyDialog({ resource, local, reachable, canDelete, busy, error, close, run }: {
  resource: Resource; local: boolean; reachable: boolean; canDelete: boolean; busy: boolean;
  error: string; close: () => void; run: (action: 'remove' | 'delete') => Promise<void>;
}) {
  const heading = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);
  return createPortal(<dialog ref={dialog} role="alertdialog" aria-labelledby={heading} aria-describedby={description}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}
    className="m-auto w-11/12 max-w-md space-y-4 rounded-lg border border-border bg-surface p-5 text-text-primary backdrop:bg-black/70">
      <h3 id={heading} className="break-words text-lg font-semibold">{resource.name}</h3>
      <p id={description} className="text-sm text-text-secondary">
        {local ? 'Remove the copy on this PC and keep the resource on the server.' : 'Delete the shared resource permanently? This cannot be undone.'}
        {local && canDelete && ' Deleting from LabOS permanently removes the shared resource.'}
      </p>
      {local && !reachable && <p className="text-sm text-text-secondary">Connect to the lab server to verify the file before removing it.</p>}
      {error && <p role="alert" className="break-words text-sm text-status-danger">{error}</p>}
      {busy && <p role="status" className="text-sm text-text-secondary">Working…</p>}
      <div className="flex flex-wrap justify-end gap-2 text-sm">
        <button type="button" autoFocus disabled={busy} onClick={close} className="rounded border border-border px-3 py-2">Cancel</button>
        {local && <button type="button" disabled={busy || !reachable || resource.local_file_pending} onClick={() => void run('remove')}
          className="rounded border border-accent px-3 py-2 text-accent disabled:opacity-50">Remove from this device</button>}
        {canDelete && <button type="button" disabled={busy} onClick={() => void run('delete')}
          className="rounded bg-status-danger px-3 py-2 text-white disabled:opacity-50">Delete from LabOS</button>}
      </div>
      {resource.local_file_pending && <p className="text-sm text-text-secondary">Sync this file before removing it from this PC.</p>}
  </dialog>, document.body);
}
