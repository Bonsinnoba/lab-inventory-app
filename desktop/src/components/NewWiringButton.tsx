import { useState } from 'react';
import type { Resource } from '../api/resources';
import { createWiringDiagram } from '../api/wiring';

export default function NewWiringButton({ parent, disabled, onCreated }: { parent: Parameters<typeof createWiringDiagram>[1]; disabled: boolean; onCreated: (r: Resource) => void }) {
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const button = 'px-3 py-1.5 border border-border rounded-sm text-sm disabled:opacity-40';
  const create = async () => {
    if (!name?.trim() || busy) return;
    setBusy(true); setError('');
    try { onCreated(await createWiringDiagram(name, parent)); setName(null); } catch (e: any) { setError(String(e.message || e)); }
    setBusy(false);
  };
  if (name === null) return <button type="button" disabled={disabled} className={button} onClick={() => setName('')}>New wiring diagram</button>;
  return <span className="inline-flex items-center gap-1">
    <input autoFocus aria-label="Diagram name" placeholder="Diagram name" className="bg-bg border border-border rounded-sm px-2 py-1.5 text-sm" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') create(); if (e.key === 'Escape') setName(null); }} />
    <button type="button" className={button} disabled={busy || !name.trim()} onClick={create}>Create</button>
    <button type="button" className={button} onClick={() => setName(null)}>Cancel</button>
    {error && <span role="alert" className="text-xs text-status-danger">{error}</span>}
  </span>;
}
