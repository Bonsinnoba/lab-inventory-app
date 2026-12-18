import { useEffect, useMemo, useRef, useState, type WheelEvent as ReactWheelEvent } from 'react';
import { Grid } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { getAllResources, getResourceText, isLocalResourceRuntime, listMarkdownSavedVersions, readMarkdownSavedVersion, saveResourceText, uploadFile, type MarkdownSavedVersion, type Resource } from '../api/resources';
import { openWiringDiagram, saveWiringDiagram } from '../api/wiring';
import { PRESETS, presetBoard } from '../lib/wiring-presets';
import { guessType, removeBoard, removePin, validate, wireColor, type Board, type Pin, type PinRef, type PinType, type Side, type WiringDiagram } from '../lib/wiring-format';
import { orthogonalPath, orthogonalPathWithBridges, routeWire, wireLabelAnchor, type RoutePoint } from '../lib/wiring-routing';
import { printWiringSvg, saveBlob, wiringCsv, wiringExportName, wiringMarkdown, wiringPng, wiringSvg } from '../lib/wiring-export';
import { deriveWiringNets, setWiringNet, wiringChecks } from '../lib/wiring-nets';
import { importWiringText, wiringText } from '../lib/wiring-text';
import { parseSingleWiringBoard, parseWiringBoardLibrary, serializeSingleWiringBoard, serializeWiringBoardLibrary, WIRING_LIBRARY_SUFFIX } from '../lib/wiring-library';
import { describeWiringDiff, diffWiringDiagrams } from '../lib/wiring-history';
import { loadWiringBenchProgress, saveWiringBenchProgress, wiringBenchColorName, wiringBenchSteps } from '../lib/wiring-bench';
import { captureAccountSession } from '../api/auth';

const SIDES: Side[] = ['left', 'right', 'top', 'bottom'];
const LIBRARY = 'labos.wiring.myBoards';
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
  const [selectedBoardIds, setSelectedBoardIds] = useState<string[]>([]);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [showGrid, setShowGrid] = useState(() => { try { return localStorage.getItem('labos.wiring.showGrid') !== 'false'; } catch { return true; } });
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [showMetadata, setShowMetadata] = useState(false);
  const [hoveredPin, setHoveredPin] = useState<PinRef | null>(null);
  const [from, setFrom] = useState<PinRef | null>(null);
  const [zoom, setZoom] = useState(1);
  const [newPins, setNewPins] = useState('');
  const [side, setSide] = useState<Side>('left');
  const [library, setLibrary] = useState(readLibrary);
  const editorRoot = useRef<HTMLDivElement>(null);
  const drag = useRef<{ ids: string[]; dx: number; dy: number; origins: Record<string, { x: number; y: number }> } | null>(null);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const resize = useRef<{ id: string } | null>(null);
  const spaceHeld = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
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
    editVersion.current++; setDoc(prev); setDirty(true); setFrom(null); setMessage('');
    if (!prev.boards.some(b => b.id === boardId)) setBoardId(null);
    if (!prev.wires.some(w => w.id === wireId)) setWireId(null);
  };
  const pinName = (ref: PinRef) => { const b = doc?.boards.find(x => x.id === ref.board); return `${b?.name} ${b?.pins.find(p => p.id === ref.pin)?.name}`; };
  const copyList = async () => {
    try { await navigator.clipboard.writeText((doc?.wires ?? []).map(w => `${pinName(w.from)} -> ${pinName(w.to)}${w.label ? ` (${w.label})` : ''}`).join('\n')); setMessage('Wiring list copied'); }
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
      if (e.key === 'Escape') { setFrom(null); setDeleteConfirm(false); setImportDialog(false); setShowBoardLibrary(false); setShowBench(false); setShowHistory(false); }
      if (!typing && e.code === 'Space') { spaceHeld.current = true; e.preventDefault(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); }
      if (!typing && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); deleteSelection(); }
      if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateBoard(); }
      if (!typing && e.key.toLowerCase() === 'f') { e.preventDefault(); fitDiagram(); }
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') spaceHeld.current = false; };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', up); };
  });

  const board = doc?.boards.find(b => b.id === boardId);
  const wire = doc?.wires.find(w => w.id === wireId);
  const deleteSelection = () => {
    if (!doc) return;
    if (wireId) { change({ ...doc, wires: doc.wires.filter(w => w.id !== wireId) }); setWireId(null); return; }
    const ids = selectedBoardIds.length ? selectedBoardIds : boardId ? [boardId] : [];
    if (!ids.length) return;
    const hasWires = doc.wires.some(w => ids.includes(w.from.board) || ids.includes(w.to.board));
    if (hasWires && !deleteConfirm) { setDeleteConfirm(true); return; }
    const next = ids.reduce((currentDoc, id) => removeBoard(currentDoc, id), doc);
    change(next); setBoardId(null); setSelectedBoardIds([]); setDeleteConfirm(false);
  };
  const duplicateBoard = () => {
    if (!doc) return;
    const selected = doc.boards.find(b => b.id === boardId) ?? doc.boards.find(b => b.id === selectedBoardIds.at(-1));
    if (!selected) return;
    const copy = { ...selected, id: uid(), name: `${selected.name} copy`, x: selected.x + 40, y: selected.y + 40, pins: selected.pins.map(p => ({ ...p, id: uid() })) };
    change({ ...doc, boards: [...doc.boards, copy] }); setBoardId(copy.id); setSelectedBoardIds([copy.id]); setWireId(null);
  };
  const fitDiagram = () => {
    const viewport = scrollRef.current;
    if (!viewport || !doc || !doc.boards.length) { setZoom(1); return; }
    const minX = Math.min(...doc.boards.map(b => b.x)), minY = Math.min(...doc.boards.map(b => b.y));
    const maxX = Math.max(...doc.boards.map(b => b.x + sizeOf(b).w)), maxY = Math.max(...doc.boards.map(b => b.y + sizeOf(b).h));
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
  const flipBoard = () => board && editBoard({ pins: board.pins.map(p => ({ ...p, side: p.side === 'left' ? 'right' : p.side === 'right' ? 'left' : p.side })) });
  const editBoardFor = (id: string, patch: Partial<Board>, record = true) => doc && change({ ...doc, boards: doc.boards.map(b => b.id === id ? { ...b, ...patch } : b) }, record);
  const editBoard = (patch: Partial<Board>) => board && editBoardFor(board.id, patch);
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
  const wireRoutes = useMemo(() => {
    const routes = new Map<string, RoutePoint[]>();
    if (!doc) return routes;
    const sizes = Object.fromEntries(doc.boards.map(b => [b.id, sizeOf(b)]));
    const previous: RoutePoint[][] = [];
    for (const w of doc.wires) {
      const route = routeWire(point(w.from), point(w.to), doc.boards, sizes, previous);
      routes.set(w.id, route); previous.push(route);
    }
    return routes;
  }, [doc]);
  const nets = useMemo(() => doc ? deriveWiringNets(doc) : [], [doc]);
  const benchSteps = useMemo(() => doc ? wiringBenchSteps(doc) : [], [doc]);
  const benchStep = benchSteps[benchIndex];
  const completedBenchCount = benchSteps.filter(step => benchDone.includes(step.id)).length;
  const toggleBenchStep = (id: string) => setBenchDone(currentIds => currentIds.includes(id) ? currentIds.filter(value => value !== id) : [...currentIds, id]);
  const checks = useMemo(() => doc ? wiringChecks(doc) : [], [doc]);
  const wireNets = useMemo(() => new Map(nets.flatMap(net => net.wires.map(w => [w.id, net] as const))), [nets]);
  const unroutedWires = [...wireRoutes.values()].filter(route => route.length === 0).length;
  const historyDiff = historyBeforeId && historyAfterId && historyDiagrams[historyBeforeId] && historyDiagrams[historyAfterId] ? describeWiringDiff(diffWiringDiagrams(historyDiagrams[historyBeforeId], historyDiagrams[historyAfterId])) : [];
  const activePin = from ?? hoveredPin;
  const wireIsEmphasized = (id: string) => {
    if (activePin) return wireNets.get(id)?.pins.some(pin => pin.board === activePin.board && pin.pin === activePin.pin) ?? false;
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
  const width = Math.max(1200, ...(doc?.boards.map(b => b.x + sizeOf(b).w + 300) ?? []));
  const height = Math.max(800, ...(doc?.boards.map(b => b.y + sizeOf(b).h + 300) ?? []));

  return (
    <div ref={editorRoot} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg text-text-primary">
      <div className="wiring-editor-toolbar flex h-10 shrink-0 flex-nowrap items-center gap-1 overflow-x-auto border-b border-border bg-surface px-2 py-1">
        <span role="status" className="shrink-0 max-w-40 truncate px-1 text-[10px] text-text-secondary">{from ? 'Choose second pin' : unroutedWires ? `${unroutedWires} unrouted` : message || (dirty ? 'Unsaved' : '')}</span>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Add board" disabled={!doc} onClick={() => place()}>Add</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Shared boards" disabled={!doc || libraryBusy} onClick={() => void openBoardLibrary()}>Boards</button>
        <button className={`${button} shrink-0 whitespace-nowrap`} title="Import wiring text" disabled={!doc} onClick={() => { setImportDialog(true); setImportPreview(null); }}>Import</button>
        <select aria-label="Standard boards" className={`${field} max-w-36 shrink-0`} value="" disabled={!doc} onChange={e => { const p = PRESETS.find(x => x.name === e.target.value); if (p) place(presetBoard(p)); }}><option value="">Standard boards</option>{PRESETS.map(p => <option key={p.name}>{p.name}</option>)}</select>
        {library.length > 0 && <select aria-label="My boards" className={`${field} max-w-28 shrink-0`} value="" disabled={!doc} onChange={e => place(library.find(b => b.name === e.target.value))}><option value="">My boards</option>{library.map(b => <option key={b.name}>{b.name}</option>)}</select>}
        <button className={`${button} shrink-0`} title="Undo" aria-label="Undo" disabled={!doc} onClick={undo}>Undo</button>
        <button className={`${button} shrink-0`} title="Duplicate selected" disabled={!doc || (!boardId && !selectedBoardIds.length)} onClick={duplicateBoard}>Duplicate</button>
        <button className={`${button} shrink-0`} title="Delete selected" disabled={!doc || (!boardId && !selectedBoardIds.length && !wireId)} onClick={deleteSelection}>Delete</button>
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
        {deleteConfirm && <span role="alert" className="flex items-center gap-1 text-xs">Delete selected board(s) and connected wires? <button className={button} onClick={deleteSelection}>Confirm delete</button><button className={button} onClick={() => setDeleteConfirm(false)}>Cancel</button></span>}
      </div>
      {showBench && doc && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"><section role="dialog" aria-modal="false" aria-labelledby="wiring-bench-title" className="w-full max-w-3xl space-y-5 rounded-xl border border-border bg-surface p-6 shadow-2xl"><header className="flex items-start"><div className="mr-auto"><h2 id="wiring-bench-title" className="text-xl font-semibold">Bench build</h2><p className="mt-1 text-sm text-text-secondary">{resource.name.replace(/\.wiring\.json$/i, '')} · {completedBenchCount} of {benchSteps.length} connections complete</p></div><button className={button} onClick={() => setShowBench(false)}>Close</button></header>{benchStep ? <><div className="rounded-xl border border-border p-6"><p className="text-xs text-text-secondary">Connection {Math.min(benchIndex + 1, benchSteps.length)} of {benchSteps.length}</p><p className="my-5 text-2xl font-semibold leading-relaxed">{benchStep.instruction}</p><div className="flex items-center gap-3"><span aria-hidden className="h-6 w-6 rounded-full border border-border" style={{ backgroundColor: benchStep.color }} /><code className="text-sm">{wiringBenchColorName(benchStep.color)} · {benchStep.color}</code></div><label className="mt-6 flex items-center gap-3 text-base"><input type="checkbox" className="h-5 w-5" checked={benchDone.includes(benchStep.id)} onChange={() => toggleBenchStep(benchStep.id)} />Mark this connection complete</label></div><div className="flex items-center gap-3"><button className={button} disabled={benchIndex <= 0} onClick={() => setBenchIndex(index => Math.max(0, index - 1))}>Previous</button><button className={`${button} ml-auto`} disabled={benchIndex >= benchSteps.length || (benchIndex === benchSteps.length - 1 && !benchStep?.id)} onClick={() => setBenchIndex(index => Math.min(benchSteps.length, index + 1))}>Next</button></div></> : <div className="space-y-3 rounded-xl border border-status-success p-6"><p className="text-lg font-semibold">Build complete</p><p className="text-sm text-text-secondary">{completedBenchCount === benchSteps.length ? `All ${benchSteps.length} connections are marked complete.` : `${benchSteps.length - completedBenchCount} connections remain incomplete.`}</p><button className={button} onClick={() => { const nextStep = benchSteps.findIndex(step => !benchDone.includes(step.id)); setBenchIndex(nextStep < 0 ? 0 : nextStep); }}>{completedBenchCount === benchSteps.length ? "Review from the beginning" : "Resume next incomplete step"}</button></div>}<p role="status" className="text-xs text-text-secondary">{wakeLockAvailable ? 'Keep-awake is on.' : 'Keep-awake is unavailable in this runtime.'} {benchProgressSaved ? 'Progress is saved on this device.' : 'Progress could not be saved on this device.'} Press Esc to exit.</p></section></div>}
      {importDialog && doc && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"><section role="dialog" aria-modal="false" aria-labelledby="wiring-import-title" className="w-full max-w-2xl space-y-3 rounded border border-border bg-surface p-4"><header className="flex items-center"><h2 id="wiring-import-title" className="mr-auto font-semibold">Import wiring text</h2><button className={button} onClick={() => setImportDialog(false)}>Cancel</button></header><p className="text-xs text-text-secondary">Add connections between existing boards and pins. Import never removes or replaces wires.</p><textarea aria-label="Wiring text to import" className={`${field} min-h-40 w-full`} placeholder={'Nano.A4 -> MPU6050.SDA (blue)\nNano.A5 -> MPU6050.SCL (yellow)'} value={importValue} onChange={e => { setImportValue(e.target.value); setImportPreview(null); }} /><div className="flex gap-2"><button className={button} onClick={() => setImportPreview(importWiringText(doc, importValue))}>Review import</button>{importPreview && <button className={button} disabled={!importPreview.wires.length} onClick={() => { change({ ...doc, wires: [...doc.wires, ...importPreview.wires] }); setWireId(importPreview.wires[0]?.id ?? null); setBoardId(null); setImportDialog(false); setImportValue(''); setImportPreview(null); }}>Add {importPreview.wires.length} wire{importPreview.wires.length === 1 ? '' : 's'}</button>}</div>{importPreview && <div aria-live="polite" className="max-h-40 overflow-auto space-y-1 text-xs"><p>{importPreview.wires.length} new connection{importPreview.wires.length === 1 ? '' : 's'} ready.</p>{importPreview.issues.map(issue => <p key={issue} role="status" className="text-status-warning">{issue}</p>)}</div>}</section></div>}
      {showHistory && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"><section role="dialog" aria-modal="false" aria-labelledby="wiring-history-title" className="flex max-h-[95%] w-full max-w-3xl flex-col gap-3 rounded border border-border bg-surface p-4"><header className="flex items-center"><h2 id="wiring-history-title" className="mr-auto font-semibold">Wiring diagram history</h2><button className={button} onClick={() => setShowHistory(false)}>Close</button></header><p className="text-xs text-text-secondary">Saved versions from this authoring PC. Restoring saves the selected version as a new revision through the normal revision check. Save or discard your current draft before restoring.</p>{historyError && <p role="alert" className="text-xs text-status-danger">{historyError}</p>}{historyBusy && <p role="status" className="text-xs">Loading saved versions…</p>}<div className="min-h-0 space-y-2 overflow-auto">{historyVersions.map(version => <div key={version.change_id} className="flex flex-wrap items-center gap-2 rounded border border-border p-2"><span className="mr-auto text-xs">{new Date(version.created_at).toLocaleString()} · {version.status} · {version.size_bytes.toLocaleString()} bytes</span><button className={button} disabled={historyBusy} onClick={() => void inspectHistoryVersion(version, 'before')}>Compare as older</button><button className={button} disabled={historyBusy} onClick={() => void inspectHistoryVersion(version, 'after')}>Compare as newer</button><button className={button} disabled={historyBusy || dirty || !historyDiagrams[version.change_id]} onClick={() => void restoreHistoryVersion(version.change_id)}>Restore</button></div>)}{!historyBusy && !historyVersions.length && !historyError && <p className="text-xs text-text-secondary">No saved local versions yet.</p>}</div>{historyDiff.length > 0 && <div className="rounded border border-border p-3"><strong className="text-xs">Changes from older to newer</strong><ul className="mt-1 list-disc pl-5 text-xs">{historyDiff.map(item => <li key={item}>{item}</li>)}</ul></div>}</section></div>}
      {showBoardLibrary && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"><section role="dialog" aria-modal="false" aria-labelledby="wiring-library-title" className="flex max-h-[95%] w-full max-w-3xl flex-col gap-3 overflow-hidden rounded border border-border bg-surface p-4"><header className="flex items-center"><h2 id="wiring-library-title" className="mr-auto font-semibold">Shared board library</h2><button className={button} onClick={() => setShowBoardLibrary(false)}>Close</button></header><p className="text-xs text-text-secondary">This is a synced Resource file. Resource visibility and edit permissions control access; inserted boards are independent copies.</p><div className="flex gap-2"><select aria-label="Select shared board library" className={`${field} min-w-0 flex-1`} value={sharedLibrary?.id ?? ''} onChange={e => { const target = libraryResources.find(item => item.id === e.target.value); if (target) void loadBoardLibrary(target); else { setSharedLibrary(null); setSharedBoards([]); setLibraryDirty(false); } }}><option value="">Choose a library…</option>{libraryResources.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className={button} disabled={libraryBusy} onClick={() => void openBoardLibrary()}>Refresh</button></div>{!sharedLibrary && <div className="flex items-center gap-2"><select aria-label="Folder for new shared library" className={`${field} min-w-0 flex-1`} value={libraryFolder} onChange={e => setLibraryFolder(e.target.value)}><option value="">Create in Resources root</option>{resourceFolders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select><button className={button} disabled={libraryBusy} onClick={() => void createBoardLibrary()}>Create library</button></div>}{sharedLibrary && <><div className="flex flex-wrap items-center gap-2"><select aria-label="Diagram board to copy into library" className={`${field} min-w-0 flex-1`} value={libraryBoardId || boardId || ''} onChange={e => setLibraryBoardId(e.target.value)}><option value="">Choose a diagram board…</option>{doc?.boards.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button className={button} disabled={libraryBusy || !(doc?.boards.some(item => item.id === (libraryBoardId || boardId)))} onClick={() => addBoardToLibrary(doc?.boards.find(item => item.id === (libraryBoardId || boardId)))}>Add board</button><label className={`${button} cursor-pointer`}>Import board<input aria-label="Import single board JSON" type="file" accept="application/json,.json" className="hidden" onChange={e => { void importBoardFile(e.target.files?.[0]); e.currentTarget.value = ''; }} /></label><button className={button} disabled={!libraryDirty || libraryBusy} onClick={() => void saveBoardLibrary()}>{libraryBusy ? 'Saving…' : 'Save shared library'}</button></div><input aria-label="Search shared boards" className={field} placeholder="Search boards…" value={librarySearch} onChange={e => setLibrarySearch(e.target.value)} /><div className="min-h-0 flex-1 space-y-2 overflow-auto">{sharedBoards.filter(item => item.name.toLowerCase().includes(librarySearch.toLowerCase())).map(item => <div key={item.id} className="flex flex-wrap items-center gap-2 rounded border border-border p-2"><input aria-label="Shared board name" className={`${field} min-w-0 flex-1`} value={item.name} onChange={e => { const name = e.target.value; setSharedBoards(items => items.map(boardItem => boardItem.id === item.id ? { ...boardItem, name } : boardItem)); setLibraryDirty(true); }} /><span className="text-xs text-text-secondary">{item.pins.length} pins</span><button className={button} onClick={() => place(item)}>Insert copy</button><button className={button} onClick={() => saveBlob(new Blob([serializeSingleWiringBoard(item)], { type: 'application/json' }), `${item.name.replace(/[\\/:*?"<>|]/g, '-')}.board.json`)}>Export</button><button className={button} onClick={() => { setSharedBoards(items => items.filter(boardItem => boardItem.id !== item.id)); setLibraryDirty(true); }}>Delete</button></div>)}{!sharedBoards.length && <p className="text-xs text-text-secondary">This library has no boards yet.</p>}</div></>}{libraryMessage && <p role="status" className="text-xs text-text-secondary">{libraryMessage}</p>}</section></div>}
      <div className="flex flex-1 min-h-0">
        {!doc && message && <div role="alert" className="absolute left-1/2 top-20 z-10 w-[min(42rem,calc(100%-2rem))] -translate-x-1/2 rounded border border-status-danger bg-surface p-4 text-sm text-status-danger">Could not open this wiring diagram. It has not been changed. Close it and refresh the resource list before trying again. Details: {message}</div>}
        <div ref={scrollRef} className={`wiring-canvas-viewport flex-1 overflow-auto ${showGrid ? '' : 'wiring-canvas-no-grid'}`} onPointerMove={e => {
          if (pan.current && scrollRef.current) { scrollRef.current.scrollLeft = pan.current.left - (e.clientX - pan.current.x); scrollRef.current.scrollTop = pan.current.top - (e.clientY - pan.current.y); }
        }} onPointerUp={() => { pan.current = null; }} onPointerCancel={() => { pan.current = null; }}>
          <svg ref={svgRef} width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} className={`touch-none select-none ${pan.current ? 'cursor-grabbing' : 'cursor-crosshair'}`} onWheel={wheelZoom} onPointerDown={e => {
            if (e.target !== e.currentTarget || !(e.button === 1 || spaceHeld.current || e.button === 0)) return;
            const viewport = scrollRef.current; if (!viewport) return;
            e.currentTarget.setPointerCapture(e.pointerId); pan.current = { x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
            if (e.target === e.currentTarget) { setBoardId(null); setWireId(null); setSelectedBoardIds([]); }
          }}>
            {doc?.boards.map(b => { const { w, h } = sizeOf(b); return (
              <g key={b.id}>
                <rect x={b.x} y={b.y} width={w} height={h} rx={6} className="fill-current text-surface-raised cursor-move" style={b.color ? { fill: b.color } : undefined} stroke={selectedBoardIds.includes(b.id) || b.id === boardId ? '#2563eb' : '#6b7280'}
                  onDoubleClick={e => { e.stopPropagation(); setBoardId(b.id); setSelectedBoardIds([b.id]); setWireId(null); setEditingName(true); }}
                  onPointerDown={e => { e.stopPropagation(); if (e.shiftKey && selectedBoardIds.includes(b.id)) { setSelectedBoardIds(selectedBoardIds.filter(id => id !== b.id)); setBoardId(null); return; } const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); const ids = e.shiftKey ? [...selectedBoardIds, b.id] : selectedBoardIds.includes(b.id) ? selectedBoardIds : [b.id]; const origins = Object.fromEntries(doc.boards.filter(o => ids.includes(o.id)).map(o => [o.id, { x: o.x, y: o.y }])); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { ids, dx: (e.clientX - r.left) / zoom - b.x, dy: (e.clientY - r.top) / zoom - b.y, origins }; remember(); setSelectedBoardIds(ids); setBoardId(b.id); setWireId(null); }}
                  onPointerMove={e => { const d = drag.current; if (!d?.ids.includes(b.id)) return; const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); let x = Math.max(20, Math.round((e.clientX - r.left) / zoom - d.dx)), y = Math.max(20, Math.round((e.clientY - r.top) / zoom - d.dy)); if (snapToGrid) { x = Math.max(20, Math.round(x / 20) * 20); y = Math.max(20, Math.round(y / 20) * 20); } const origin = d.origins[b.id]; const dx = x - origin.x, dy = y - origin.y; change({ ...doc, boards: doc.boards.map(o => d.ids.includes(o.id) ? { ...o, x: d.origins[o.id].x + dx, y: d.origins[o.id].y + dy } : o) }, false); }}
                  onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
                <text x={b.x + w / 2} y={b.y + 20} textAnchor="middle" fontSize={13} fontWeight={600} className="fill-current pointer-events-none">{b.name}</text>
                <rect x={b.x + w - 7} y={b.y + h - 7} width={14} height={14} rx={2} fill="#2563eb" className="cursor-nwse-resize" aria-label={`Resize ${b.name}`}
                  onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); resize.current = { id: b.id }; remember(); setBoardId(b.id); }}
                  onPointerMove={e => { if (resize.current?.id !== b.id) return; const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect(); const x = (e.clientX - r.left) / zoom, y = (e.clientY - r.top) / zoom; editBoardFor(b.id, { width: Math.max(80, Math.round((x - b.x) / 20) * 20), height: Math.max(80, Math.round((y - b.y) / 20) * 20) }, false); }}
                  onPointerUp={() => { resize.current = null; }} onPointerCancel={() => { resize.current = null; }} />
              </g>); })}
            {doc?.wires.map((w, wireIndex) => { const route = wireRoutes.get(w.id) ?? []; const d = orthogonalPath(route); const displayPath = orthogonalPathWithBridges(route, doc.wires.slice(0, wireIndex).map(previous => wireRoutes.get(previous.id) ?? [])); const label = wireLabelAnchor(route, w.label ?? ''); const emphasized = wireIsEmphasized(w.id); const color = wireNets.get(w.id)?.color ?? w.color; return (
              <g key={w.id} className="cursor-pointer" onClick={() => { setWireId(w.id); setBoardId(null); setSelectedBoardIds([]); }}>
                <path d={d} fill="none" stroke="transparent" strokeWidth={12} opacity={emphasized ? 1 : .16} />
                <path d={displayPath} fill="none" stroke="var(--color-bg)" strokeWidth={w.id === wireId ? 7 : 5} opacity={emphasized ? 1 : .16} />
                <path d={displayPath} fill="none" stroke={color} strokeWidth={w.id === wireId ? 4 : 2} opacity={emphasized ? 1 : .16} />
                {w.label && label && <text x={label.x} y={label.y} transform={label.rotation ? `rotate(${label.rotation} ${label.x} ${label.y})` : undefined} fontSize={11} textAnchor="middle" className="fill-current" paintOrder="stroke" stroke="var(--color-bg)" strokeWidth={4}>{w.label}</text>}
              </g>); })}
            {doc?.boards.map(b => b.pins.map(p => { const at = pinPoint(b, p); return (
              <g key={p.id} className="cursor-crosshair" onClick={() => clickPin(b, p)} onMouseEnter={() => setHoveredPin({ board: b.id, pin: p.id })} onMouseLeave={() => setHoveredPin(null)}>
                <circle cx={at.x} cy={at.y} r={6} fill={from?.board === b.id && from?.pin === p.id ? '#f59e0b' : (p.type ?? guessType(p.name)) === 'power' ? '#dc2626' : (p.type ?? guessType(p.name)) === 'ground' ? '#374151' : '#9ca3af'} stroke={(p.type ?? guessType(p.name)) === 'ground' ? '#f9fafb' : 'none'} strokeWidth={1.5} />
                <text x={at.x - at.dx * 10} y={at.y - at.dy * 14 + 4} textAnchor={at.dx < 0 ? 'start' : at.dx > 0 ? 'end' : 'middle'} fontSize={11} className="fill-current">{p.name}</text>
              </g>); }))}
          </svg>
        </div>
        {(board || wire || showList || showChecks) && doc && <aside className="w-72 overflow-y-auto border-l border-border bg-surface p-3 space-y-2">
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
            <button className={button} onClick={() => { setFrom(null); if (doc.wires.some(w => w.from.board === board.id || w.to.board === board.id)) { setSelectedBoardIds([board.id]); setDeleteConfirm(true); } else { change(removeBoard(doc, board.id)); setBoardId(null); setSelectedBoardIds([]); } }}>Delete board and its wires</button>
          </>}
          {showList && !board && !wire && <>
            <div className="flex items-center gap-2"><strong className="text-xs mr-auto">{doc.wires.length} wires · {nets.length} nets</strong><button className={button} disabled={!doc.wires.length} onClick={copyList}>Copy list</button></div>
            {doc.wires.length === 0 && <p className="text-xs text-text-secondary">Click one pin, then another, to add a wire.</p>}
            {nets.map(net => <section key={net.id} className="rounded border border-border p-2 space-y-1">
              <div className="flex items-center gap-1"><input aria-label="Net name" className={`${field} min-w-0 flex-1`} value={doc.nets?.find(item => item.id === net.id)?.name ?? ''} placeholder={net.name} onChange={e => { if (e.target.value.trim()) change(setWiringNet(doc, net.id, { name: e.target.value })); }} /><input aria-label="Net colour" type="color" value={net.color ?? net.wires[0]?.color ?? '#2563eb'} onChange={e => change(setWiringNet(doc, net.id, { color: e.target.value }))} /></div>
              <p className="text-[10px] text-text-secondary">{net.pins.map(ref => pinName(ref)).join(' · ')}</p>
              {net.wires.map(w => <button key={w.id} className="flex w-full items-center gap-2 text-left text-xs py-1 border-b border-border" onClick={() => { setWireId(w.id); setBoardId(null); setSelectedBoardIds([]); }}><span aria-hidden className="inline-block w-3 h-3 rounded-full shrink-0" style={{ background: net.color ?? w.color }} /><span>{pinName(w.from)} → {pinName(w.to)}{w.label ? ` (${w.label})` : ''}</span></button>)}
            </section>)}
          </>}
          {showChecks && !board && !wire && <section className="space-y-2"><strong className="text-xs">Advisory checks</strong><p className="text-[10px] text-text-secondary">These warnings are informational and never block saving.</p>{checks.length ? checks.map(check => <div key={check.id} className="rounded border border-status-warning p-2 text-xs"><p>{check.message}</p><button className={`${button} mt-1`} onClick={() => change({ ...doc, dismissedChecks: [...(doc.dismissedChecks ?? []), check.id] })}>Dismiss</button></div>) : <p className="text-xs text-text-secondary">No current warnings.</p>}{(doc.dismissedChecks?.length ?? 0) > 0 && <button className={button} onClick={() => change({ ...doc, dismissedChecks: [] })}>Restore dismissed checks</button>}</section>}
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
