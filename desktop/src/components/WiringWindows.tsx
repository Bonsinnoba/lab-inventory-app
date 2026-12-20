import { createContext, useCallback, useContext, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircuitBoard, Maximize2, Minimize2, Minus, Moon, Sun, X } from 'lucide-react';
import type { Resource } from '../api/resources';
import WiringEditor from './WiringEditor';
import { normalizeTheme, resolvedThemeMode } from '../lib/themes';

type Rect = { x: number; y: number; width: number; height: number };
type Edge = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
type WindowEntry = { resource: Resource; minimized: boolean; offset: number; order: number };
const OpenContext = createContext<((resource: Resource) => void) | null>(null);
const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
function clampRect(rect: Rect): Rect {
  const { width: vw, height: vh } = viewport();
  const gap = Math.min(8, vw / 10, vh / 10);
  const width = Math.min(Math.max(480, rect.width), Math.max(1, vw - gap * 2));
  const height = Math.min(Math.max(340, rect.height), Math.max(1, vh - gap * 2));
  return { width, height, x: Math.max(gap, Math.min(rect.x, vw - width - gap)), y: Math.max(gap, Math.min(rect.y, vh - height - gap)) };
}
function initialRect(offset = 0): Rect {
  const { width, height } = viewport();
  const w = Math.min(1120, width - 32), h = Math.min(740, height - 48);
  return clampRect({ x: (width - w) / 2 + (offset % 4) * 20, y: (height - h) / 2 + (offset % 4) * 16, width: w, height: h });
}

export function useOpenWiringWindow() {
  const open = useContext(OpenContext);
  if (!open) throw new Error('Wiring windows require the workspace provider');
  return open;
}

function WiringWindow({ entry, zIndex, onActivate, onMinimize, onClose, onSaved }: {
  entry: WindowEntry; zIndex: number; onActivate: () => void; onMinimize: () => void;
  onClose: () => void; onSaved: (resource: Resource) => void;
}) {
  const [rect, setRect] = useState(() => initialRect(entry.offset));
  const [expanded, setExpanded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [closing, setClosing] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => { try { const saved = localStorage.getItem('labos.wiring.theme'); if (saved === 'light' || saved === 'dark') return saved; return resolvedThemeMode(normalizeTheme(JSON.parse(localStorage.getItem('lab-inventory-theme') || 'null'))); } catch { return 'dark'; } });
  const saveRef = useRef<(() => Promise<boolean>) | null>(null);
  const undoRef = useRef<(() => void) | null>(null);
  const [saving, setSaving] = useState(false);
  const previousRect = useRef<Rect | null>(null);
  const section = useRef<HTMLElement>(null);
  const gesture = useRef<{ x: number; y: number; rect: Rect; edge: Edge | 'move' } | null>(null);
  const name = entry.resource.name.replace(/\.wiring\.json$/i, '');
  useEffect(() => {
    const resize = () => setRect(value => expanded ? clampRect({ x: 8, y: 8, width: window.innerWidth - 16, height: window.innerHeight - 16 }) : clampRect(value));
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [expanded]);
  const start = (event: ReactPointerEvent<HTMLElement>, edge: Edge | 'move') => {
    if (event.button !== 0 || (edge === 'move' && (event.target as HTMLElement).closest('button, input, select, a'))) return;
    event.preventDefault();
    if (edge === 'move') event.currentTarget.focus({ preventScroll: true });
    else section.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { x: event.clientX, y: event.clientY, rect, edge };
  };
  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current) return;
    const dx = event.clientX - current.x, dy = event.clientY - current.y;
    const next = { ...current.rect };
    if (current.edge === 'move') { next.x += dx; next.y += dy; }
    else {
      if (current.edge.includes('e')) next.width += dx;
      if (current.edge.includes('s')) next.height += dy;
      if (current.edge.includes('w')) { next.width -= dx; next.x += dx; }
      if (current.edge.includes('n')) { next.height -= dy; next.y += dy; }
      const clamped = clampRect(next);
      if (current.edge.includes('w')) clamped.x = Math.max(8, current.rect.x + current.rect.width - clamped.width);
      if (current.edge.includes('n')) clamped.y = Math.max(8, current.rect.y + current.rect.height - clamped.height);
      setRect(clampRect(clamped));
      return;
    }
    setRect(clampRect(next));
  };
  const end = (event: ReactPointerEvent<HTMLElement>) => {
    gesture.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const toggleExpanded = () => {
    if (expanded) { setRect(clampRect(previousRect.current ?? initialRect())); setExpanded(false); }
    else { previousRect.current = rect; setRect(clampRect({ x: 8, y: 8, width: window.innerWidth - 16, height: window.innerHeight - 16 })); setExpanded(true); }
  };
  const close = async () => {
    if (closing) return;
    if (!dirty) { onClose(); return; }
    setClosing(true);
    const saved = await saveRef.current?.() ?? false;
    setClosing(false);
    if (saved) onClose();
  };
  const toggleTheme = () => setTheme(value => {
    const next = value === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('labos.wiring.theme', next); } catch { /* preference is optional */ }
    return next;
  });
  const saveNow = async () => {
    if (saving || closing) return;
    setSaving(true);
    try { await saveRef.current?.(); } finally { setSaving(false); }
  };
  const pointer = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };
  return <section ref={section} data-wiring-window={entry.resource.id} role="dialog" aria-modal="false" aria-label={`Wiring editor for ${name}`} tabIndex={-1}
    className={`wiring-window-theme-${theme} fixed flex min-h-0 min-w-0 flex-col rounded-xl border border-border bg-surface text-text-primary shadow-2xl outline-none`}
    style={{ display: entry.minimized ? 'none' : undefined, left: rect.x, top: rect.y, width: rect.width, height: rect.height, zIndex }}
    onPointerDownCapture={event => { onActivate(); if (!(event.target as Element).closest('button,input,select,textarea,a,[tabindex]')) section.current?.focus({ preventScroll: true }); }}
    onFocusCapture={onActivate}>
    <header tabIndex={0} aria-label="Move wiring window with arrow keys. Hold Shift to resize." className="flex min-h-10 shrink-0 cursor-move touch-none items-center gap-2 rounded-t-xl border-b border-border px-2 focus-visible:ring-2 focus-visible:ring-accent"
      onPointerDown={event => start(event, 'move')} {...pointer}
      onDoubleClick={event => { if (!(event.target as HTMLElement).closest('button')) toggleExpanded(); }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return;
        const delta: Record<string, [number, number]> = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
        const d = delta[event.key]; if (!d) return; event.preventDefault();
        setRect(value => clampRect(event.shiftKey ? { ...value, width: value.width + d[0], height: value.height + d[1] } : { ...value, x: value.x + d[0], y: value.y + d[1] }));
      }}>
      <CircuitBoard size={16} className="shrink-0 text-accent" />
      <h2 className="min-w-0 flex-1 truncate text-xs font-semibold">{name}<span className="ml-2 font-normal text-text-secondary">{closing ? 'Saving before close…' : dirty ? 'Unsaved changes' : 'Wiring editor'}</span></h2>
      <button type="button" aria-label="Undo" title="Undo" className="rounded px-2 py-1 text-xs hover:bg-surface-raised disabled:opacity-50" disabled={closing} onClick={() => undoRef.current?.()}>Undo</button>
      <button type="button" aria-label={saving ? 'Saving wiring editor' : 'Save wiring editor'} title={dirty ? 'Save' : 'Saved'} className="rounded px-2 py-1 text-xs hover:bg-surface-raised disabled:opacity-50" disabled={saving || closing || !dirty} onClick={() => void saveNow()}>{saving ? 'Saving…' : 'Save'}</button>
      <button type="button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} editor theme`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} className="rounded p-1.5 hover:bg-surface-raised" onClick={toggleTheme}>{theme === 'dark' ? <Sun size={15}/> : <Moon size={15}/>}</button>
      <button type="button" aria-label="Minimize wiring editor" title="Minimize" className="rounded p-1.5 hover:bg-surface-raised" onClick={onMinimize}><Minus size={15}/></button>
      <button type="button" aria-label={expanded ? 'Restore window size' : 'Expand wiring editor'} title={expanded ? 'Restore size' : 'Expand'} className="rounded p-1.5 hover:bg-surface-raised" onClick={toggleExpanded}>{expanded ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
      <button type="button" aria-label={closing ? 'Saving wiring editor' : 'Save and close wiring editor'} title={dirty ? 'Save and close' : 'Close'} className="rounded p-1.5 hover:bg-surface-raised disabled:opacity-50" disabled={closing} onClick={() => void close()}><X size={15}/></button>
    </header>
    <WiringEditor resource={entry.resource} onDirtyChange={setDirty} onResourceSaved={onSaved} onSaveReady={save => { saveRef.current = save; }} onUndoReady={undo => { undoRef.current = undo; }} />
    {!expanded && (['n','ne','e','se','s','sw','w','nw'] as Edge[]).map(edge => <div key={edge} aria-hidden="true" className="absolute touch-none" style={{ cursor: `${edge}-resize`, ...(edge.includes('n') ? { top: -3 } : edge.includes('s') ? { bottom: -3 } : { top: 10, bottom: 10 }), ...(edge.includes('w') ? { left: -3 } : edge.includes('e') ? { right: -3 } : { left: 10, right: 10 }), ...(edge.length === 2 ? { width: 12, height: 12 } : edge === 'n' || edge === 's' ? { height: 6 } : { width: 6 }) }} onPointerDown={event => start(event, edge)} {...pointer} />)}
  </section>;
}

export function WiringWindowsProvider({ children }: { children: ReactNode }) {
  const [windows, setWindows] = useState<WindowEntry[]>([]);
  const sequence = useRef(0);
  const open = useCallback((resource: Resource) => {
    const order = ++sequence.current;
    setWindows(current => {
      const existing = current.find(item => item.resource.id === resource.id);
      if (existing) return current.map(item => item === existing ? { ...item, minimized: false, order } : item);
      return [...current, { resource, minimized: false, offset: current.length, order }];
    });
  }, []);
  const activate = (id: string) => {
    const order = ++sequence.current;
    setWindows(current => {
      const selected = current.find(item => item.resource.id === id);
      if (!selected || current.every(item => item.order <= selected.order)) return current;
      return current.map(item => item === selected ? { ...item, order } : item);
    });
  };
  const ranks = new Map([...windows].sort((a, b) => a.order - b.order).map((item, index) => [item.resource.id, index]));
  return <OpenContext.Provider value={open}>
    {children}
    {createPortal(<>
    {windows.map(entry => <WiringWindow key={entry.resource.id} entry={entry} zIndex={150 + (ranks.get(entry.resource.id) ?? 0)}
      onActivate={() => activate(entry.resource.id)}
      onMinimize={() => setWindows(current => current.map(item => item.resource.id === entry.resource.id ? { ...item, minimized: true } : item))}
      onClose={() => setWindows(current => current.filter(item => item.resource.id !== entry.resource.id))}
      onSaved={resource => setWindows(current => current.map(item => item.resource.id === resource.id ? { ...item, resource } : item))} />)}
    {windows.some(item => item.minimized) && <div className="fixed bottom-3 left-1/2 z-[155] flex max-w-[90vw] -translate-x-1/2 flex-wrap gap-2 rounded-xl border border-border bg-surface p-2 shadow-xl" aria-label="Minimized wiring editors">
      {windows.filter(item => item.minimized).map(item => <button key={item.resource.id} type="button" className="flex items-center gap-2 rounded-lg border border-accent px-3 py-2 text-xs text-accent" onClick={() => open(item.resource)}><CircuitBoard size={16}/>Restore {item.resource.name.replace(/\.wiring\.json$/i, '')}</button>)}
    </div>}
    </>, document.body)}
  </OpenContext.Provider>;
}
