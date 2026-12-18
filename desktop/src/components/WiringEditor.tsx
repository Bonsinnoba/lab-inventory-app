import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Resource } from '../api/resources';
import { openWiringDiagram, saveWiringDiagram } from '../api/wiring';
import { PRESETS, presetBoard } from '../lib/wiring-presets';
import { guessType, removeBoard, removePin, wireColor, type Board, type Pin, type PinRef, type PinType, type Side, type WiringDiagram } from '../lib/wiring-format';

const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];
const LIBRARY = 'labos.wiring.myBoards';
const uid = () => crypto.randomUUID();
const readLibrary = (): Board[] => { try { return JSON.parse(localStorage.getItem(LIBRARY) || '[]'); } catch { return []; } };

// A board is never drawn smaller than its pins need.
function sizeOf(b: Board) {
  const n = (s: Side) => b.pins.filter(p => p.side === s).length;
  return {
    w: Math.max(b.width, Math.max(n('top'), n('bottom')) * 48 + 24),
    h: Math.max(b.height, Math.max(n('left'), n('right')) * 22 + 56),
  };
}
function pinPoint(b: Board, p: Pin) {
  const { w, h } = sizeOf(b);
  const same = b.pins.filter(q => q.side === p.side);
  const i = same.indexOf(p);
  if (p.side === 'left' || p.side === 'right') return { x: b.x + (p.side === 'left' ? 0 : w), y: b.y + 42 + i * 22, dx: p.side === 'left' ? -1 : 1, dy: 0 };
  return { x: b.x + (i + 0.5) * (w / same.length), y: b.y + (p.side === 'top' ? 0 : h), dx: 0, dy: p.side === 'top' ? -1 : 1 };
}

export default function WiringEditor({ resource, onClose }: { resource: Resource; onClose: () => void }) {
  const qc = useQueryClient();
  const current = useRef(resource);
  const [doc, setDoc] = useState<WiringDiagram | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [boardId, setBoardId] = useState<string | null>(null);
  const [wireId, setWireId] = useState<string | null>(null);
  const [from, setFrom] = useState<PinRef | null>(null);
  const [zoom, setZoom] = useState(1);
  const [newPins, setNewPins] = useState('');
  const [side, setSide] = useState<Side>('left');
  const [library, setLibrary] = useState(readLibrary);
  const [leaving, setLeaving] = useState(false);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const history = useRef<WiringDiagram[]>([]);
  const lastRemembered = useRef(0);
  const [showList, setShowList] = useState(false);

  useEffect(() => { openWiringDiagram(current.current).then(setDoc).catch(e => setMessage(String(e.message || e))); }, []);

  const remember = () => { if (doc) { history.current = [...history.current.slice(-49), doc]; lastRemembered.current = Date.now(); } };
  // Quick edits in a row (typing a name) share one undo step; drags remember once when they start.
  const change = (next: WiringDiagram, record = true) => {
    if (record && Date.now() - lastRemembered.current > 600) remember();
    setDoc(next); setDirty(true); setLeaving(false); setMessage('');
  };
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    setDoc(prev); setDirty(true); setFrom(null); setMessage('');
    if (!prev.boards.some(b => b.id === boardId)) setBoardId(null);
    if (!prev.wires.some(w => w.id === wireId)) setWireId(null);
  };
  const pinName = (ref: PinRef) => { const b = doc?.boards.find(x => x.id === ref.board); return `${b?.name} ${b?.pins.find(p => p.id === ref.pin)?.name}`; };
  const copyList = async () => {
    try { await navigator.clipboard.writeText((doc?.wires ?? []).map(w => `${pinName(w.from)} -> ${pinName(w.to)}${w.label ? ` (${w.label})` : ''}`).join('\n')); setMessage('Wiring list copied'); }
    catch { setMessage('Could not copy the list'); }
  };
  const save = async () => {
    if (!doc || busy || !dirty) return;
    setBusy(true);
    try {
      current.current = await saveWiringDiagram(current.current, doc);
      setDirty(false); setMessage('Saved'); qc.invalidateQueries({ queryKey: ['resources'] });
    } catch (e: any) { setMessage(String(e.message || e)); }
    setBusy(false);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      if (e.key === 'Escape') setFrom(null);
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const board = doc?.boards.find(b => b.id === boardId);
  const wire = doc?.wires.find(w => w.id === wireId);
  const editBoard = (patch: Partial<Board>) => doc && board && change({ ...doc, boards: doc.boards.map(b => b.id === board.id ? { ...b, ...patch } : b) });
  const place = (source?: Board) => {
    if (!doc) return;
    const n = doc.boards.length;
    const next: Board = { ...(source ?? { name: 'New board', width: 160, height: 100, pins: [] as Pin[] }), id: uid(), x: 60 + (n % 4) * 240, y: 60 + Math.floor(n / 4) * 220, pins: (source?.pins ?? []).map(p => ({ ...p, id: uid() })) } as Board;
    change({ ...doc, boards: [...doc.boards, next] }); setBoardId(next.id); setWireId(null);
  };
  const addPins = () => {
    const names = newPins.split(',').map(s => s.trim()).filter(Boolean);
    if (board && names.length) { editBoard({ pins: [...board.pins, ...names.map(name => ({ id: uid(), name, side }))] }); setNewPins(''); }
  };
  const keep = () => {
    if (!board) return;
    const next = [...library.filter(b => b.name !== board.name), board];
    try { localStorage.setItem(LIBRARY, JSON.stringify(next)); setLibrary(next); setMessage('Added to My boards'); } catch { setMessage('Could not store the board on this PC'); }
  };
  const clickPin = (b: Board, p: Pin) => {
    if (!doc) return;
    const to = { board: b.id, pin: p.id };
    if (!from) return setFrom(to);
    setFrom(null);
    const same = (a: PinRef, z: PinRef) => a.board === z.board && a.pin === z.pin;
    if (same(from, to)) return;
    if (doc.wires.some(w => (same(w.from, from) && same(w.to, to)) || (same(w.from, to) && same(w.to, from)))) return setMessage('Those pins are already wired');
    const first = doc.boards.find(x => x.id === from.board)!.pins.find(x => x.id === from.pin)!;
    const id = uid();
    change({ ...doc, wires: [...doc.wires, { id, from, to, color: wireColor(first, p) }] });
    setWireId(id); setBoardId(null);
  };
  const point = (ref: PinRef) => { const b = doc!.boards.find(x => x.id === ref.board)!; return pinPoint(b, b.pins.find(p => p.id === ref.pin)!); };

  const button = 'px-2 py-1 border border-border rounded-sm text-xs disabled:opacity-40';
  const field = 'bg-bg border border-border rounded-sm px-2 py-1 text-xs min-w-0';
  const width = Math.max(1200, ...(doc?.boards.map(b => b.x + sizeOf(b).w + 300) ?? []));
  const height = Math.max(800, ...(doc?.boards.map(b => b.y + sizeOf(b).h + 300) ?? []));

  return (
    <div role="dialog" aria-label="Wiring diagram" className="fixed inset-0 z-50 flex flex-col bg-bg text-text-primary">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-border bg-surface">
        <strong className="text-sm mr-auto truncate">{resource.name.replace(/\.wiring\.json$/i, '')}</strong>
        <span role="status" className="text-xs text-text-secondary">{from ? 'Click a second pin, or press Esc' : message || (dirty ? 'Unsaved changes' : '')}</span>
        <button className={button} disabled={!doc} onClick={() => place()}>Add board</button>
        <select aria-label="Standard boards" className={field} value="" disabled={!doc} onChange={e => { const p = PRESETS.find(x => x.name === e.target.value); if (p) place(presetBoard(p)); }}><option value="">Standard boards</option>{PRESETS.map(p => <option key={p.name}>{p.name}</option>)}</select>
        {library.length > 0 && <select className={field} value="" disabled={!doc} onChange={e => place(library.find(b => b.name === e.target.value))}><option value="">My boards</option>{library.map(b => <option key={b.name}>{b.name}</option>)}</select>}
        <button className={button} disabled={!doc} onClick={undo}>Undo</button>
        <button className={button} disabled={!doc} aria-pressed={showList} onClick={() => setShowList(v => !v)}>Wiring list</button>
        <button className={button} aria-label="Zoom out" onClick={() => setZoom(z => Math.max(0.4, z - 0.2))}>−</button>
        <button className={button} aria-label="Zoom in" onClick={() => setZoom(z => Math.min(2, z + 0.2))}>+</button>
        <button className={button} disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        <button className={button} onClick={() => (dirty && !leaving ? setLeaving(true) : onClose())}>{leaving ? 'Discard changes and close' : 'Close'}</button>
      </div>
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 overflow-auto">
          <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} className="touch-none select-none">
            {doc?.boards.map(b => { const { w, h } = sizeOf(b); return (
              <g key={b.id}>
                <rect x={b.x} y={b.y} width={w} height={h} rx={6} className="fill-current text-surface-raised cursor-move" stroke={b.id === boardId ? '#2563eb' : '#6b7280'}
                  onPointerDown={e => { const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: b.id, dx: (e.clientX - r.left) / zoom - b.x, dy: (e.clientY - r.top) / zoom - b.y }; remember(); setBoardId(b.id); setWireId(null); }}
                  onPointerMove={e => { const d = drag.current; if (d?.id !== b.id) return; const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); const x = Math.max(20, Math.round((e.clientX - r.left) / zoom - d.dx)), y = Math.max(20, Math.round((e.clientY - r.top) / zoom - d.dy)); if (x !== b.x || y !== b.y) change({ ...doc, boards: doc.boards.map(o => o.id === b.id ? { ...o, x, y } : o) }, false); }}
                  onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
                <text x={b.x + w / 2} y={b.y + 20} textAnchor="middle" fontSize={13} fontWeight={600} className="fill-current pointer-events-none">{b.name}</text>
              </g>); })}
            {doc?.wires.map(w => { const a = point(w.from), z = point(w.to); const d = `M${a.x} ${a.y} C${a.x + a.dx * 70} ${a.y + a.dy * 70} ${z.x + z.dx * 70} ${z.y + z.dy * 70} ${z.x} ${z.y}`; return (
              <g key={w.id} className="cursor-pointer" onClick={() => { setWireId(w.id); setBoardId(null); }}>
                <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
                <path d={d} fill="none" stroke={w.color} strokeWidth={w.id === wireId ? 4 : 2} />
                {w.label && <text x={(a.x + z.x) / 2 + (a.dx + z.dx) * 26} y={(a.y + z.y) / 2 + (a.dy + z.dy) * 26} fontSize={11} textAnchor="middle" className="fill-current">{w.label}</text>}
              </g>); })}
            {doc?.boards.map(b => b.pins.map(p => { const at = pinPoint(b, p); return (
              <g key={p.id} className="cursor-crosshair" onClick={() => clickPin(b, p)}>
                <circle cx={at.x} cy={at.y} r={6} fill={from?.pin === p.id ? '#f59e0b' : '#9ca3af'} />
                <text x={at.x - at.dx * 10} y={at.y - at.dy * 14 + 4} textAnchor={at.dx < 0 ? 'start' : at.dx > 0 ? 'end' : 'middle'} fontSize={11} className="fill-current">{p.name}</text>
              </g>); }))}
          </svg>
        </div>
        {(board || wire || showList) && doc && <aside className="w-72 overflow-y-auto border-l border-border bg-surface p-3 space-y-2">
          {board && <>
            <input aria-label="Board name" className={`${field} w-full`} value={board.name} onChange={e => e.target.value && editBoard({ name: e.target.value })} />
            <div className="flex gap-2">{(['width', 'height'] as const).map(k => <label key={k} className="text-xs flex-1">{k}<input type="number" min={80} step={20} className={`${field} w-full`} value={board[k]} onChange={e => editBoard({ [k]: Math.max(80, Number(e.target.value) || 80) })} /></label>)}</div>
            <div className="flex gap-1">
              <input aria-label="New pin names" placeholder="VCC, GND, SDA" className={`${field} flex-1`} value={newPins} onChange={e => setNewPins(e.target.value)} onKeyDown={e => e.key === 'Enter' && addPins()} />
              <select aria-label="Side for new pins" className={field} value={side} onChange={e => setSide(e.target.value as Side)}>{SIDES.map(s => <option key={s}>{s}</option>)}</select>
              <button className={button} onClick={addPins}>Add</button>
            </div>
            {board.pins.map(p => { const set = (patch: Partial<Pin>) => editBoard({ pins: board.pins.map(q => q.id === p.id ? { ...q, ...patch } : q) }); return (
              <div key={p.id} className="flex gap-1">
                <input aria-label="Pin name" className={`${field} flex-1`} value={p.name} onChange={e => e.target.value && set({ name: e.target.value })} />
                <select aria-label="Pin type" className={field} value={p.type ?? guessType(p.name)} onChange={e => set({ type: e.target.value as PinType })}><option>power</option><option>ground</option><option>signal</option></select>
                <select aria-label="Pin side" className={field} value={p.side} onChange={e => set({ side: e.target.value as Side })}>{SIDES.map(s => <option key={s}>{s}</option>)}</select>
                <button className={button} aria-label={`Remove ${p.name} and its wires`} onClick={() => { setFrom(null); change(removePin(doc, { board: board.id, pin: p.id })); }}>×</button>
              </div>); })}
            <button className={button} onClick={keep}>Save to My boards</button>{' '}
            <button className={button} onClick={() => { setFrom(null); setBoardId(null); change(removeBoard(doc, board.id)); }}>Delete board and its wires</button>
          </>}
          {showList && !board && !wire && <>
            <div className="flex items-center gap-2"><strong className="text-xs mr-auto">{doc.wires.length} wires</strong><button className={button} disabled={!doc.wires.length} onClick={copyList}>Copy list</button></div>
            {doc.wires.length === 0 && <p className="text-xs text-text-secondary">Click one pin, then another, to add a wire.</p>}
            {doc.wires.map(w => <button key={w.id} className="flex w-full items-center gap-2 text-left text-xs py-1 border-b border-border" onClick={() => setWireId(w.id)}><span aria-hidden className="inline-block w-3 h-3 rounded-full shrink-0" style={{ background: w.color }} /><span>{pinName(w.from)} → {pinName(w.to)}{w.label ? ` (${w.label})` : ''}</span></button>)}
          </>}
          {wire && <>
            <label className="text-xs block">Colour <input type="color" value={wire.color} onChange={e => change({ ...doc, wires: doc.wires.map(w => w.id === wire.id ? { ...w, color: e.target.value } : w) })} /></label>
            <input aria-label="Wire label" placeholder="Label (optional)" className={`${field} w-full`} value={wire.label ?? ''} onChange={e => change({ ...doc, wires: doc.wires.map(w => w.id === wire.id ? { ...w, label: e.target.value } : w) })} />
            <button className={button} onClick={() => { setWireId(null); change({ ...doc, wires: doc.wires.filter(w => w.id !== wire.id) }); }}>Delete wire</button>
          </>}
        </aside>}
      </div>
    </div>
  );
}
