import { useEffect, useMemo, useRef, useState, type WheelEvent as ReactWheelEvent } from 'react';
import { Grid } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { getAllResources, getResourceText, isLocalResourceRuntime, listMarkdownSavedVersions, readMarkdownSavedVersion, saveResourceText, uploadFile, type MarkdownSavedVersion, type Resource } from '../api/resources';
import { openWiringDiagram, saveWiringDiagram } from '../api/wiring';
import { PRESETS, presetBoard } from '../lib/wiring-presets';
import { endpointKey, endpointLabel, guessType, isJunctionRef, joinWireToPoint, junctionLabel, NOTE_COLOR_HEX, NOTE_MAX, NOTE_MAX_COUNT, NOTE_MIN_HEIGHT, NOTE_MIN_WIDTH, NOTE_DEFAULT_HEIGHT, NOTE_DEFAULT_WIDTH, removeBoard, removeJunction, removePin, removeWire, splitWireAtPoint, validate, wireColor, wrapNoteText, type Board, type Junction, type NoteColor, type Pin, type PinRef, type PinType, type Side, type WiringDiagram, type WiringNote, type WireEndpoint } from '../lib/wiring-format';
import { nearestPointOnRoute, orthogonalPath, orthogonalPathWithBridges, pointAlongRoute, routeLength, routeWire, wireLabelAnchor, type PinPosition, type RoutePoint } from '../lib/wiring-routing';
import { separateWireLanes } from '../lib/wiring-lanes';
import { printWiringSvg, saveBlob, wiringCsv, wiringExportName, wiringMarkdown, wiringPng, wiringSvg } from '../lib/wiring-export';
import { deriveWiringNets, setWiringNet, wiringChecks } from '../lib/wiring-nets';
import { importWiringText, wiringText } from '../lib/wiring-text';
import { parseSingleWiringBoard, parseWiringBoardLibrary, serializeSingleWiringBoard, serializeWiringBoardLibrary, WIRING_LIBRARY_SUFFIX } from '../lib/wiring-library';
import { describeWiringDiff, diffWiringDiagrams } from '../lib/wiring-history';
import { loadWiringBenchProgress, saveWiringBenchProgress, wiringBenchColorName, wiringBenchSteps } from '../lib/wiring-bench';
import { captureAccountSession } from '../api/auth';

const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];
const NOTE_COLORS: NoteColor[] = ['yellow', 'blue', 'green', 'red', 'grey'];
const LIBRARY = 'labos.wiring.myBoards';
const SNAP = 24;
const uid = () => crypto.randomUUID();
const readLibrary = (): Board[] => { try { return JSON.parse(localStorage.getItem(LIBRARY) || '[]'); } catch { return []; } };

// A board is never drawn smaller than its pins need.
function sizeOf(b: Board) {
  const n = (s: Side) => b.pins.filter(p => p.side === s).length;
  const widestPinName = Math.max(0, ...b.pins.map(p => p.name.length * 6.5));
  return {
    w: Math.max(b.width, Math.max(n('top'), n('bottom')) * 48 + 24, widestPinName + 48),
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
const isLightHex = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 150; };

type DragItem = { kind: 'board' | 'note' | 'junction'; id: string };

export default function WiringEditor({ resource, onDirtyChange, onResourceSaved, onSaveReady }: { resource: Resource; onDirtyChange: (dirty: boolean) => void; onResourceSaved?: (resource: Resource) => void; onSaveReady?: (save: () => Promise<boolean>) => void }) {
  const qc = useQueryClient();
  const benchOwnerId = captureAccountSession()?.accountId ?? 'local';
  const current = useRef(resource);
  const [doc, setDoc] = useState<WiringDiagram | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [boardId, setBoardId] = useState<string | null>(null);
  const [wireId, setWireId] = useState<string | null>(null);
  const [junctionId, setJunctionId] = useState<string | null>(null);
  const [noteId, setNoteId] = useState<string | null>(null);
  const [selectedBoardIds, setSelectedBoardIds] = useState<string[]>([]);
  const [selectedJunctionIds, setSelectedJunctionIds] = useState<string[]>([]);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [noteDraft, setNoteDraft] = useState<{ id: string; text: string } | null>(null);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [showGrid, setShowGrid] = useState(() => { try { return localStorage.getItem('labos.wiring.showGrid') !== 'false'; } catch { return true; } });
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [showMetadata, setShowMetadata] = useState(false);
  const [hoveredPin, setHoveredPin] = useState<PinRef | null>(null);
  const [hoveredJunctionId, setHoveredJunctionId] = useState<string | null>(null);
  const [from, setFrom] = useState<WireEndpoint | null>(null);
  const [zoom, setZoom] = useState(1);
  const [newPins, setNewPins] = useState('');
  const [side, setSide] = useState<Side>('left');
  const [library, setLibrary] = useState(readLibrary);
  const editorRoot = useRef<HTMLDivElement>(null);
  const drag = useRef<{ items: DragItem[]; dx: number; dy: number; origins: Record<string, { x: number; y: number }>; primary: string } | null>(null);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const resize = useRef<{ id: string } | null>(null);
  const noteResize = useRef<{ id: string } | null>(null);
  const spaceHeld = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const routeCache = useRef(new Map<string, RoutePoint[]>());
  const dragContext = useRef<{ boards: Set<string>; junctions: Set<string> } | null>(null);
  const [rerouteTick, setRerouteTick] = useState(0);
  const history = useRef<WiringDiagram[]>([]);
  const lastRemembered = useRef(0);
  const editVersion = useRef(0);
  const [showList, setShowList] = useState(false);
  const [showChecks, setShowChecks] = useState(false);
  const [importDialog, setImportDialog] = useState(false);
  const [importValue, setImportValue] = useState('');
  const [importPreview, setImportPreview] = useState<ReturnType<typeof importWiringText> | null>(null);
  const [showBoardLibrary, setShowBoardLibrary] = useState(false);
  const [libraryResources, setLibraryResources] = useState<Resource[]>([]);
  const [resourceFolders, setResourceFolders] = useState<Resource[]>([]);
  const [sharedLibrary, setSharedLibrary] = useState<Resource | null>(null);
  const [sharedBoards, setSharedBoards] = useState<Board[]>([]);
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryFolder, setLibraryFolder] = useState('');
  const [libraryBoardId, setLibraryBoardId] = useState('');
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [libraryDirty, setLibraryDirty] = useState(false);
  const [libraryMessage, setLibraryMessage] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyVersions, setHistoryVersions] = useState<MarkdownSavedVersion[]>([]);
  const [historyDiagrams, setHistoryDiagrams] = useState<Record<string, WiringDiagram>>({});
  const [historyBeforeId, setHistoryBeforeId] = useState('');
  const [historyAfterId, setHistoryAfterId] = useState('');
  const [showBench, setShowBench] = useState(false);
  const [benchDone, setBenchDone] = useState<string[]>(() => loadWiringBenchProgress(resource.id, benchOwnerId));
  const [benchIndex, setBenchIndex] = useState(0);
  const [wakeLockAvailable, setWakeLockAvailable] = useState(false);
  const [benchProgressSaved, setBenchProgressSaved] = useState(true);

  useEffect(() => { openWiringDiagram(current.current).then(setDoc).catch(e => setMessage(String(e.message || e))); }, []);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { setBenchProgressSaved(saveWiringBenchProgress(resource.id, benchOwnerId, benchDone)); }, [resource.id, benchOwnerId, benchDone]);
  useEffect(() => {
    const wakeLockApi = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> } }).wakeLock;
    if (!showBench || !wakeLockApi) { setWakeLockAvailable(false); return; }
    let cancelled = false;
    let lock: WakeLockSentinel | null = null;
    void wakeLockApi.request('screen').then(value => { if (cancelled) void value.release(); else { lock = value; setWakeLockAvailable(true); } }).catch(() => setWakeLockAvailable(false));
    return () => { cancelled = true; setWakeLockAvailable(false); if (lock) void lock.release(); };
  }, [showBench]);

  const remember = () => { if (doc) { history.current = [...history.current.slice(-49), doc]; lastRemembered.current = Date.now(); } };
  // Quick edits in a row (typing a name) share one undo step; drags remember once when they start.
  const change = (next: WiringDiagram, record = true) => {
    editVersion.current++;
    if (record && Date.now() - lastRemembered.current > 600) remember();
    setDoc(next); setDirty(true); setMessage('');
  };
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    editVersion.current++; setDoc(prev); setDirty(true); setFrom(null); setNoteDraft(null); setMessage('');
    if (!prev.boards.some(b => b.id === boardId)) setBoardId(null);
    if (!prev.wires.some(w => w.id === wireId)) setWireId(null);
    if (!(prev.junctions ?? []).some(j => j.id === junctionId)) setJunctionId(null);
    if (!(prev.notes ?? []).some(n => n.id === noteId)) setNoteId(null);
  };
  const pinName = (ref: PinRef) => { const b = doc?.boards.find(x => x.id === ref.board); return `${b?.name} ${b?.pins.find(p => p.id === ref.pin)?.name}`; };
  const endName = (end: WireEndpoint) => doc ? endpointLabel(doc, end) : '';
  const copyList = async () => {
    try { await navigator.clipboard.writeText((doc?.wires ?? []).map(w => `${endName(w.from)} -> ${endName(w.to)}${w.label ? ` (${w.label})` : ''}`).join('\n')); setMessage('Wiring list copied'); }
    catch { setMessage('Could not copy the list'); }
  };
  const save = async (): Promise<boolean> => {
    if (!doc) return false;
    if (!dirty) return true;
    if (busy) return false;
    const savingVersion = editVersion.current;
    setBusy(true);
    try {
      current.current = await saveWiringDiagram(current.current, doc);
      onResourceSaved?.(current.current);
      const allEditsSaved = editVersion.current === savingVersion;
      setDirty(!allEditsSaved); setMessage(allEditsSaved ? 'Saved' : 'More changes are still unsaved'); qc.invalidateQueries({ queryKey: ['resources'] });
      return allEditsSaved;
    } catch (e: any) { setMessage(String(e.message || e)); return false; }
    finally { setBusy(false); }
  };
  useEffect(() => { onSaveReady?.(save); });
  useEffect(() => { try { localStorage.setItem('labos.wiring.showGrid', String(showGrid)); } catch { /* preference is optional */ } }, [showGrid]);
  const openHistory = async () => {
    setShowHistory(true); setHistoryError('');
    if (!isLocalResourceRuntime()) { setHistoryVersions([]); setHistoryError('Saved diagram versions are available on the authoring PC.'); return; }
    setHistoryBusy(true);
    try { setHistoryVersions(await listMarkdownSavedVersions(resource.id)); }
    catch (e: any) { setHistoryError(String(e.message || e)); setHistoryVersions([]); }
    finally { setHistoryBusy(false); }
  };
  const inspectHistoryVersion = async (version: MarkdownSavedVersion, position: 'before' | 'after') => {
    setHistoryBusy(true); setHistoryError('');
    try { const text = await readMarkdownSavedVersion(resource.id, version.change_id); const parsed = JSON.parse(text) as unknown; const next = validate(parsed); setHistoryDiagrams(values => ({ ...values, [version.change_id]: next })); if (position === 'before') setHistoryBeforeId(version.change_id); else setHistoryAfterId(version.change_id); }
    catch (e: any) { setHistoryError(String(e.message || e)); }
    finally { setHistoryBusy(false); }
  };
  const restoreHistoryVersion = async (versionId: string) => {
    const diagram = historyDiagrams[versionId];
    if (!diagram || !current.current.updated_at || busy) return;
    if (dirty) { setHistoryError('Save or discard the current draft before restoring a saved version.'); return; }
    if (!window.confirm('Restore this version by saving it as a new revision? Current and pending work stays in history.')) return;
    setBusy(true); setHistoryError('');
    try { current.current = await saveWiringDiagram(current.current, diagram); onResourceSaved?.(current.current); setDoc(diagram); setDirty(false); setMessage('Previous version restored as a new revision'); qc.invalidateQueries({ queryKey: ['resources'] }); setShowHistory(false); }
    catch (e: any) { setHistoryError(String(e.message || e)); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const owner = editorRoot.current?.closest('[data-wiring-window]');
      if (!owner || !(e.target instanceof Element) || e.target.closest('[data-wiring-window]') !== owner) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      const typing = (e.target as HTMLElement).closest('input, textarea, select');
      if (e.key === 'Escape') { setFrom(null); setDeleteConfirm(false); setImportDialog(false); setShowBoardLibrary(false); setShowBench(false); setShowHistory(false); setNoteDraft(null); }
      if (!typing && e.code === 'Space') { spaceHeld.current = true; e.preventDefault(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); }
      if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteSelection(); }
      if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelection(); }
      if (!typing && e.key.toLowerCase() === 'f') { e.preventDefault(); fitDiagram(); }
      if (!typing && e.key.toLowerCase() === 'j') { e.preventDefault(); addJunctionToSelectedWire(); }
      if (!typing && e.key.startsWith('Arrow') && doc && (noteSelection().length || junctionSelection().length)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        nudgeSelection(dx, dy);
      }
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') spaceHeld.current = false; };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', up); };
  });

  const board = doc?.boards.find(b => b.id === boardId);
  const wire = doc?.wires.find(w => w.id === wireId);
  const junction = doc?.junctions?.find(j => j.id === junctionId) ?? null;
  const note = doc?.notes?.find(n => n.id === noteId) ?? null;
  const noteSelection = () => selectedNoteIds.length ? selectedNoteIds : noteId ? [noteId] : [];
  const junctionSelection = () => selectedJunctionIds.length ? selectedJunctionIds : junctionId ? [junctionId] : [];
  const clearExtras = () => { setJunctionId(null); setSelectedJunctionIds([]); setNoteId(null); setSelectedNoteIds([]); setNoteDraft(null); };
  const selectNote = (n: WiringNote, additive: boolean) => {
    setNoteId(n.id); setNoteDraft(null); setBoardId(null); setSelectedBoardIds([]); setWireId(null); setJunctionId(null); setSelectedJunctionIds([]);
    setSelectedNoteIds(additive ? [...new Set([...selectedNoteIds, n.id])] : [n.id]);
  };
  const selectJunction = (j: Junction, additive: boolean) => {
    setJunctionId(j.id); setNoteId(null); setSelectedNoteIds([]); setBoardId(null); setSelectedBoardIds([]); setWireId(null);
    setSelectedJunctionIds(additive ? [...new Set([...selectedJunctionIds, j.id])] : [j.id]);
  };
  const nudgeSelection = (dx: number, dy: number) => {
    if (!doc) return;
    const notes = new Set(noteSelection()), juncs = new Set(junctionSelection());
    change({
      ...doc,
      notes: (doc.notes ?? []).map(n => notes.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n),
      junctions: (doc.junctions ?? []).map(j => juncs.has(j.id) ? { ...j, x: j.x + dx, y: j.y + dy } : j),
    });
  };
  const endpointOnJunction = (w: { from: WireEndpoint; to: WireEndpoint }, id: string) =>
    (isJunctionRef(w.from) && w.from.junction === id) || (isJunctionRef(w.to) && w.to.junction === id);
  const junctionWireCount = (id: string) => doc ? doc.wires.filter(w => endpointOnJunction(w, id)).length : 0;
  const deleteSelection = () => {
    if (!doc) return;
    if (wireId) { change(removeWire(doc, wireId)); setWireId(null); return; }
    const juncs = junctionSelection(), notes = noteSelection();
    const boardIds = selectedBoardIds.length ? selectedBoardIds : boardId ? [boardId] : [];
    if (!juncs.length && !notes.length && !boardIds.length) return;
    const riskyJunctions = juncs.filter(id => junctionWireCount(id) > 2);
    const hasBoardWires = doc.wires.some(w => boardIds.includes(isJunctionRef(w.from) ? '' : w.from.board) || boardIds.includes(isJunctionRef(w.to) ? '' : w.to.board));
    if ((riskyJunctions.length || hasBoardWires) && !deleteConfirm) { setDeleteConfirm(true); return; }
    let next = doc;
    for (const id of juncs) next = removeJunction(next, id);
    if (notes.length) next = { ...next, notes: (next.notes ?? []).filter(n => !notes.includes(n.id)) };
    if (boardIds.length) next = boardIds.reduce((d, id) => removeBoard(d, id), next);
    change(next);
    setJunctionId(null); setSelectedJunctionIds([]); setNoteId(null); setSelectedNoteIds([]); setBoardId(null); setSelectedBoardIds([]); setDeleteConfirm(false);
  };
  const duplicateSelection = () => {
    if (!doc) return;
    const notes = noteSelection();
    if (notes.length) {
      const copies: WiringNote[] = [];
      for (const id of notes) { const n = doc.notes?.find(x => x.id === id); if (n) copies.push({ ...n, id: uid(), x: n.x + 24, y: n.y + 24 }); }
      if (!copies.length) return;
      if ((doc.notes ?? []).length + copies.length > NOTE_MAX_COUNT) { setMessage(`At most ${NOTE_MAX_COUNT} notes per diagram`); return; }
      change({ ...doc, notes: [...(doc.notes ?? []), ...copies] });
      const lastCopy = copies[copies.length - 1];
      setNoteId(lastCopy.id); setSelectedNoteIds([lastCopy.id]); setBoardId(null); setSelectedBoardIds([]); setWireId(null); setJunctionId(null); setSelectedJunctionIds([]);
      return;
    }
    const selected = doc.boards.find(b => b.id === boardId) ?? doc.boards.find(b => b.id === selectedBoardIds.at(-1));
    if (!selected) return;
    const copy = { ...selected, id: uid(), name: `${selected.name} copy`, x: selected.x + 40, y: selected.y + 40, pins: selected.pins.map(p => ({ ...p, id: uid() })) };
    change({ ...doc, boards: [...doc.boards, copy] }); setBoardId(copy.id); setSelectedBoardIds([copy.id]); setWireId(null); clearExtras();
  };
  const fitDiagram = () => {
    const viewport = scrollRef.current;
    if (!viewport || !doc) { setZoom(1); return; }
    const minX = Math.min(...doc.boards.map(b => b.x), ...(doc.notes ?? []).map(n => n.x), ...(doc.junctions ?? []).map(j => j.x));
    const minY = Math.min(...doc.boards.map(b => b.y), ...(doc.notes ?? []).map(n => n.y), ...(doc.junctions ?? []).map(j => j.y));
    const maxX = Math.max(...doc.boards.map(b => b.x + sizeOf(b).w), ...(doc.notes ?? []).map(n => n.x + n.width), ...(doc.junctions ?? []).map(j => j.x));
    const maxY = Math.max(...doc.boards.map(b => b.y + sizeOf(b).h), ...(doc.notes ?? []).map(n => n.y + n.height), ...(doc.junctions ?? []).map(j => j.y));
    const next = Math.max(0.25, Math.min(2, (viewport.clientWidth - 48) / (maxX - minX + 48), (viewport.clientHeight - 48) / (maxY - minY + 48)));
    setZoom(next);
    requestAnimationFrame(() => { viewport.scrollLeft = Math.max(0, minX * next - 24); viewport.scrollTop = Math.max(0, minY * next - 24); });
  };
  const wheelZoom = (e: ReactWheelEvent<SVGSVGElement>) => {
    if (!scrollRef.current || !svgRef.current) return;
    e.preventDefault();
    const viewport = scrollRef.current, rect = svgRef.current.getBoundingClientRect();
    const localX = e.clientX - viewport.getBoundingClientRect().left, localY = e.clientY - viewport.getBoundingClientRect().top;
    const worldX = (e.clientX - rect.left) / zoom, worldY = (e.clientY - rect.top) / zoom;
    const next = Math.max(0.25, Math.min(2.5, zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    setZoom(next);
    requestAnimationFrame(() => { viewport.scrollLeft = worldX * next - localX; viewport.scrollTop = worldY * next - localY; });
  };
  const svgPoint = (e: { clientX: number; clientY: number }) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / zoom, y: (e.clientY - rect.top) / zoom };
  };
  const flipBoard = () => board && editBoard({ pins: board.pins.map(p => ({ ...p, side: p.side === 'left' ? 'right' : p.side === 'right' ? 'left' : p.side })) });
  const editBoardFor = (id: string, patch: Partial<Board>, record = true) => doc && change({ ...doc, boards: doc.boards.map(b => b.id === id ? { ...b, ...patch } : b) }, record);
  const editBoard = (patch: Partial<Board>) => board && editBoardFor(board.id, patch);
  const place = (source?: Board) => {
    if (!doc) return;
    const n = doc.boards.length;
    const next: Board = { ...(source ?? { name: 'New board', width: 160, height: 100, pins: [] as Pin[] }), id: uid(), x: 60 + (n % 4) * 240, y: 60 + Math.floor(n / 4) * 220, pins: (source?.pins ?? []).map(p => ({ ...p, id: uid() })) } as Board;
    change({ ...doc, boards: [...doc.boards, next] }); setBoardId(next.id); setWireId(null); clearExtras();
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
  const openBoardLibrary = async () => {
    setShowBoardLibrary(true); setLibraryBusy(true); setLibraryMessage('');
    try { const all = await getAllResources(); setResourceFolders(all.filter(item => item.kind === 'folder')); setLibraryResources(all.filter(item => item.kind === 'file' && item.name.toLowerCase().endsWith(WIRING_LIBRARY_SUFFIX))); }
    catch (e: any) { setLibraryMessage(String(e.message || e)); }
    finally { setLibraryBusy(false); }
  };
  const loadBoardLibrary = async (libraryResource: Resource) => {
    setLibraryBusy(true); setLibraryMessage('');
    try { const parsed = parseWiringBoardLibrary(await getResourceText(libraryResource.id, libraryResource.updated_at)); setSharedLibrary(libraryResource); setSharedBoards(parsed.boards); setLibraryDirty(false); }
    catch (e: any) { setLibraryMessage(String(e.message || e)); }
    finally { setLibraryBusy(false); }
  };
  const createBoardLibrary = async () => {
    setLibraryBusy(true); setLibraryMessage('');
    try {
      const file = new File([serializeWiringBoardLibrary([])], `My wiring boards${WIRING_LIBRARY_SUFFIX}`, { type: 'application/json' });
      const created = await uploadFile(file, libraryFolder ? { parent_resource_id: libraryFolder } : {});
      setLibraryResources(items => [...items, created]); setSharedLibrary(created); setSharedBoards([]); setLibraryDirty(false); setLibraryMessage('Shared library created in Resources. Resource permissions control who may edit it.');
    } catch (e: any) { setLibraryMessage(String(e.message || e)); }
    finally { setLibraryBusy(false); }
  };
  const saveBoardLibrary = async () => {
    if (!sharedLibrary || libraryBusy || !libraryDirty) return;
    setLibraryBusy(true); setLibraryMessage('');
    try { const updated = await saveResourceText(sharedLibrary.id, serializeWiringBoardLibrary(sharedBoards), sharedLibrary.updated_at); setSharedLibrary(updated); setLibraryResources(items => items.map(item => item.id === updated.id ? { ...item, ...updated } : item)); setLibraryDirty(false); setLibraryMessage('Shared library saved. Resource permissions were enforced by LabOS.'); }
    catch (e: any) { setLibraryMessage(String(e.message || e)); }
    finally { setLibraryBusy(false); }
  };
  const addBoardToLibrary = (source: Board | undefined = board) => {
    if (!source) return;
    const nextName = source.name;
    if (sharedBoards.some(item => item.name.toLowerCase() === nextName.toLowerCase())) { setLibraryMessage('Rename the existing library board or the diagram board before adding it.'); return; }
    const copy = { ...source, id: uid(), pins: source.pins.map(pin => ({ ...pin, id: uid() })) };
    setSharedBoards(items => [...items, copy]); setLibraryDirty(true); setLibraryMessage('Board copied into the library. Save to share it.');
  };
  const importBoardFile = async (file?: File) => {
    if (!file) return;
    try { const imported = parseSingleWiringBoard(await file.text()); if (sharedBoards.some(item => item.name.toLowerCase() === imported.name.toLowerCase())) throw new Error('A board with that name already exists in this library'); const copy = { ...imported, id: uid(), pins: imported.pins.map(pin => ({ ...pin, id: uid() })) }; setSharedBoards(items => [...items, copy]); setLibraryDirty(true); setLibraryMessage(`${file.name} imported. Save to share it.`); }
    catch (e: any) { setLibraryMessage(String(e.message || e)); }
  };

  // ---- endpoints (pins and junctions) ----
  const sameEndpoint = (a: WireEndpoint, b: WireEndpoint) => endpointKey(a) === endpointKey(b);
  const wirePairExists = (a: WireEndpoint, b: WireEndpoint) => doc?.wires.some(w => (sameEndpoint(w.from, a) && sameEndpoint(w.to, b)) || (sameEndpoint(w.from, b) && sameEndpoint(w.to, a))) ?? false;
  const pinColorFor = (end: WireEndpoint): string | undefined => {
    if (isJunctionRef(end)) return doc?.wires.find(w => endpointOnJunction(w, end.junction))?.color;
    const b = doc?.boards.find(x => x.id === end.board), p = b?.pins.find(x => x.id === end.pin);
    return p ? wireColor(p, p) : undefined;
  };
  const clickEndpoint = (end: WireEndpoint) => {
    if (!doc) return;
    if (!from) { setFrom(end); return; }
    const start = from; setFrom(null);
    if (sameEndpoint(start, end)) return;
    if (wirePairExists(start, end)) return setMessage('Those endpoints are already wired');
    const pinEnds = [start, end].filter(e => !isJunctionRef(e)) as PinRef[];
    const pins = pinEnds.map(ref => doc.boards.find(b => b.id === ref.board)?.pins.find(p => p.id === ref.pin)).filter(Boolean) as Pin[];
    const color = pins.length === 2 ? wireColor(pins[0], pins[1]) : pinColorFor(isJunctionRef(start) ? end : start) ?? '#2563eb';
    const id = uid();
    change({ ...doc, wires: [...doc.wires, { id, from: start, to: end, color }] });
    setWireId(id); setBoardId(null); clearExtras();
  };
  const clickPin = (b: Board, p: Pin) => clickEndpoint({ board: b.id, pin: p.id });
  const clickJunction = (j: Junction, additive: boolean, e: { clientX: number; clientY: number }) => {
    // A click on a junction starts a wire from it (spec: click the junction, then the pin);
    // it also selects the junction for the inspector.
    selectJunction(j, additive);
    if (from && !sameEndpoint(from, { junction: j.id })) clickEndpoint({ junction: j.id });
    else if (!from) setFrom({ junction: j.id });
    void e;
  };
  // Dropping a pending wire onto an existing wire splits it at a junction.
  const joinWireAt = (w: { id: string }, e: { clientX: number; clientY: number }) => {
    if (!doc || !from) return;
    const route = wireRoutes.get(w.id); if (!route || route.length < 2) return;
    const at = svgPoint(e);
    let point = nearestPointOnRoute(route, at);
    if (!point) return setMessage('Choose a point further along the wire, away from bends');
    if (snapToGrid) point = { x: Math.round(point.x / SNAP) * SNAP, y: Math.round(point.y / SNAP) * SNAP };
    const near = (doc.junctions ?? []).find(j => Math.hypot(j.x - point!.x, j.y - point!.y) <= 10);
    const start = from; setFrom(null);
    if (near && wirePairExists(start, { junction: near.id })) return setMessage('Those endpoints are already wired');
    change(joinWireToPoint(doc, w.id, point, start, { junction: uid(), second: uid(), branch: uid() }, undefined, near?.id));
    setWireId(null); setBoardId(null); clearExtras();
  };
  // "Add junction" on the selected wire: split at the middle of its route.
  const addJunctionToSelectedWire = () => {
    if (!doc || !wireId) return;
    const route = wireRoutes.get(wireId); if (!route || route.length < 2) return;
    const mid = pointAlongRoute(route, routeLength(route) / 2);
    change(splitWireAtPoint(doc, wireId, mid, { junction: uid(), second: uid() }));
    setMessage('Junction added — click the dot, then a pin, to connect');
  };

  // ---- canvas notes ----
  const addNoteAt = (x: number, y: number) => {
    if (!doc) return;
    if ((doc.notes ?? []).length >= NOTE_MAX_COUNT) { setMessage(`At most ${NOTE_MAX_COUNT} notes per diagram`); return; }
    const snapped = snapToGrid ? { x: Math.round(x / SNAP) * SNAP, y: Math.round(y / SNAP) * SNAP } : { x: Math.round(x), y: Math.round(y) };
    const n: WiringNote = { id: uid(), ...snapped, width: NOTE_DEFAULT_WIDTH, height: NOTE_DEFAULT_HEIGHT, text: '', color: 'yellow' };
    change({ ...doc, notes: [...(doc.notes ?? []), n] });
    setNoteId(n.id); setSelectedNoteIds([n.id]); setSelectedBoardIds([]); setBoardId(null); setWireId(null); setJunctionId(null); setSelectedJunctionIds([]);
    setNoteDraft({ id: n.id, text: '' });
  };
  const addNote = () => {
    const viewport = scrollRef.current;
    if (!viewport) return;
    addNoteAt((viewport.scrollLeft + viewport.clientWidth / 2) / zoom - NOTE_DEFAULT_WIDTH / 2, (viewport.scrollTop + viewport.clientHeight / 2) / zoom - NOTE_DEFAULT_HEIGHT / 2);
  };
  const finishNoteEdit = () => {
    if (!doc || !noteDraft) return;
    const { id, text } = noteDraft; setNoteDraft(null);
    if (!text.trim()) { change({ ...doc, notes: (doc.notes ?? []).filter(n => n.id !== id) }); setNoteId(null); setSelectedNoteIds([]); return; }
    change({ ...doc, notes: (doc.notes ?? []).map(n => n.id === id ? { ...n, text } : n) });
  };
  const editNote = (n: WiringNote) => { selectNote(n, false); setNoteDraft({ id: n.id, text: n.text }); };

  const point = (ref: WireEndpoint): PinPosition => {
    if (isJunctionRef(ref)) { const j = doc!.junctions?.find(x => x.id === ref.junction); return j ? { x: j.x, y: j.y, dx: 0, dy: 0, stub: 0 } : { x: 0, y: 0, dx: 0, dy: 0, stub: 0 }; }
    const b = doc!.boards.find(x => x.id === ref.board)!; return pinPoint(b, b.pins.find(p => p.id === ref.pin)!);
  };
  const nets = useMemo(() => doc ? deriveWiringNets(doc) : [], [doc]);
  const wireRoutes = useMemo(() => {
    const routes = new Map<string, RoutePoint[]>();
    if (!doc) return routes;
    const sizes = Object.fromEntries(doc.boards.map(b => [b.id, sizeOf(b)]));
    // Staggered stubs (R3): wires sharing a board side leave the pin channel at
    // different distances so their first turns do not land on the same line.
    const stubCounts = new Map<string, number>(), stubFor = new Map<string, number>();
    doc.wires.forEach((w, wi) => {
      (['from', 'to'] as const).forEach(k => {
        const end = w[k]; if (isJunctionRef(end)) return;
        const p = doc.boards.find(b => b.id === end.board)?.pins.find(q => q.id === end.pin); if (!p) return;
        const key = `${end.board}:${p.side}`; const rank = stubCounts.get(key) ?? 0; stubCounts.set(key, rank + 1);
        stubFor.set(`${wi}:${k}`, 42 + (rank % 5) * 8);
      });
    });
    const incremental = !!dragContext.current;
    const order: RoutePoint[][] = [], netIds: Array<string | number> = [];
    const netOfWire = new Map(nets.flatMap(net => net.wires.map(w => [w.id, net.id] as const)));
    doc.wires.forEach((w, wi) => {
      const a = point(w.from), b = point(w.to);
      const touches = incremental && !!dragContext.current && (
        (!isJunctionRef(w.from) && dragContext.current.boards.has(w.from.board)) || (!isJunctionRef(w.to) && dragContext.current.boards.has(w.to.board)) ||
        (isJunctionRef(w.from) && dragContext.current.junctions.has(w.from.junction)) || (isJunctionRef(w.to) && dragContext.current.junctions.has(w.to.junction)));
      const cached = incremental && !touches ? routeCache.current.get(w.id) : undefined;
      const route = cached ?? routeWire(
        { ...a, stub: isJunctionRef(w.from) ? 0 : (stubFor.get(`${wi}:from`) ?? 42) },
        { ...b, stub: isJunctionRef(w.to) ? 0 : (stubFor.get(`${wi}:to`) ?? 42) },
        doc.boards, sizes, order);
      routes.set(w.id, route); order.push(route); netIds.push(netOfWire.get(w.id) ?? w.id);
    });
    if (!incremental) {
      // Lane separation runs on the full re-route (board drop, structural edits);
      // during drags only touched wires re-route and the rest keep their lanes.
      const rects = doc.boards.map(b => { const s = sizeOf(b); return { x: b.x, y: b.y, width: s.w, height: s.h }; });
      const separated = separateWireLanes(order, rects, { nets: netIds });
      doc.wires.forEach((w, i) => routes.set(w.id, separated[i]));
      routeCache.current = new Map(doc.wires.map((w, i) => [w.id, separated[i]]));
    }
    return routes;
  }, [doc, nets, rerouteTick]);
  const benchSteps = useMemo(() => doc ? wiringBenchSteps(doc) : [], [doc]);
  const benchStep = benchSteps[benchIndex];
  const completedBenchCount = benchSteps.filter(step => benchDone.includes(step.id)).length;
  const toggleBenchStep = (id: string) => setBenchDone(currentIds => currentIds.includes(id) ? currentIds.filter(value => value !== id) : [...currentIds, id]);
  const checks = useMemo(() => doc ? wiringChecks(doc) : [], [doc]);
  const wireNets = useMemo(() => new Map(nets.flatMap(net => net.wires.map(w => [w.id, net] as const))), [nets]);
  const unroutedWires = [...wireRoutes.values()].filter(route => route.length === 0).length;
  const historyDiff = historyBeforeId && historyAfterId && historyDiagrams[historyBeforeId] && historyDiagrams[historyAfterId] ? describeWiringDiff(diffWiringDiagrams(historyDiagrams[historyBeforeId], historyDiagrams[historyAfterId])) : [];
  const activeEnd: WireEndpoint | null = from ?? hoveredPin;
  const wireIsEmphasized = (id: string) => {
    if (activeEnd) {
      const net = wireNets.get(id); if (!net) return false;
      return isJunctionRef(activeEnd) ? net.junctions.some(j => j.junction === activeEnd.junction) : net.pins.some(pin => pin.board === activeEnd.board && pin.pin === activeEnd.pin);
    }
    if (wireId) return wireId === id;
    return true;
  };
  const exportLayout = () => ({ width, height, sizes: Object.fromEntries((doc?.boards ?? []).map(b => [b.id, sizeOf(b)])), routes: wireRoutes });
  const exportSvg = () => wiringSvg(doc!, exportLayout(), resource.name.replace(/\.wiring\.json$/i, ''));
  const saveExportToResources = async (kind: 'svg' | 'csv' | 'md', content: Blob | string, mime: string) => {
    const name = wiringExportName(resource, kind);
    const file = new File([content], name, { type: mime });
    await uploadFile(file, { item_id: resource.item_id, project_id: resource.project_id, note_id: resource.note_id, parent_resource_id: resource.parent_resource_id });
    setMessage(`${name} saved to Resources`);
  };
  const exportAction = async (action: string) => {
    if (!doc || !action) return;
    setExportBusy(true);
    try {
      if (action === 'svg') saveBlob(new Blob([exportSvg()], { type: 'image/svg+xml;charset=utf-8' }), wiringExportName(resource, 'svg'));
      else if (action === 'png') saveBlob(await wiringPng(exportSvg()), wiringExportName(resource, 'png'));
      else if (action === 'pdf') printWiringSvg(exportSvg());
      else if (action === 'csv') saveBlob(new Blob([wiringCsv(doc)], { type: 'text/csv;charset=utf-8' }), wiringExportName(resource, 'csv'));
      else if (action === 'md') saveBlob(new Blob([wiringMarkdown(doc)], { type: 'text/markdown;charset=utf-8' }), wiringExportName(resource, 'md'));
      else if (action === 'txt') saveBlob(new Blob([wiringText(doc)], { type: 'text/plain;charset=utf-8' }), wiringExportName(resource, 'txt'));
      else if (action === 'save-svg') await saveExportToResources('svg', exportSvg(), 'image/svg+xml');
      else if (action === 'save-csv') await saveExportToResources('csv', wiringCsv(doc), 'text/csv;charset=utf-8');
      setMessage(action.startsWith('save-') ? 'Export saved to Resources' : 'Export ready');
    } catch (e: any) { setMessage(String(e.message || e)); }
    finally { setExportBusy(false); }
  };

  const button = 'px-2 py-1 border border-border rounded-sm text-xs disabled:opacity-40';
  const field = 'bg-bg border border-border rounded-sm px-2 py-1 text-xs min-w-0';
  const width = Math.max(1200,
    ...(doc?.boards.map(b => b.x + sizeOf(b).w + 300) ?? []),
    ...(doc?.notes?.map(n => n.x + n.width + 300) ?? []),
    ...(doc?.junctions?.map(j => j.x + 300) ?? []));
  const height = Math.max(800,
    ...(doc?.boards.map(b => b.y + sizeOf(b).h + 300) ?? []),
    ...(doc?.notes?.map(n => n.y + n.height + 300) ?? []),
    ...(doc?.junctions?.map(j => j.y + 300) ?? []));

  // Shared drag logic for boards, notes and junctions (group move, one undo step).
  const beginDrag = (e: React.PointerEvent, primary: DragItem, additive: boolean, kind: DragItem['kind']) => {
    if (!doc) return;
    const ids = kind === 'board' ? (additive ? [...new Set([...selectedBoardIds, primary.id])] : selectedBoardIds.includes(primary.id) ? selectedBoardIds : [primary.id])
      : kind === 'note' ? (additive ? [...new Set([...selectedNoteIds, primary.id])] : selectedNoteIds.includes(primary.id) ? selectedNoteIds : [primary.id])
      : (additive ? [...new Set([...selectedJunctionIds, primary.id])] : selectedJunctionIds.includes(primary.id) ? selectedJunctionIds : [primary.id]);
    const items: DragItem[] = [
      ...ids.map(id => ({ kind, id }) as DragItem),
      ...(kind !== 'board' ? selectedBoardIds.map(id => ({ kind: 'board', id }) as DragItem) : []),
      ...(kind !== 'note' ? selectedNoteIds.map(id => ({ kind: 'note', id }) as DragItem) : []),
      ...(kind !== 'junction' ? selectedJunctionIds.map(id => ({ kind: 'junction', id }) as DragItem) : []),
    ];
    const origins: Record<string, { x: number; y: number }> = {};
    for (const item of items) {
      if (item.kind === 'board') { const b = doc.boards.find(x => x.id === item.id); if (b) origins[`${item.kind}:${item.id}`] = { x: b.x, y: b.y }; }
      if (item.kind === 'note') { const n = (doc.notes ?? []).find(x => x.id === item.id); if (n) origins[`${item.kind}:${item.id}`] = { x: n.x, y: n.y }; }
      if (item.kind === 'junction') { const j = (doc.junctions ?? []).find(x => x.id === item.id); if (j) origins[`${item.kind}:${item.id}`] = { x: j.x, y: j.y }; }
    }
    const p = svgPoint(e);
    const origin = origins[`${primary.kind}:${primary.id}`]!;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { items, dx: p.x - origin.x, dy: p.y - origin.y, origins, primary: `${primary.kind}:${primary.id}` };
    dragContext.current = {
      boards: new Set(items.filter(i => i.kind === 'board').map(i => i.id)),
      junctions: new Set(items.filter(i => i.kind === 'junction').map(i => i.id)),
    };
    remember();
  };
  const endDrag = () => {
    const hadContext = !!dragContext.current || !!resize.current;
    drag.current = null; resize.current = null; noteResize.current = null;
    if (hadContext) { dragContext.current = null; setRerouteTick(t => t + 1); }
  };
  const dragMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || !doc) return;
    const p = svgPoint(e);
    let x = p.x - d.dx, y = p.y - d.dy;
    if (snapToGrid) { x = Math.round(x / SNAP) * SNAP; y = Math.round(y / SNAP) * SNAP; }
    const primaryOrigin = d.origins[d.primary];
    const dx = x - primaryOrigin.x, dy = y - primaryOrigin.y;
    const next: WiringDiagram = {
      ...doc,
      boards: doc.boards.map(b => { const o = d.origins[`board:${b.id}`]; return o ? { ...b, x: o.x + dx, y: o.y + dy } : b; }),
      notes: (doc.notes ?? []).map(n => { const o = d.origins[`note:${n.id}`]; return o ? { ...n, x: o.x + dx, y: o.y + dy } : n; }),
      junctions: (doc.junctions ?? []).map(j => { const o = d.origins[`junction:${j.id}`]; return o ? { ...j, x: o.x + dx, y: o.y + dy } : j; }),
    };
    change(next, false);
  };

  const junctionNet = junction ? nets.find(n => n.junctions.some(j => j.junction === junction.id)) ?? null : null;
  const junctionMembers = junctionNet ? [...junctionNet.pins.map(ref => endName(ref)), ...junctionNet.junctions.filter(j => j.junction !== junction?.id).map(ref => `join point ${junctionLabel(doc!, ref.junction)}`)] : [];

  if (!doc) return <div ref={editorRoot} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg text-text-primary"><div role="status" className="m-4 rounded border border-border bg-surface p-4 text-sm text-text-secondary">{message || 'Opening wiring diagram…'}</div></div>;

  return (
    <div ref={editorRoot} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg text-text-primary">
      <div className="wiring-editor-toolbar flex h-10 shrink-0 flex-nowrap items-center gap-1 overflow-x-auto border-b border-border bg-surface px-2 py-1">
        <span role="status" className="shrink-0 max-w-40 truncate px-1 text-[10px] text-text-secondary">{from ? 'Choose second connection' : unroutedWires ? `${unroutedWires} unrouted` : message || (dirty ? 'Unsaved' : '')}</span>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Add board" disabled={!doc} onClick={() => place()}>Add</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Add canvas note (or double-click empty canvas)" disabled={!doc} onClick={addNote}>Note</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Boards" disabled={!doc || libraryBusy} onClick={() => void openBoardLibrary()}>Boards</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Import wiring text" disabled={!doc} onClick={() => { setImportDialog(true); setImportPreview(null); }}>Import</button>
        <select aria-label="Standard boards" className={`${field} max-w-36 shrink-0`} value="" disabled={!doc} onChange={e => { const p = PRESETS.find(x => x.name === e.target.value); if (p) place(presetBoard(p)); }}><option value="">Standard boards</option>{PRESETS.map(p => <option key={p.name}>{p.name}</option>)}</select>
        {library.length > 0 && <select aria-label="My boards" className={`${field} max-w-28 shrink-0`} value="" disabled={!doc} onChange={e => place(library.find(b => b.name === e.target.value))}><option value="">My boards</option>{library.map(b => <option key={b.name}>{b.name}</option>)}</select>}
        <button className={`${button} shrink-0`} title="Undo" aria-label="Undo" disabled={!doc} onClick={undo}>Undo</button>
        <button className={`${button} shrink-0`} title="Duplicate selected" disabled={!doc || (!boardId && !selectedBoardIds.length && !noteId && !selectedNoteIds.length)} onClick={duplicateSelection}>Duplicate</button>
        <button className={`${button} shrink-0`} title="Delete selected" disabled={!doc || (!boardId && !selectedBoardIds.length && !wireId && !junctionId && !selectedJunctionIds.length && !noteId && !selectedNoteIds.length)} onClick={deleteSelection}>Delete</button>
        <label className="flex shrink-0 items-center gap-1 px-1 text-[10px]" title="Snap to grid"><input className="h-3 w-3" type="checkbox" checked={snapToGrid} onChange={e => setSnapToGrid(e.target.checked)} />Snap</label>
        <button className={`${button} shrink-0`} title="Fit diagram" disabled={!doc} onClick={fitDiagram}>Fit</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Wiring list" disabled={!doc} aria-pressed={showList} onClick={() => setShowList(v => !v)}>List</button>
        <button className={`${button} shrink-0`} title="History" disabled={!doc || historyBusy} onClick={() => void openHistory()}>History</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Bench build" disabled={!doc || !doc.wires.length} aria-pressed={showBench} onClick={() => { const nextStep = benchSteps.findIndex(step => !benchDone.includes(step.id)); setBenchIndex(nextStep < 0 ? benchSteps.length : nextStep); setShowBench(true); }}>Bench</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Checks" disabled={!doc} aria-pressed={showChecks} onClick={() => setShowChecks(v => !v)}>Checks{checks.length ? ` (${checks.length})` : ''}</button>
        <select aria-label="Export wiring diagram" className={`${field} max-w-24 shrink-0`} value="" disabled={!doc || exportBusy} onChange={e => { void exportAction(e.target.value); e.target.value = ''; }}><option value="">{exportBusy ? 'Exporting…' : 'Export'}</option><option value="svg">Download SVG</option><option value="png">Download PNG</option><option value="pdf">Print / save as PDF</option><option value="csv">Download CSV</option><option value="md">Download Markdown</option><option value="txt">Download wiring text</option><option value="save-svg">Save SVG to Resources</option><option value="save-csv">Save CSV to Resources</option></select>
        <button className={`${button} shrink-0`} title="Toggle dotted background" aria-label="Toggle dotted background" aria-pressed={showGrid} onClick={() => setShowGrid(value => !value)}><Grid size={13}/></button>
        <button className={`${button} shrink-0`} aria-label="Zoom out" title="Zoom out" onClick={() => setZoom(z => Math.max(0.25, z - 0.2))}>−</button>
        <button className={`${button} shrink-0`} aria-label="Zoom in" title="Zoom in" onClick={() => setZoom(z => Math.min(2, z + 0.2))}>+</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} disabled={!dirty || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        {deleteConfirm && <span role="alert" className="flex items-center gap-1 text-xs">Delete selected and connected wires? <button className={button} onClick={deleteSelection}>Confirm delete</button><button className={button} onClick={() => setDeleteConfirm(false)}>Cancel</button></span>}
      </div>
      {showBench && doc && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"><section role="dialog" aria-modal="false" aria-labelledby="wiring-bench-title" className="w-full max-w-3xl space-y-5 rounded-xl border border-border bg-surface p-6 shadow-2xl"><header className="flex items-start"><div className="mr-auto"><h2 id="wiring-bench-title" className="text-xl font-semibold">Bench build</h2><p className="mt-1 text-sm text-text-secondary">{resource.name.replace(/\.wiring\.json$/i, '')} · {completedBenchCount} of {benchSteps.length} connections complete</p></div><button className={button} onClick={() => setShowBench(false)}>Close</button></header>{benchStep ? <><div className="rounded-xl border border-border p-6"><p className="text-xs text-text-secondary">Connection {Math.min(benchIndex + 1, benchSteps.length)} of {benchSteps.length}</p><p className="my-5 text-2xl font-semibold leading-relaxed">{benchStep.instruction}</p><div className="flex items-center gap-3"><span aria-hidden className="h-6 w-6 rounded-full border border-border" style={{ backgroundColor: benchStep.color }} /><code className="text-sm">{wiringBenchColorName(benchStep.color)} · {benchStep.color}</code></div><label className="mt-6 flex items-center gap-3 text-base"><input type="checkbox" className="h-5 w-5" checked={benchDone.includes(benchStep.id)} onChange={() => toggleBenchStep(benchStep.id)} />Mark this connection complete</label></div><div className="flex items-center gap-3"><button className={button} disabled={benchIndex <= 0} onClick={() => setBenchIndex(index => Math.max(0, index - 1))}>Previous</button><button className={`${button} ml-auto`} disabled={benchIndex >= benchSteps.length || (benchIndex === benchSteps.length - 1 && !benchStep?.id)} onClick={() => setBenchIndex(index => Math.min(benchSteps.length, index + 1))}>Next</button></div></> : <div className="space-y-3 rounded-xl border border-status-success p-6"><p className="text-lg font-semibold">Build complete</p><p className="text-sm text-text-secondary">Every wire in this diagram is marked complete.</p></div>}</section></div>}
      {importDialog && doc && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"><section role="dialog" aria-modal="false" aria-labelledby="wiring-import-title" className="w-full max-w-2xl space-y-3 rounded border border-border bg-surface p-4"><header className="flex items-center"><h2 id="wiring-import-title" className="mr-auto font-semibold">Import wiring text</h2><button className={button} onClick={() => setImportDialog(false)}>Cancel</button></header><p className="text-xs text-text-secondary">Add connections between existing boards and pins. Import never removes or replaces wires.</p><textarea aria-label="Wiring text to import" className={`${field} min-h-40 w-full`} placeholder={'Nano.A4 -> MPU6050.SDA (blue)\nNano.A5 -> MPU6050.SCL (yellow)'} value={importValue} onChange={e => { setImportValue(e.target.value); setImportPreview(null); }} /><div className="flex gap-2"><button className={button} onClick={() => setImportPreview(importWiringText(doc, importValue))}>Review import</button>{importPreview && <button className={button} disabled={!importPreview.wires.length} onClick={() => { change({ ...doc, wires: [...doc.wires, ...importPreview.wires] }); setWireId(importPreview.wires[0]?.id ?? null); setBoardId(null); setImportDialog(false); setImportValue(''); setImportPreview(null); }}>Add {importPreview.wires.length} wire{importPreview.wires.length === 1 ? '' : 's'}</button>}</div>{importPreview && <div aria-live="polite" className="max-h-40 overflow-auto space-y-1 text-xs"><p>{importPreview.wires.length} new connection{importPreview.wires.length === 1 ? '' : 's'} ready.</p>{importPreview.issues.map(issue => <p key={issue} role="status" className="text-status-warning">{issue}</p>)}</div>}</section></div>}
      {showHistory && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"><section role="dialog" aria-modal="false" aria-labelledby="wiring-history-title" className="flex max-h-[95%] w-full max-w-3xl flex-col gap-3 rounded border border-border bg-surface p-4"><header className="flex items-center"><h2 id="wiring-history-title" className="mr-auto font-semibold">Wiring diagram history</h2><button className={button} onClick={() => setShowHistory(false)}>Close</button></header><p className="text-xs text-text-secondary">Saved versions from this authoring PC. Restoring saves the selected version as a new revision through the normal revision check. Save or discard your current draft before restoring.</p>{historyError && <p role="alert" className="text-xs text-status-danger">{historyError}</p>}{historyBusy && <p role="status" className="text-xs">Loading saved versions…</p>}<div className="min-h-0 space-y-2 overflow-auto">{historyVersions.map(version => <div key={version.change_id} className="flex flex-wrap items-center gap-2 rounded border border-border p-2"><span className="mr-auto text-xs">{new Date(version.created_at).toLocaleString()} · {version.status} · {version.size_bytes.toLocaleString()} bytes</span><button className={button} disabled={historyBusy} onClick={() => void inspectHistoryVersion(version, 'before')}>Compare as older</button><button className={button} disabled={historyBusy} onClick={() => void inspectHistoryVersion(version, 'after')}>Compare as newer</button><button className={button} disabled={historyBusy || dirty || !historyDiagrams[version.change_id]} onClick={() => void restoreHistoryVersion(version.change_id)}>Restore</button></div>)}{!historyBusy && !historyVersions.length && !historyError && <p className="text-xs text-text-secondary">No saved local versions yet.</p>}</div>{historyDiff.length > 0 && <div className="rounded border border-border p-3"><strong className="text-xs">Changes from older to newer</strong><ul className="mt-1 list-disc pl-5 text-xs text-text-secondary">{historyDiff.map(line => <li key={line}>{line}</li>)}</ul></div>}</section></div>}
      {showBoardLibrary && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"><section role="dialog" aria-modal="false" aria-labelledby="wiring-library-title" className="flex max-h-[95%] w-full max-w-3xl flex-col gap-3 overflow-hidden rounded border border-border bg-surface p-4"><header className="flex items-center"><h2 id="wiring-library-title" className="mr-auto font-semibold">Shared board library</h2><button className={button} onClick={() => setShowBoardLibrary(false)}>Close</button></header><p className="text-xs text-text-secondary">This is a synced Resource file. Resource visibility and edit permissions control access; inserted boards are independent copies.</p><div className="flex gap-2"><select aria-label="Select shared board library" className={`${field} min-w-0 flex-1`} value={sharedLibrary?.id ?? ''} onChange={e => { const target = libraryResources.find(item => item.id === e.target.value); if (target) void loadBoardLibrary(target); else { setSharedLibrary(null); setSharedBoards([]); setLibraryDirty(false); } }}><option value="">Choose a library…</option>{libraryResources.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className={button} disabled={libraryBusy} onClick={() => void openBoardLibrary()}>Refresh</button></div>{!sharedLibrary && <div className="flex items-center gap-2"><select aria-label="Folder for new shared library" className={`${field} min-w-0 flex-1`} value={libraryFolder} onChange={e => setLibraryFolder(e.target.value)}><option value="">Create in Resources root</option>{resourceFolders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select><button className={button} disabled={libraryBusy} onClick={() => void createBoardLibrary()}>Create library</button></div>}{sharedLibrary && <><div className="flex flex-wrap items-center gap-2"><select aria-label="Diagram board to copy into library" className={`${field} min-w-0 flex-1`} value={libraryBoardId} onChange={e => setLibraryBoardId(e.target.value)}><option value="">Choose a diagram board…</option>{(doc?.boards ?? []).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className={button} disabled={!libraryBoardId} onClick={() => addBoardToLibrary(doc?.boards.find(item => item.id === libraryBoardId))}>Copy board in</button><label className={`${field} cursor-pointer`}>Import .board.json<input type="file" accept=".board.json,application/json" className="hidden" onChange={e => void importBoardFile(e.target.files?.[0])} /></label></div><div className="flex items-center gap-2"><input aria-label="Search shared boards" className={`${field} min-w-0 flex-1`} placeholder="Search boards" value={librarySearch} onChange={e => setLibrarySearch(e.target.value)} /><span className="text-xs text-text-secondary">{sharedBoards.filter(item => item.name.toLowerCase().includes(librarySearch.toLowerCase())).length} boards</span></div><div className="min-h-0 flex-1 space-y-2 overflow-auto">{sharedBoards.filter(item => item.name.toLowerCase().includes(librarySearch.toLowerCase())).map(item => <div key={item.id} className="flex items-center gap-2 rounded border border-border p-2"><span className="min-w-0 flex-1 truncate text-sm">{item.name} · {item.pins.length} pins</span><button className={button} onClick={() => place(item)}>Insert copy</button><button className={button} aria-label={`Remove ${item.name} from library`} onClick={() => { setSharedBoards(values => values.filter(value => value.id !== item.id)); setLibraryDirty(true); }}>Remove</button></div>)}</div><div className="flex items-center gap-2"><span className="text-xs text-text-secondary">{libraryMessage}</span><button className={`${button} ml-auto`} disabled={libraryBusy || !libraryDirty} onClick={() => void saveBoardLibrary()}>{libraryBusy ? 'Working…' : 'Save library'}</button></div></>}</section></div>}
      <div className="flex flex-1 min-h-0">
        {!doc && message && <div role="alert" className="absolute left-1/2 top-20 z-10 w-[min(42rem,calc(100%-2rem))] -translate-x-1/2 rounded border border-status-danger bg-surface p-4 text-sm text-status-danger">Could not open this wiring diagram. It has not been changed. Close it and refresh the resource list before trying again. Details: {message}</div>}
        <div ref={scrollRef} className={`wiring-canvas-viewport flex-1 overflow-auto ${showGrid ? '' : 'wiring-canvas-no-grid'}`} onPointerMove={e => {
          if (pan.current && scrollRef.current) { scrollRef.current.scrollLeft = pan.current.left - (e.clientX - pan.current.x); scrollRef.current.scrollTop = pan.current.top - (e.clientY - pan.current.y); }
          else if (drag.current) dragMove(e);
        }} onPointerUp={endDrag} onPointerCancel={endDrag}>
          <div className="relative" style={{ width: width * zoom, height: height * zoom }}>
          <svg ref={svgRef} width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} className={`touch-none select-none ${pan.current ? 'cursor-grabbing' : 'cursor-crosshair'}`} onWheel={wheelZoom} onDoubleClick={e => { if (e.target === e.currentTarget && doc) { const p = svgPoint(e); addNoteAt(p.x - NOTE_DEFAULT_WIDTH / 2, p.y - NOTE_DEFAULT_HEIGHT / 2); } }} onPointerDown={e => {
            if (e.target !== e.currentTarget || !(e.button === 1 || spaceHeld.current || e.button === 0)) return;
            const viewport = scrollRef.current; if (!viewport) return;
            e.currentTarget.setPointerCapture(e.pointerId); pan.current = { x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
            if (e.target === e.currentTarget) { setBoardId(null); setWireId(null); setSelectedBoardIds([]); clearExtras(); setFrom(null); }
          }}>
            {doc?.boards.map(b => { const { w, h } = sizeOf(b); return (
              <g key={b.id}>
                <rect x={b.x} y={b.y} width={w} height={h} rx={6} className="fill-current text-surface-raised cursor-move" style={b.color ? { fill: b.color } : undefined} stroke={selectedBoardIds.includes(b.id) || b.id === boardId ? '#2563eb' : '#6b7280'}
                  onDoubleClick={e => { e.stopPropagation(); setBoardId(b.id); setSelectedBoardIds([b.id]); setWireId(null); clearExtras(); setEditingName(true); }}
                  onPointerDown={e => { e.stopPropagation(); if (e.shiftKey && selectedBoardIds.includes(b.id)) { setSelectedBoardIds(selectedBoardIds.filter(id => id !== b.id)); setBoardId(null); return; } beginDrag(e, { kind: 'board', id: b.id }, e.shiftKey, 'board'); setBoardId(b.id); setWireId(null); clearExtras(); }}
                  onPointerMove={dragMove}
                  onPointerUp={endDrag} onPointerCancel={endDrag} />
                <text x={b.x + w / 2} y={b.y + 20} textAnchor="middle" fontSize={13} fontWeight={600} className="fill-current pointer-events-none">{b.name}</text>
                <rect x={b.x + w - 7} y={b.y + h - 7} width={14} height={14} rx={2} fill="#2563eb" className="cursor-nwse-resize" aria-label={`Resize ${b.name}`}
                  onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); resize.current = { id: b.id }; dragContext.current = { boards: new Set([b.id]), junctions: new Set() }; remember(); setBoardId(b.id); }}
                  onPointerMove={e => { if (resize.current?.id !== b.id) return; const p = svgPoint(e); const x = snapToGrid ? Math.round(p.x / SNAP) * SNAP : Math.round(p.x), y = snapToGrid ? Math.round(p.y / SNAP) * SNAP : Math.round(p.y); editBoardFor(b.id, { width: Math.max(80, x - b.x), height: Math.max(80, y - b.y) }, false); }}
                  onPointerUp={endDrag} onPointerCancel={endDrag} />
              </g>); })}
            {doc?.wires.map((w, wireIndex) => { const route = wireRoutes.get(w.id) ?? []; const d = orthogonalPath(route); const displayPath = orthogonalPathWithBridges(route, doc.wires.slice(0, wireIndex).map(previous => wireRoutes.get(previous.id) ?? [])); const label = wireLabelAnchor(route, w.label ?? ''); const emphasized = wireIsEmphasized(w.id); const color = wireNets.get(w.id)?.color ?? w.color; return (
              <g key={w.id} className="cursor-pointer" onClick={e => { if (from) { e.stopPropagation(); joinWireAt(w, e); } else { setWireId(w.id); setBoardId(null); setSelectedBoardIds([]); clearExtras(); } }}>
                <path d={d} fill="none" stroke="transparent" strokeWidth={12} opacity={emphasized ? 1 : .16} />
                <path d={displayPath} fill="none" stroke="var(--color-bg)" strokeWidth={w.id === wireId ? 7 : 5} opacity={emphasized ? 1 : .16} />
                <path d={displayPath} fill="none" stroke={color} strokeWidth={w.id === wireId ? 4 : 2} opacity={emphasized ? 1 : .16} />
                {w.label && label && <text x={label.x} y={label.y} transform={label.rotation ? `rotate(${label.rotation} ${label.x} ${label.y})` : undefined} fontSize={11} textAnchor="middle" className="fill-current" paintOrder="stroke" stroke="var(--color-bg)" strokeWidth={4}>{w.label}</text>}
              </g>); })}
            {(doc?.notes ?? []).map(n => {
              const selected = selectedNoteIds.includes(n.id) || n.id === noteId;
              const editing = noteDraft?.id === n.id;
              return (
                <g key={n.id} className="cursor-move" role="button" tabIndex={0} aria-label={`Note: ${n.text || 'empty note'}`}
                  onClick={e => { e.stopPropagation(); selectNote(n, e.shiftKey); }}
                  onDoubleClick={e => { e.stopPropagation(); editNote(n); }}
                  onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); editNote(n); } if (e.key === 'Delete' || e.key === 'Backspace') { e.stopPropagation(); change({ ...doc, notes: (doc.notes ?? []).filter(x => x.id !== n.id) }); setNoteId(null); setSelectedNoteIds([]); } }}
                  onPointerDown={e => { e.stopPropagation(); if (e.button !== 0) return; selectNote(n, e.shiftKey); beginDrag(e, { kind: 'note', id: n.id }, e.shiftKey, 'note'); }}
                  onPointerMove={dragMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
                  <rect x={n.x} y={n.y} width={n.width} height={n.height} rx={8} fill={NOTE_COLOR_HEX[n.color ?? 'yellow']} stroke={selected ? '#2563eb' : '#9ca3af'} strokeWidth={selected ? 2 : 1} />
                  {!editing && n.text && <text x={n.x + 8} y={n.y + 4} fontSize={12} className="fill-current pointer-events-none">{wrapNoteText(n.text, n.width).map((line, i) => <tspan key={i} x={n.x + 8} dy={i === 0 ? 16 : 15}>{line}</tspan>)}</text>}
                  {selected && !editing && <rect x={n.x + n.width - 12} y={n.y + n.height - 12} width={14} height={14} rx={2} fill="#2563eb" className="cursor-nwse-resize" aria-label={`Resize note`}
                    onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); noteResize.current = { id: n.id }; dragContext.current = { boards: new Set(), junctions: new Set() }; remember(); }}
                    onPointerMove={e => { if (noteResize.current?.id !== n.id) return; const p = svgPoint(e); const w = Math.max(NOTE_MIN_WIDTH, snapToGrid ? Math.round(p.x / SNAP) * SNAP - n.x : Math.round(p.x - n.x)), h = Math.max(NOTE_MIN_HEIGHT, snapToGrid ? Math.round(p.y / SNAP) * SNAP - n.y : Math.round(p.y - n.y)); change({ ...doc, notes: (doc.notes ?? []).map(x => x.id === n.id ? { ...x, width: w, height: h } : x) }, false); }}
                    onPointerUp={endDrag} onPointerCancel={endDrag} />}
                </g>);
            })}
            {(doc?.junctions ?? []).map(j => {
              const attached = doc.wires.filter(w => endpointOnJunction(w, j.id));
              const color = attached[0]?.color ?? '#2563eb';
              const selected = selectedJunctionIds.includes(j.id) || j.id === junctionId;
              return (
                <g key={j.id} className="cursor-pointer" role="button" tabIndex={0} aria-label={`Junction ${junctionLabel(doc, j.id)}`}
                  onClick={e => { e.stopPropagation(); clickJunction(j, e.shiftKey, e); }}
                  onKeyDown={e => { if (e.key === 'Delete' || e.key === 'Backspace') { e.stopPropagation(); if (junctionWireCount(j.id) > 2 && !deleteConfirm) { selectJunction(j, false); setDeleteConfirm(true); return; } change(removeJunction(doc, j.id)); setJunctionId(null); setSelectedJunctionIds([]); setDeleteConfirm(false); } }}
                  onPointerDown={e => { e.stopPropagation(); if (e.button !== 0) return; const additive = e.shiftKey; if (!additive || !selectedJunctionIds.includes(j.id)) selectJunction(j, additive); beginDrag(e, { kind: 'junction', id: j.id }, additive, 'junction'); }}
                  onPointerMove={dragMove} onPointerUp={endDrag} onPointerCancel={endDrag}
                  onMouseEnter={() => setHoveredJunctionId(j.id)} onMouseLeave={() => setHoveredJunctionId(null)}>
                  <title>{`Junction ${junctionLabel(doc, j.id)}`}</title>
                  <circle cx={j.x} cy={j.y} r={selected || hoveredJunctionId === j.id ? 6 : 4.5} fill={color} stroke={isLightHex(color) ? '#111827' : '#ffffff'} strokeWidth={1.2} />
                  <text x={j.x + 8} y={j.y - 6} fontSize={9} className="fill-current pointer-events-none">{junctionLabel(doc, j.id)}</text>
                </g>);
            })}
            {doc?.boards.map(b => b.pins.map(p => { const at = pinPoint(b, p); return (
              <g key={p.id} className="cursor-crosshair" onClick={() => clickPin(b, p)} onMouseEnter={() => setHoveredPin({ board: b.id, pin: p.id })} onMouseLeave={() => setHoveredPin(null)}>
                <circle cx={at.x} cy={at.y} r={6} fill={from && !isJunctionRef(from) && from.board === b.id && from.pin === p.id ? '#f59e0b' : (p.type ?? guessType(p.name)) === 'power' ? '#dc2626' : (p.type ?? guessType(p.name)) === 'ground' ? '#374151' : '#9ca3af'} stroke={(p.type ?? guessType(p.name)) === 'ground' ? '#f9fafb' : 'none'} strokeWidth={1.5} />
                <text x={at.x - at.dx * 10} y={at.y - at.dy * 14 + 4} textAnchor={at.dx < 0 ? 'start' : at.dx > 0 ? 'end' : 'middle'} fontSize={11} className="fill-current">{p.name}</text>
              </g>); }))}
          </svg>
          {noteDraft && doc && (() => { const n = (doc.notes ?? []).find(x => x.id === noteDraft.id); return n ? <textarea
            aria-label="Note text"
            autoFocus
            value={noteDraft.text}
            maxLength={NOTE_MAX}
            onChange={e => setNoteDraft({ id: n.id, text: e.target.value })}
            onBlur={finishNoteEdit}
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); finishNoteEdit(); return; } if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }}
            className="absolute z-10 resize-none overflow-hidden border-2 border-accent bg-transparent px-2 py-1 text-text-primary outline-none"
            style={{ left: n.x * zoom + 8, top: n.y * zoom + 6, width: Math.max(40, (n.width - 16) * zoom), height: Math.max(24, (n.height - 12) * zoom), fontSize: Math.max(10, 12 * zoom) }}
          /> : null; })()}
          </div>
        </div>
        {(board || wire || junction || note || showList || showChecks) && doc && <aside className="w-72 overflow-y-auto border-l border-border bg-surface p-3 space-y-2">
          {note && !board && !wire && !junction && <>
            <strong className="text-xs">Canvas note</strong>
            <div className="flex items-center gap-1" role="group" aria-label="Note colour">
              {NOTE_COLORS.map(c => <button key={c} aria-label={`Note colour ${c}`} aria-pressed={(note.color ?? 'yellow') === c} onClick={() => change({ ...doc, notes: (doc.notes ?? []).map(n => n.id === note.id ? { ...n, color: c } : n) })} className={`h-6 w-6 rounded border ${ (note.color ?? 'yellow') === c ? 'border-accent ring-1 ring-accent' : 'border-border'}`} style={{ backgroundColor: NOTE_COLOR_HEX[c] }} />)}
            </div>
            <p className="text-[10px] text-text-secondary">Double-click the note to edit. Drag to move, corner handle to resize. Notes never block wires.</p>
            <div className="flex gap-2">
              <button className={button} onClick={() => duplicateSelection()}>Duplicate</button>
              <button className={button} onClick={() => { change({ ...doc, notes: (doc.notes ?? []).filter(n => n.id !== note.id) }); setNoteId(null); setSelectedNoteIds([]); }}>Delete note</button>
            </div>
          </>}
          {junction && !board && !wire && !note && <>
            <strong className="text-xs">Junction {junctionLabel(doc, junction.id)}</strong>
            {junctionNet && <div className="flex items-center gap-2 text-xs"><span aria-hidden className="inline-block h-3 w-3 rounded-full" style={{ background: junctionNet.color ?? junctionNet.wires[0]?.color ?? '#2563eb' }} /><span>{junctionNet.name}</span></div>}
            {junctionMembers.length > 0 && <p className="text-[10px] text-text-secondary">{junctionMembers.join(' · ')}</p>}
            <p className="text-[10px] text-text-secondary">Drag to move. Wires re-route to it. Deleting merges two-wire junctions back into one wire.</p>
            <button className={button} onClick={() => { const count = junctionWireCount(junction.id); if (count > 2 && !deleteConfirm) { setDeleteConfirm(true); return; } change(removeJunction(doc, junction.id)); setJunctionId(null); setSelectedJunctionIds([]); setDeleteConfirm(false); }}>Delete junction</button>
          </>}
          {board && <>
            <input aria-label="Board name" autoFocus={editingName} className={`${field} w-full`} value={board.name} onChange={e => e.target.value && editBoard({ name: e.target.value })} onBlur={() => setEditingName(false)} onKeyDown={e => { if (e.key === 'Enter') { e.currentTarget.blur(); setEditingName(false); } }} />
            <div className="flex gap-2">{(['width', 'height'] as const).map(k => <label key={k} className="text-xs flex-1">{k}<input type="number" min={80} step={20} className={`${field} w-full`} value={board[k]} onChange={e => editBoard({ [k]: Math.max(80, Number(e.target.value) || 80) })} /></label>)}</div>
            <button className={button} aria-expanded={showMetadata} onClick={() => setShowMetadata(v => !v)}>Board and pin details</button>
            {showMetadata && <div className="space-y-2 rounded border border-border p-2">
              <label className="block text-xs">Board notes<textarea aria-label="Board notes" className={`${field} mt-1 w-full`} value={board.notes ?? ''} onChange={e => editBoard({ notes: e.target.value })} /></label>
              <div className="flex items-center gap-2 text-xs"><label>Board colour <input aria-label="Board colour" type="color" value={board.color ?? '#4b5563'} onChange={e => editBoard({ color: e.target.value })} /></label><label className="flex-1">I²C address<input aria-label="Board I2C address" className={`${field} mt-1 w-full`} value={board.i2cAddress ?? ''} placeholder="0x68" onChange={e => editBoard({ i2cAddress: e.target.value || undefined })} /></label></div>
            </div>}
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
                {showMetadata && <div className="grid w-full grid-cols-2 gap-1 pb-2">
                  <label className="text-[10px]">Voltage<select aria-label={`${p.name} voltage`} className={`${field} w-full`} value={p.voltage ?? ''} onChange={e => set({ voltage: e.target.value === '' ? undefined : e.target.value === 'other' ? 'other' : Number(e.target.value) })}><option value="">Unspecified</option><option value="3.3">3.3 V</option><option value="5">5 V</option><option value="other">Other</option></select></label>
                  <label className="text-[10px]">Pin number<input aria-label={`${p.name} pin number`} className={`${field} w-full`} value={p.number ?? ''} onChange={e => set({ number: e.target.value || undefined })} /></label>
                  <label className="text-[10px]">Functions<input aria-label={`${p.name} functions`} className={`${field} w-full`} placeholder="I2C-SDA, ADC" value={p.functions?.join(', ') ?? ''} onChange={e => set({ functions: e.target.value ? e.target.value.split(',').map(value => value.trim()).filter(Boolean) : undefined })} /></label>
                  <label className="text-[10px]">Direction<select aria-label={`${p.name} direction`} className={`${field} w-full`} value={p.direction ?? ''} onChange={e => set({ direction: (e.target.value || undefined) as Pin['direction'] })}><option value="">Unspecified</option><option value="input">Input</option><option value="output">Output</option><option value="bidirectional">Bidirectional</option></select></label>
                </div>}
              </div>); })}
            <button className={button} onClick={keep}>Save to My boards</button>{' '}
            <button className={button} onClick={flipBoard}>Flip left/right pins</button>{' '}
            <button className={button} onClick={() => { setFrom(null); if (doc.wires.some(w => (!isJunctionRef(w.from) && w.from.board === board.id) || (!isJunctionRef(w.to) && w.to.board === board.id))) { setSelectedBoardIds([board.id]); setDeleteConfirm(true); } else { change(removeBoard(doc, board.id)); setBoardId(null); setSelectedBoardIds([]); } }}>Delete board and its wires</button>
          </>}
          {showList && !board && !wire && !junction && !note && <>
            <div className="flex items-center gap-2"><strong className="text-xs mr-auto">{doc.wires.length} wires · {nets.length} nets</strong><button className={button} disabled={!doc.wires.length} onClick={copyList}>Copy list</button></div>
            {doc.wires.length === 0 && <p className="text-xs text-text-secondary">Click one pin or junction, then another, to add a wire. Click a wire while wiring to join it.</p>}
            {nets.map(net => <section key={net.id} className="rounded border border-border p-2 space-y-1">
              <div className="flex items-center gap-1"><input aria-label="Net name" className={`${field} min-w-0 flex-1`} value={doc.nets?.find(item => item.id === net.id)?.name ?? ''} placeholder={net.name} onChange={e => { if (e.target.value.trim()) change(setWiringNet(doc, net.id, { name: e.target.value })); }} /><input aria-label="Net colour" type="color" value={net.color ?? net.wires[0]?.color ?? '#2563eb'} onChange={e => change(setWiringNet(doc, net.id, { color: e.target.value }))} /></div>
              <p className="text-[10px] text-text-secondary">{[...net.pins.map(ref => endName(ref)), ...net.junctions.map(ref => `join point ${junctionLabel(doc, ref.junction)}`)].join(' · ')}</p>
              {net.wires.map(w => <button key={w.id} className="flex w-full items-center gap-2 text-left text-xs py-1 border-b border-border" onClick={() => { setWireId(w.id); setBoardId(null); setSelectedBoardIds([]); clearExtras(); }}><span aria-hidden className="inline-block w-3 h-3 rounded-full shrink-0" style={{ background: net.color ?? w.color }} /><span>{endName(w.from)} → {endName(w.to)}{w.label ? ` (${w.label})` : ''}</span></button>)}
            </section>)}
          </>}
          {showChecks && !board && !wire && !junction && !note && <section className="space-y-2"><strong className="text-xs">Advisory checks</strong><p className="text-[10px] text-text-secondary">These warnings are informational and never block saving.</p>{checks.length ? checks.map(check => <div key={check.id} className="rounded border border-status-warning p-2 text-xs"><p>{check.message}</p><button className={`${button} mt-1`} onClick={() => change({ ...doc, dismissedChecks: [...(doc.dismissedChecks ?? []), check.id] })}>Dismiss</button></div>) : <p className="text-xs text-text-secondary">No current warnings.</p>}{(doc.dismissedChecks?.length ?? 0) > 0 && <button className={button} onClick={() => change({ ...doc, dismissedChecks: [] })}>Restore dismissed checks</button>}</section>}
          {wire && !board && !junction && !note && <>
            <label className="text-xs block">Colour <input type="color" value={wire.color} onChange={e => change({ ...doc, wires: doc.wires.map(w => w.id === wire.id ? { ...w, color: e.target.value } : w) })} /></label>
            <input aria-label="Wire label" placeholder="Label (optional)" className={`${field} w-full`} value={wire.label ?? ''} onChange={e => change({ ...doc, wires: doc.wires.map(w => w.id === wire.id ? { ...w, label: e.target.value } : w) })} />
            <p className="text-[10px] text-text-secondary">{endName(wire.from)} → {endName(wire.to)}</p>
            <button className={button} onClick={addJunctionToSelectedWire}>Add junction (J)</button>
            <button className={button} onClick={() => { setWireId(null); change(removeWire(doc, wire.id)); }}>Delete wire</button>
          </>}
        </aside>}
      </div>
    </div>
  );
}
