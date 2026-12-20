import { useState } from 'react';
import type { Resource } from '../api/resources';
import { createWiringDiagram } from '../api/wiring';

/** Name prompt for a new wiring diagram. Opened from the toolbar's New menu. */
export default function NewWiringButton({ open, onClose, parent, onCreated }: { open: boolean; onClose: () => void; parent: Parameters<typeof createWiringDiagram>[1]; onCreated: (r: Resource) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const button = 'px-3 py-1.5 border border-border rounded-sm text-sm disabled:opacity-40';
  if (!open) return null;
  const cancel = () => { setName(''); setError(''); onClose(); };
  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true); setError('');
    try { const resource = await createWiringDiagram(name, parent); setName(''); onClose(); onCreated(resource); }
    catch (e: any) { setError(String(e.message || e)); }
    setBusy(false);
  };
  return <div role="group" aria-label="New wiring diagram" className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface p-3">
    <label className="text-sm" htmlFor="new-wiring-name">New wiring diagram</label>
    <input id="new-wiring-name" autoFocus placeholder="Diagram name" className="min-w-[12rem] flex-1 bg-bg border border-border rounded-sm px-2 py-1.5 text-sm" value={name}
      onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') create(); if (e.key === 'Escape') cancel(); }} />
    <button type="button" className={button} disabled={busy || !name.trim()} onClick={create}>Create</button>
    <button type="button" className={button} onClick={cancel}>Cancel</button>
    {error && <span role="alert" className="text-xs text-status-danger">{error}</span>}
  </div>;
}
