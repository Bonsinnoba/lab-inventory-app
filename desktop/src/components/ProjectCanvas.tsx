import { useLinkedRecord } from '../hooks/useLinkedRecord';
import {captureAccountSession,isAccountSessionCurrent} from '../api/auth';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { refreshProjectPlan } from '../api/project-plan-refresh';
import { connectorCurve, connectorLanes } from '../lib/canvas-connectors';
import { getCanvas, createBlock, updateBlock, deleteBlock, createConnector, deleteConnector, CanvasData, CanvasBlock, CanvasConnector } from '../api/canvas';
import { getResource, getResourceAccessUrl, Resource } from '../api/resources';
import { Plus, X, Image as ImageIcon, Video as VideoIcon, FileText, Music, Link as LinkIcon, Cable, ZoomIn, ZoomOut, Maximize2, Grid, Map, MousePointer2, Trash2, RotateCcw, PanelRight, Search, Crosshair, ChevronDown, ChevronUp, GripVertical } from 'lucide-react';
import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import AddBlockModal from './AddBlockModal';
import ResourceViewerModal from './ResourceViewerModal';
import FolderBrowserModal from './FolderBrowserModal';
import VideoResourcePoster from './VideoResourcePoster';

interface ProjectCanvasProps { projectId: string; }

const MIN_WIDTH = 120;
const MIN_HEIGHT = 80;
const DEFAULT_WIDTH = 320;
const DEFAULT_HEIGHT = 200;
const CANVAS_SIZE = { width: 2400, height: 1600 };
const ZOOM_MIN = 0.35;
const ZOOM_MAX = 1.6;
type BlockGeometry = Pick<CanvasBlock, 'x' | 'y' | 'width' | 'height'>;
type GeometryPatch = Pick<BlockGeometry, 'x' | 'y'> | Pick<BlockGeometry, 'width' | 'height'>;

const TYPE_ICON: Record<string, typeof ImageIcon> = {
  text: FileText, image: ImageIcon, video: VideoIcon, pdf: FileText, audio: Music, link: LinkIcon, folder: FileText,
};

const TYPE_LABEL: Record<string, string> = {
  text: 'Note', image: 'Image', video: 'Video', pdf: 'PDF', audio: 'Audio', link: 'Link', folder: 'Folder',
};

function BlockContent({ block, onOpen, connectMode }: { block: CanvasBlock; onOpen: () => void; connectMode: boolean }) {
  const { data: resource } = useQuery({ queryKey: ['resource', block.resource_id], queryFn: () => getResource(block.resource_id!), enabled: !!block.resource_id });
  const Icon = TYPE_ICON[block.block_type];
  const { data: previewUrl } = useQuery({ queryKey: ['resource-access-url', block.resource_id], queryFn: () => getResourceAccessUrl(block.resource_id!), enabled: !!block.resource_id });
  const hasImage = resource?.file_type === 'image';
  const hasVideo = resource?.file_type === 'video';
  const hasYoutube = resource?.file_type === 'youtube' && resource.thumbnail_url;
  return (
    <button onClick={(e) => { if (connectMode) return; e.stopPropagation(); onOpen(); }} className="w-full h-full relative group overflow-hidden text-left">
      {hasImage ? <img src={previewUrl || ''} alt={resource!.name} className="w-full h-full object-cover" /> : hasVideo ? <VideoResourcePoster resource={resource!}/> : hasYoutube ? <img src={resource!.thumbnail_url} alt={resource!.name} className="w-full h-full object-cover" /> : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-text-secondary bg-gradient-to-br from-surface-raised to-bg/40">
          {Icon && <Icon size={30} strokeWidth={1.4} />}
          <span className="text-[10px] font-mono uppercase tracking-wider">{TYPE_LABEL[block.block_type]}</span>
        </div>
      )}
      {!connectMode && <div className="absolute inset-0 flex items-center justify-center bg-bg/0 group-hover:bg-bg/55 transition-colors opacity-0 group-hover:opacity-100"><span className="text-[11px] text-text-primary bg-surface/95 border border-border px-2 py-1 rounded-sm">Open resource</span></div>}
    </button>
  );
}

export default function ProjectCanvas({ projectId }: ProjectCanvasProps) {
  const linked = useLinkedRecord(true);
  const queryClient = useQueryClient();
  const viewportRef = useRef<HTMLDivElement>(null);
  const { data: canvas, isLoading, error } = useQuery<CanvasData>({ queryKey: ['canvas', projectId], queryFn: () => getCanvas(projectId) });
  const [showAddBlock, setShowAddBlock] = useState(false);
  const [viewingResourceId, setViewingResourceId] = useState<string | null>(null);
  const [browsingFolderId, setBrowsingFolderId] = useState<string | null>(null);
  const [viewingResource, setViewingResource] = useState<Resource | null>(null);
  const [connectMode, setConnectMode] = useState(false);
  const [connectSource, setConnectSource] = useState<string | null>(null);
  const [connectReverse, setConnectReverse] = useState(false);
  const [connectorLabel, setConnectorLabel] = useState('');
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(null);
  const [confirmDeleteConnectorId, setConfirmDeleteConnectorId] = useState<string | null>(null);
  const [canvasError, setCanvasError] = useState<string | null>(null);
  const [liveGeometry, setLiveGeometry] = useState<Record<string, BlockGeometry>>({});
  const cancelGeometryGesture = useRef<(() => void) | null>(null);
  const savingGeometry = useRef(new Set<string>());
  const draftBases=useRef<Record<string,CanvasBlock>>({});
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({});
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.75);
  const [showGrid, setShowGrid] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [minimapCollapsed, setMinimapCollapsed] = useState(false);
  const [minimapPosition, setMinimapPosition] = useState<{ left: number; top: number } | null>(null);
  const canvasAreaRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLDivElement>(null);
  const minimapDragRef = useRef<{ offsetX: number; offsetY: number } | null>(null);
  const [canvasSearch, setCanvasSearch] = useState('');

  const invalidate = () => Promise.all([queryClient.invalidateQueries({ queryKey: ['canvas', projectId] }), refreshProjectPlan(queryClient, projectId)]);
  const mutationError = (err: unknown, fallback: string) => {
    const message = typeof err === 'string' ? err :
      err && typeof err === 'object' && 'message' in err && typeof err.message === 'string' ? err.message : '';
    setCanvasError(message.trim() || fallback);
  };
  const clearGeometry = (id: string) => setLiveGeometry(prev => {
    const next = { ...prev };
    delete next[id];
    return next;
  });
  const updateBlockMutation = useMutation({
    mutationFn: ({ id, patch, expected }: { id: string; patch: Parameters<typeof updateBlock>[1]; expected?: CanvasBlock; geometry?: boolean }) => updateBlock(id, {...patch,project_id:projectId},expected??canvas?.blocks.find(b=>b.id===id)),
    onSuccess: (saved, variables) => {
      queryClient.setQueryData<CanvasData>(['canvas', projectId], current => current && ({
        ...current, blocks: current.blocks.map(block => block.id === saved.id ? saved : block),
      }));
      if ('title' in variables.patch) delete draftBases.current[`title:${variables.id}`];
      if ('text_content' in variables.patch) setTextDrafts(prev => {
        if(prev[variables.id]!==variables.patch.text_content){if(prev[variables.id]!==undefined)draftBases.current[`text:${variables.id}`]=saved;return prev;}
        delete draftBases.current[`text:${variables.id}`];const next={...prev};delete next[variables.id];return next;
      });
      invalidate();
    },
    onError: (err, variables) => {
      mutationError(err, 'Failed to save canvas change');
      if (variables.geometry) void queryClient.invalidateQueries({ queryKey: ['canvas', projectId] });
    },
    onSettled: (_saved, _error, variables) => {
      if (!variables.geometry) return;
      savingGeometry.current.delete(variables.id);
      clearGeometry(variables.id);
    },
  });

  const saveGeometry = (block: CanvasBlock, patch: GeometryPatch) => {
    if (savingGeometry.current.size || updateBlockMutation.isPending) {
      if (!savingGeometry.current.has(block.id)) clearGeometry(block.id);
      return;
    }
    if ('x' in patch ? patch.x === block.x && patch.y === block.y : patch.width === block.width && patch.height === block.height) {
      clearGeometry(block.id);
      return;
    }
    savingGeometry.current.add(block.id);
    setCanvasError(null);
    setLiveGeometry(prev => ({ ...prev, [block.id]: { ...block, ...patch } }));
    updateBlockMutation.mutate({ id: block.id, expected: block, patch, geometry: true });
  };
  const createBlockMutation = useMutation({ mutationFn: (block: Parameters<typeof createBlock>[1]) => createBlock(projectId, block), onSuccess: () => { invalidate(); setShowAddBlock(false); }, onError: (err: any) => mutationError(err, 'Failed to create block') });
  // F2.2 DELETE HARDENING: optimistic cache removal + rollback on API failure.
  const deleteBlockMutation = useMutation({
    mutationFn: async (block: CanvasBlock) => {
      const blockId=block.id;
      // Pass the owning project so the local-first API can route the delete
      // through the workstation SQLite runtime and queue its sync outbox entry.
      await deleteBlock(blockId, projectId,block);
      return blockId;
    },
    onMutate: async (block:CanvasBlock) => {
      const id=block.id,session=captureAccountSession();
      await queryClient.cancelQueries({ queryKey: ['canvas', projectId] });
      const previousCanvas = queryClient.getQueryData<CanvasData>(['canvas', projectId]);
      queryClient.setQueryData<CanvasData | undefined>(['canvas', projectId], (current) => {
        if (!current) return current;
        return {
          ...current,
          blocks: current.blocks.filter((block) => block.id !== id),
          connectors: current.connectors.filter(
            (connector) => connector.source_block_id !== id && connector.target_block_id !== id
          ),
        };
      });
      setSelectedBlockId((selected) => selected === id ? null : selected);
      setConnectSource((source) => source === id ? null : source);
      return { previousCanvas,session };
    },
    onError: (err: any, _id, context) => {
      if(!context?.session||!isAccountSessionCurrent(context.session))return;
      if (context?.previousCanvas) queryClient.setQueryData(['canvas', projectId], context.previousCanvas);
      mutationError(err, 'Failed to delete block');
    },
    onSuccess: (_saved,block) => {setCanvasError(null);setLiveGeometry(prev=>{const next={...prev};delete next[block.id];return next;});setTextDrafts(prev=>{const next={...prev};delete next[block.id];return next;});delete draftBases.current[`text:${block.id}`];delete draftBases.current[`title:${block.id}`];},
    onSettled: () => invalidate(),
  });
  const createConnectorMutation = useMutation({
    mutationFn: (payload: Parameters<typeof createConnector>[1]) => createConnector(projectId, payload),
    onSuccess: async () => { setConnectSource(null); setConnectorLabel(''); await invalidate(); },
    onError: err => mutationError(err, 'Failed to create connector'),
  });
  const deleteConnectorMutation = useMutation({
    mutationFn: (connector: CanvasConnector) => deleteConnector(connector.id, projectId, connector),
    onSuccess: async (_result, connector) => {
      setSelectedConnectorId(current => current === connector.id ? null : current);
      setConfirmDeleteConnectorId(null);
      await invalidate();
    },
    onError: err => mutationError(err, 'Failed to remove connector'),
  });

  useEffect(() => { if (!viewingResourceId) { setViewingResource(null); return; } getResource(viewingResourceId).then(setViewingResource).catch(() => setViewingResource(null)); }, [viewingResourceId]);

  const geometryFor = useCallback((block: CanvasBlock) => liveGeometry[block.id] ?? block, [liveGeometry]);
  const blockById = useCallback((id: string) => canvas?.blocks.find((b) => b.id === id), [canvas]);
  const selectedBlock = canvas?.blocks.find((b) => b.id === selectedBlockId) ?? null;
  const selectedConnector = canvas?.connectors.find(connector => connector.id === selectedConnectorId);
  const lanes = useMemo(() => connectorLanes(canvas?.connectors ?? []), [canvas?.connectors]);
  const describeConnector = (connector: CanvasConnector) => {
    const name = (id: string) => {
      const block = blockById(id);
      return block?.title || (block ? TYPE_LABEL[block.block_type] : 'Block');
    };
    return `${name(connector.source_block_id)} → ${name(connector.target_block_id)}`;
  };
  const canEdit = canvas?.permissions?.can_edit === true;
  const filteredBlocks = useMemo(() => {
    const q = canvasSearch.trim().toLowerCase();
    if (!canvas?.blocks || !q) return canvas?.blocks || [];
    return canvas.blocks.filter(b => `${b.title || ''} ${b.text_content || ''} ${TYPE_LABEL[b.block_type] || b.block_type}`.toLowerCase().includes(q));
  }, [canvas, canvasSearch]);

  const fitToContent = useCallback(() => {
    if (!canvas?.blocks.length) { setZoom(0.75); return; }
    const maxX = Math.max(...canvas.blocks.map(b => b.x + b.width), 800);
    const maxY = Math.max(...canvas.blocks.map(b => b.y + b.height), 500);
    const viewport = viewportRef.current;
    if (!viewport) { setZoom(0.75); return; }
    const availableW = Math.max(viewport.clientWidth - (showInspector ? 300 : 20), 420);
    const availableH = Math.max(viewport.clientHeight - 70, 320);
    setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.min(availableW / maxX, availableH / maxY) * 0.9)));
    requestAnimationFrame(() => viewport.scrollTo({ left: 0, top: 0, behavior: 'smooth' }));
  }, [canvas, showInspector]);

  const requestDeleteBlock = useCallback((blockId: string) => {
    if (!canEdit || deleteBlockMutation.isPending) return;
    const block = canvas?.blocks.find((item) => item.id === blockId);
    if (!block) return;
    const label = block.title || TYPE_LABEL[block.block_type] || 'this block';
    if (!window.confirm(`Delete \"${label}\" from the canvas?`)) return;
    setCanvasError(null);
    deleteBlockMutation.mutate(block);
  }, [canEdit, canvas?.blocks, deleteBlockMutation]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === 'Escape') {
        if (confirmDeleteConnectorId) { e.preventDefault(); setConfirmDeleteConnectorId(null); return; }
        if (connectMode) { e.preventDefault(); setConnectMode(false); setConnectSource(null); setConnectorLabel(''); return; }
        if (selectedConnectorId) { e.preventDefault(); setSelectedConnectorId(null); return; }
        if (selectedBlockId) { e.preventDefault(); setSelectedBlockId(null); return; }
      }
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === '0') { e.preventDefault(); fitToContent(); }
      if (canEdit && (e.key === 'Delete' || e.key === 'Backspace') && selectedBlockId) { e.preventDefault(); requestDeleteBlock(selectedBlockId); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [canEdit, fitToContent, selectedBlockId, selectedConnectorId, confirmDeleteConnectorId, connectMode, requestDeleteBlock]);

  useEffect(() => () => cancelGeometryGesture.current?.(), []);

  const startGeometryGesture = (block: CanvasBlock, event: React.MouseEvent, resize = false) => {
    if (!canEdit || connectMode || event.button !== 0 || savingGeometry.current.size || updateBlockMutation.isPending) return;
    if (!resize && (event.target as Element).closest('button, input')) return;
    event.preventDefault();
    if (resize) event.stopPropagation();
    cancelGeometryGesture.current?.();
    setSelectedBlockId(block.id);
    const session = captureAccountSession();
    if (!session) return;
    const { clientX, clientY } = event;
    const patchFor = (mouse: MouseEvent): GeometryPatch => {
      const dx = Math.round((mouse.clientX - clientX) / zoom);
      const dy = Math.round((mouse.clientY - clientY) / zoom);
      return resize
        ? { width: Math.max(MIN_WIDTH, block.width + dx), height: Math.max(MIN_HEIGHT, block.height + dy) }
        : { x: Math.max(0, block.x + dx), y: Math.max(0, block.y + dy) };
    };
    const preview = (mouse: MouseEvent) => {
      const patch = patchFor(mouse);
      setLiveGeometry(prev => ({ ...prev, [block.id]: { ...block, ...patch } }));
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', preview);
      window.removeEventListener('mouseup', finish);
      window.removeEventListener('blur', cancel);
      cancelGeometryGesture.current = null;
    };
    const cancel = () => { cleanup(); clearGeometry(block.id); };
    const finish = (mouse: MouseEvent) => {
      if (mouse.button !== 0) return;
      cleanup();
      if (isAccountSessionCurrent(session) && (mouse.clientX !== clientX || mouse.clientY !== clientY)) {
        saveGeometry(block, patchFor(mouse));
      } else clearGeometry(block.id);
    };
    cancelGeometryGesture.current = cancel;
    window.addEventListener('mousemove', preview);
    window.addEventListener('mouseup', finish);
    window.addEventListener('blur', cancel);
  };

  const handleBlockClick = (blockId: string) => {
    setSelectedConnectorId(null);
    if (!connectMode) { setSelectedBlockId(blockId); return; }
    if (createConnectorMutation.isPending || !canEdit) return;
    if (!connectSource) { setConnectSource(blockId); return; }
    if (connectSource === blockId) { setConnectSource(null); return; }
    const [source_block_id, target_block_id] = connectReverse ? [blockId, connectSource] : [connectSource, blockId];
    const label = connectorLabel.trim();
    setCanvasError(null);
    createConnectorMutation.mutate({ source_block_id, target_block_id, ...(label ? { label } : {}) });
  };
  const textValueFor=(b:CanvasBlock)=>textDrafts[b.id] ?? b.text_content ?? '';
  const saveText=(b:CanvasBlock)=>{const d=textDrafts[b.id];if(d!==undefined&&d!==b.text_content)updateBlockMutation.mutate({id:b.id,expected:draftBases.current[`text:${b.id}`]??b,patch:{text_content:d}})};
  const startTitle=(b:CanvasBlock)=>{draftBases.current[`title:${b.id}`]=b;setEditingTitleId(b.id);setTitleDraft(b.title??'')};
  const saveTitle=(b:CanvasBlock)=>{const v=titleDraft.trim();if(v!==(b.title??''))updateBlockMutation.mutate({id:b.id,expected:draftBases.current[`title:${b.id}`]??b,patch:{title:v||null}},{onSuccess:()=>setEditingTitleId(current=>current===b.id?null:current)});else setEditingTitleId(null)};
  const handleCreateBlock=(payload:{block_type:CanvasBlock['block_type'];title?:string;text_content?:string;resource_id?:string})=>{const count=canvas?.blocks.length??0;createBlockMutation.mutate({...payload,x:80+(count%4)*40,y:80+(count%4)*40,width:DEFAULT_WIDTH,height:DEFAULT_HEIGHT})};
  const startMinimapDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const area = canvasAreaRef.current;
    const minimap = minimapRef.current;
    if (!area || !minimap || (event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    const areaRect = area.getBoundingClientRect();
    const minimapRect = minimap.getBoundingClientRect();
    const left = minimapPosition?.left ?? minimapRect.left - areaRect.left;
    const top = minimapPosition?.top ?? minimapRect.top - areaRect.top;
    setMinimapPosition({ left, top });
    minimapDragRef.current = { offsetX: event.clientX - areaRect.left - left, offsetY: event.clientY - areaRect.top - top };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveMinimap = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = minimapDragRef.current;
    const area = canvasAreaRef.current;
    const minimap = minimapRef.current;
    if (!drag || !area || !minimap) return;
    const areaRect = area.getBoundingClientRect();
    setMinimapPosition({
      left: Math.max(0, Math.min(areaRect.width - minimap.offsetWidth, event.clientX - areaRect.left - drag.offsetX)),
      top: Math.max(0, Math.min(areaRect.height - minimap.offsetHeight, event.clientY - areaRect.top - drag.offsetY)),
    });
  };
  const stopMinimapDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    minimapDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  if(isLoading)return <div className="p-6 text-text-secondary">Loading canvas…</div>;
  if(error)return <div className="p-6 text-status-danger">Error loading canvas</div>;
  if(!canvas)return null;

  return <div className="canvas-shell flex flex-col h-full min-h-0">
    <div className="canvas-toolbar flex flex-shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2.5 py-1.5">
      <div className="relative min-w-0 max-w-44 flex-1 basis-24">
        <Search size={13} aria-hidden="true" className="absolute left-2 top-1/2 -translate-y-1/2 text-text-secondary"/>
        <input value={canvasSearch} onChange={e=>setCanvasSearch(e.target.value)} aria-label="Find a block" placeholder="Find a block…" className="h-7 w-full min-w-0 rounded-sm border border-border bg-bg pl-7 pr-2 text-xs focus:outline-none focus:border-accent"/>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-0.5">
        <button className={`canvas-tool px-1.5 rounded-sm ${showGrid?'active text-accent':'text-text-secondary'}`} onClick={()=>setShowGrid(v=>!v)} title="Toggle grid"><Grid size={14}/></button>
        <button className="canvas-tool px-1.5 rounded-sm text-text-secondary" onClick={()=>setZoom(z=>Math.min(ZOOM_MAX,z+0.1))} title="Zoom in"><ZoomIn size={14}/></button>
        <button className="canvas-tool px-1.5 rounded-sm text-text-secondary" onClick={()=>setZoom(z=>Math.max(ZOOM_MIN,z-0.1))} title="Zoom out"><ZoomOut size={14}/></button>
        <button className="canvas-tool px-1.5 rounded-sm text-text-secondary font-mono text-[10px]" onClick={fitToContent} title="Fit canvas (Ctrl+0)">{Math.round(zoom*100)}%</button>
        <button className="canvas-tool px-1.5 rounded-sm text-text-secondary" onClick={fitToContent} title="Fit to content"><Maximize2 size={14}/></button>
        <button className={`canvas-tool px-1.5 rounded-sm ${showInspector?'active text-accent':'text-text-secondary'}`} onClick={()=>setShowInspector(v=>!v)} title="Toggle inspector"><PanelRight size={14}/></button>
        <button type="button" aria-label={connectMode?'Done connecting':'Connect blocks'} title={connectMode?'Done connecting':'Connect blocks'} aria-pressed={connectMode} disabled={!canEdit || createConnectorMutation.isPending} onClick={()=>{setConnectMode(v=>!v);setConnectSource(null);setSelectedConnectorId(null);setConfirmDeleteConnectorId(null);setConnectorLabel('');}} className={`ml-1 inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-sm border px-2 text-[11px] disabled:opacity-50 ${connectMode?'bg-accent/10 border-accent text-accent':'bg-surface-raised border-border text-text-secondary hover:text-text-primary'}`}><Cable size={13} aria-hidden="true"/>{connectMode?'Done':'Connect'}</button>
        <button type="button" disabled={!canEdit} onClick={()=>setShowAddBlock(true)} className="ml-1 inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-sm bg-accent px-2 text-[11px] font-medium text-bg hover:bg-accent-dim disabled:opacity-50"><Plus size={13} aria-hidden="true"/>Add block</button>
      </div>
    </div>

    {connectMode && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-2.5 py-1 text-[11px] text-text-secondary">
      <span role="status">{createConnectorMutation.isPending ? 'Saving connector…' : connectSource ? 'Choose the second block' : 'Choose the first block'}</span>
      <label className="flex items-center gap-2">Direction
        <select value={connectReverse ? 'reverse' : 'forward'} onChange={event => setConnectReverse(event.target.value === 'reverse')} disabled={createConnectorMutation.isPending} className="rounded-sm border border-border bg-surface px-2 py-1.5 text-text-primary">
          <option value="forward">First → Second</option>
          <option value="reverse">First ← Second</option>
        </select>
      </label>
      <label className="flex flex-wrap items-center gap-2 min-w-0">Label
        <input value={connectorLabel} onChange={event => setConnectorLabel(event.target.value)} maxLength={80} placeholder="Optional" disabled={createConnectorMutation.isPending} className="w-32 min-w-0 max-w-full rounded-sm border border-border bg-surface px-2 py-1.5 text-text-primary" />
      </label>
    </div>}
    {selectedConnector && !connectMode && <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border text-xs">
      <span className="min-w-0 break-words">{describeConnector(selectedConnector)}{selectedConnector.label ? ` · ${selectedConnector.label}` : ''}</span>
      {canEdit && (confirmDeleteConnectorId === selectedConnector.id ? <div role="group" aria-label="Confirm connector removal" className="flex items-center gap-2"><span className="text-text-secondary">Remove this connector?</span><button type="button" disabled={deleteConnectorMutation.isPending} onClick={() => setConfirmDeleteConnectorId(null)} className="rounded-sm px-2 py-1 text-text-secondary hover:bg-surface-raised disabled:opacity-50">Cancel</button><button type="button" disabled={deleteConnectorMutation.isPending} onClick={() => { setCanvasError(null); deleteConnectorMutation.mutate(selectedConnector); }} className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-status-danger hover:bg-status-danger/10 disabled:opacity-50"><Trash2 size={14} aria-hidden="true"/>{deleteConnectorMutation.isPending ? 'Removing…' : 'Remove'}</button></div> : <button type="button" disabled={deleteConnectorMutation.isPending} onClick={() => setConfirmDeleteConnectorId(selectedConnector.id)} className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-status-danger hover:bg-status-danger/10 disabled:opacity-50"><Trash2 size={14} aria-hidden="true"/> Remove connector</button>)}
    </div>}

    {linked.id && !blockById(linked.id) && <p role="status" className="mx-3 mt-2 text-sm text-text-secondary">The linked block is unavailable on this canvas.</p>}
    {canvasError&&<div role="alert" className="mx-3 mt-2 flex items-center justify-between gap-3 px-3 py-2 bg-status-danger/10 border border-status-danger/30 rounded-sm text-xs text-status-danger"><span>{canvasError}</span><button aria-label="Dismiss canvas error" onClick={()=>setCanvasError(null)}><X size={14}/></button></div>}

    {!canEdit&&<div className="mx-3 mt-2 px-3 py-2 bg-surface-raised border border-border rounded-sm text-xs text-text-secondary">This project is read-only for your current project role.</div>}

    <div className="flex-1 min-h-0 flex overflow-hidden">
      <div ref={canvasAreaRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
       <div ref={viewportRef} className="canvas-viewport absolute inset-0 overflow-auto" style={{ backgroundImage: showGrid ? undefined : 'none' }}>
        <div className="relative" style={{width:CANVAS_SIZE.width*zoom,height:CANVAS_SIZE.height*zoom}}>
          <div className="canvas-stage" style={{width:CANVAS_SIZE.width,height:CANVAS_SIZE.height,transform:`scale(${zoom})`}}>
            <svg className="absolute inset-0 pointer-events-none" width={CANVAS_SIZE.width} height={CANVAS_SIZE.height}>
              <defs>
                <marker id={`arrow-${projectId}`} viewBox="0 0 10 10" markerWidth="11" markerHeight="11" refX="10" refY="5" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M 0 0 L 10 5 L 0 10 Z" fill="var(--color-accent)" />
                </marker>
              </defs>
              {lanes.map(({ connector, lane }) => {
                const source = blockById(connector.source_block_id), target = blockById(connector.target_block_id);
                if (!source || !target) return null;
                const { path, x, y } = connectorCurve(geometryFor(source), geometryFor(target), lane, source.id < target.id);
                const label = `Connector ${describeConnector(connector)}${connector.label ? ` · ${connector.label}` : ''}`;
                const select = () => { setSelectedBlockId(null); setSelectedConnectorId(connector.id); setConfirmDeleteConnectorId(null); };
                return <g key={connector.id} role="button" aria-label={label} aria-pressed={selectedConnectorId === connector.id}
                  tabIndex={connectMode ? -1 : 0} className="canvas-connector" onClick={connectMode ? undefined : select}
                  onKeyDown={event => { if (!connectMode && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); select(); } }}>
                  <title>{label}</title>
                  <path className="canvas-connector-line" d={path} fill="none" stroke="var(--color-accent)" strokeWidth="2" markerEnd={`url(#arrow-${projectId})`} />
                  {!connectMode && <path className="cursor-pointer" pointerEvents="stroke" d={path} fill="none" stroke="transparent" strokeWidth="15" />}
                  <circle cx={x} cy={y} r="4" fill="var(--color-surface)" stroke="var(--color-accent)" />
                  {!connectMode && <circle cx={x} cy={y} r="10" fill="transparent" className="cursor-pointer" pointerEvents="all" />}
                  {connector.label && <text className="canvas-connector-label" x={x} y={y - 9} textAnchor="middle">{connector.label}</text>}
                </g>;
              })}
            </svg>
            {canvas.blocks.map(block=>{const geo=geometryFor(block),Icon=TYPE_ICON[block.block_type],selected=selectedBlockId===block.id,visible=filteredBlocks.some(b=>b.id===block.id),source=connectSource===block.id;return <div key={block.id} tabIndex={linked.id === block.id ? -1 : undefined} {...linked.target(block.id)} style={{left:geo.x,top:geo.y,width:geo.width,height:geo.height,opacity:visible?1:.18}} className={`canvas-block absolute bg-surface-raised border rounded-md flex flex-col overflow-hidden ${selected||source?'selected':''} ${connectMode?'cursor-pointer':''}`} onClick={()=>handleBlockClick(block.id)}>
              <div onMouseDown={e=>startGeometryGesture(block,e)} className="flex items-center justify-between gap-2 px-2.5 py-2 border-b border-border bg-surface cursor-move flex-shrink-0">
                <div className="flex items-center gap-2 min-w-0 flex-1"><span className="w-6 h-6 rounded-sm bg-accent/10 text-accent flex items-center justify-center flex-shrink-0">{Icon&&<Icon size={13}/>}</span>{editingTitleId===block.id?<input autoFocus disabled={updateBlockMutation.isPending} value={titleDraft} onChange={e=>setTitleDraft(e.target.value)} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')setEditingTitleId(null)}} onBlur={()=>saveTitle(block)} placeholder="Block title…" className="min-w-0 flex-1 bg-transparent text-xs focus:outline-none border-b border-accent"/>:<button onMouseDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(connectMode)handleBlockClick(block.id);else if(canEdit)startTitle(block)}} className="min-w-0 flex-1 text-left truncate"><span className={block.title?'text-text-primary font-medium':'text-text-secondary uppercase font-mono'}>{block.title||TYPE_LABEL[block.block_type]}</span></button>}</div><button onClick={e=>{e.stopPropagation();requestDeleteBlock(block.id)}} className="p-1 text-text-secondary hover:text-status-danger"><X size={13}/></button>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden flex flex-col">{block.block_type==='text'?<><textarea value={textValueFor(block)} onChange={e=>{draftBases.current[`text:${block.id}`]??=block;setTextDrafts(p=>({...p,[block.id]:e.target.value}))}} onBlur={()=>saveText(block)} onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();saveText(block)}}} onMouseDown={e=>{if(!connectMode)e.stopPropagation()}} onClick={e=>{if(!connectMode)e.stopPropagation()}} readOnly={connectMode||!canEdit} placeholder="Write a project note…" className="w-full flex-1 min-h-0 text-text-primary text-sm whitespace-pre-wrap break-words p-3 bg-transparent resize-none focus:outline-none"/><div className="flex items-center justify-end px-2 py-1 border-t border-border bg-surface"><button disabled={!canEdit||connectMode||textDrafts[block.id]===undefined||textDrafts[block.id]===block.text_content||updateBlockMutation.isPending} onMouseDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();saveText(block)}} className="px-2 py-1 text-[10px] rounded-sm text-accent hover:bg-accent/10 disabled:opacity-40 disabled:cursor-not-allowed">{updateBlockMutation.isPending?'Saving…':'Save'}</button></div></>:<BlockContent block={block} connectMode={connectMode} onOpen={()=>{if(!block.resource_id)return;if(block.block_type==='folder')setBrowsingFolderId(block.resource_id);else setViewingResourceId(block.resource_id)}}/>}</div>
              <div onMouseDown={e=>startGeometryGesture(block,e,true)} className="absolute bottom-0 right-0 w-5 h-5 cursor-nwse-resize" style={{background:'linear-gradient(135deg, transparent 50%, var(--color-border) 50%)'}}/>
            </div>})}
          </div>
        </div>
        {canvas.blocks.length===0&&<div className="absolute inset-0 flex items-center justify-center"><div className="text-center max-w-sm"><div className="w-14 h-14 mx-auto mb-4 rounded-xl bg-accent/10 text-accent flex items-center justify-center"><Crosshair size={26}/></div><h3 className="text-lg font-semibold">Build the project map</h3><p className="text-sm text-text-secondary mt-2 mb-5">Connect notes, documents, media and project knowledge on one visual engineering board.</p><button disabled={!canEdit} onClick={()=>setShowAddBlock(true)} className="px-4 py-2 bg-accent text-bg rounded-sm text-sm font-medium">Add first block</button></div></div>}
      </div>
       <div ref={minimapRef} className={`canvas-minimap absolute hidden rounded-md md:block ${minimapCollapsed?'h-9 w-9':'h-32 w-48'} ${minimapPosition?'':'bottom-3 right-3'}`} style={minimapPosition?{left:minimapPosition.left,top:minimapPosition.top}:undefined}>
         {minimapCollapsed
           ? <div className="flex h-full w-full items-center justify-center gap-1"><button type="button" onClick={()=>setMinimapCollapsed(false)} title="Expand canvas minimap" aria-label="Expand canvas minimap" className="flex h-7 w-7 items-center justify-center rounded-sm text-accent hover:bg-surface-raised"><Map size={15}/></button><div onPointerDown={startMinimapDrag} onPointerMove={moveMinimap} onPointerUp={stopMinimapDrag} className="flex h-7 w-3 cursor-move touch-none items-center justify-center text-text-secondary hover:text-text-primary" title="Move canvas minimap"><GripVertical size={13}/></div></div>
           : <div className="h-full p-2">
             <div className="flex h-full flex-col gap-1.5">
               <div className="flex items-center justify-between"><div onPointerDown={startMinimapDrag} onPointerMove={moveMinimap} onPointerUp={stopMinimapDrag} className="flex min-w-0 flex-1 cursor-move touch-none items-center gap-1 text-[9px] font-mono uppercase tracking-wider text-text-secondary"><GripVertical size={12}/>Canvas map</div><button type="button" onClick={()=>setMinimapCollapsed(true)} title="Collapse canvas minimap" aria-label="Collapse canvas minimap" className="rounded-sm p-1 text-text-secondary hover:bg-surface-raised hover:text-text-primary"><ChevronDown size={13}/></button></div>
               <div className="relative min-h-0 flex-1 overflow-hidden bg-bg/60">{canvas.blocks.map(b=><div key={b.id} className="canvas-mini-block" style={{left:`${b.x/CANVAS_SIZE.width*100}%`,top:`${b.y/CANVAS_SIZE.height*100}%`,width:`${Math.max(2,b.width/CANVAS_SIZE.width*100)}%`,height:`${Math.max(2,b.height/CANVAS_SIZE.height*100)}%`}}/>)}<div className="absolute inset-0 border border-accent/40"/></div>
             </div>
           </div>}
       </div>
      </div>

      {showInspector&&<aside className="canvas-inspector flex-shrink-0 overflow-y-auto hidden md:block"><div className="p-4 border-b border-border"><div className="flex items-center justify-between"><div><div className="page-kicker">INSPECTOR</div><h3 className="text-sm font-semibold mt-1">Canvas properties</h3></div><button onClick={()=>setShowInspector(false)} className="p-1 text-text-secondary hover:text-text-primary"><X size={15}/></button></div></div>{selectedBlock?<div className="p-4 space-y-4"><div className="flex items-center gap-3"><div className="w-10 h-10 rounded-md bg-accent/10 text-accent flex items-center justify-center">{(()=>{const I=TYPE_ICON[selectedBlock.block_type];return I?<I size={19}/>:null})()}</div><div className="min-w-0"><div className="font-medium truncate">{selectedBlock.title||TYPE_LABEL[selectedBlock.block_type]}</div><div className="text-[10px] text-text-secondary uppercase tracking-wider">{TYPE_LABEL[selectedBlock.block_type]}</div></div></div><div className="grid grid-cols-2 gap-2">{(['x','y','width','height'] as const).map(k=><div key={k} className="bg-bg border border-border rounded-sm p-2"><div className="text-[10px] text-text-secondary uppercase">{k}</div><div className="font-mono text-xs mt-1">{Math.round(geometryFor(selectedBlock)[k])}</div></div>)}</div><div className="border-t border-border pt-4"><div className="text-[10px] text-text-secondary uppercase tracking-wider mb-2">Actions</div><div className="space-y-1"><button disabled={!canEdit} onClick={()=>startTitle(selectedBlock)} className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-text-secondary hover:text-text-primary hover:bg-surface-raised rounded-sm"><MousePointer2 size={14}/>Rename block</button><button disabled={!canEdit} onClick={()=>{if(canEdit)saveGeometry(selectedBlock,{x:80,y:80});}} className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-text-secondary hover:text-text-primary hover:bg-surface-raised rounded-sm"><RotateCcw size={14}/>Reset position</button><button disabled={!canEdit} onClick={()=>{requestDeleteBlock(selectedBlock.id)}} className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-status-danger hover:bg-status-danger/10 rounded-sm"><Trash2 size={14}/>Delete block</button></div></div>{selectedBlock.resource_id&&<div className="border-t border-border pt-4"><div className="text-[10px] text-text-secondary uppercase tracking-wider">Resource</div><div className="text-xs mt-1 break-all text-text-primary">{selectedBlock.resource_id}</div></div>}</div>:<div className="p-5 text-center text-text-secondary"><MousePointer2 size={22} className="mx-auto mb-3 opacity-60"/><p className="text-xs">Select a block to inspect it.</p><p className="text-[10px] mt-2">Drag to move · corner handle to resize · Delete to remove</p></div>}</aside>}
    </div>

    {showAddBlock&&<AddBlockModal projectId={projectId} onClose={()=>setShowAddBlock(false)} onCreate={handleCreateBlock}/>} {viewingResource&&<ResourceViewerModal resource={viewingResource} onClose={()=>setViewingResourceId(null)}/>} {browsingFolderId&&<FolderBrowserModal folderResourceId={browsingFolderId} onClose={()=>setBrowsingFolderId(null)}/>} 
  </div>;
}
