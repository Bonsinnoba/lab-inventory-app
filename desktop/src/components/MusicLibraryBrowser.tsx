import IncrementalLoader from './IncrementalLoader';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, FolderOpen, GripVertical, Headphones, Library, ListMusic, Loader2, MoreHorizontal, Music2, Play, Plus, Search, Shuffle, Trash2, Undo2, Upload, X } from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { deleteMusicPlaylist, deleteMusicTrack, identifyExistingMusic, insertMusic, moveMusicId, musicContentId, musicFolderEntries, musicRead, musicWrite, uniqueMusicIds } from '../lib/musicLibrary';
import { droppedMusicFiles, pickedMusicFiles, type MusicImportFile } from '../lib/musicImport';
import { addToPlaylist, importSummary, planImport, saveQueueAsPlaylist } from '../lib/musicFlow';
import type { MusicPlaylist, MusicQueue, MusicState, MusicTrack, StoredMusicTrack } from '../lib/musicLibrary';
import MusicTabs, { type MusicLibrarySort, type MusicLibraryTab, type MusicLibraryView } from './MusicTabs';
import MusicSongList from './MusicSongList';
import MusicPlaylistPicker from './MusicPlaylistPicker';
import MusicSelectionBar from './MusicSelectionBar';
import { useMusicSelection } from '../hooks/useMusicSelection';

type Props = {
    tracks: MusicTrack[];
    playlists: MusicPlaylist[];
    state: MusicState;
    currentId: string | null;
    isPlaying: boolean;
    loading: boolean;
    error: boolean;
    reload: () => Promise<void>;
    change: (state: MusicState) => void;
    play: (id: string, queueId?: string) => void;
    playSource: (name: string, key: string, ids: string[], shuffled?: boolean) => { outcome: string; undo: MusicState } | null;
    enqueue: (ids: string[], where: 'next' | 'end') => void;
    remove: (id: string) => Promise<void>;
};
type ImportFile = MusicImportFile;
type ReviewPlan = ReturnType<typeof planImport>;
type UndoStrip = { message: string; undo: () => void | Promise<void> };
type ImportResult = { added: number; duplicates: number; skipped: number; stopped: boolean; addedIds: string[]; token: number };

const audioExtensions = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'wma', 'aiff', 'aif', 'alac', 'webm']);
const isAudio = (file: File) => file.type.startsWith('audio/') || audioExtensions.has(file.name.split('.').pop()?.toLowerCase() || '');

function MusicLibraryBrowser(p: Props) {
    const { showToast } = useToast();
    const [tab, setTab] = useState<MusicLibraryTab>('library');
    const [libraryView, setLibraryView] = useState<MusicLibraryView>('songs');
    const [librarySort, setLibrarySort] = useState<MusicLibrarySort>('recent');
    const [collection, setCollection] = useState<string | null>(null), [path, setPath] = useState(''), [flat, setFlat] = useState(false);
    const [search, setSearch] = useState('');
    const selection = useMusicSelection();
    const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
    const [removeChoice, setRemoveChoice] = useState<MusicTrack | null>(null);
    const [review, setReview] = useState<ReviewPlan | null>(null);
    const [progress, setProgress] = useState('');
    const [dragging, setDragging] = useState(false);
    const [importResult, setImportResult] = useState<ImportResult | null>(null);
    const [undoStrip, setUndoStrip] = useState<UndoStrip | null>(null);
    const [openPlaylistId, setOpenPlaylistId] = useState<string | null>(null);
    const [playlistMenuId, setPlaylistMenuId] = useState<string | null>(null);
    const [renamingPlaylistId, setRenamingPlaylistId] = useState<string | null>(null);
    const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
    const [playlistName, setPlaylistName] = useState('');
    const [queueMenuOpen, setQueueMenuOpen] = useState(false);
    const [pickerPlaylistId, setPickerPlaylistId] = useState<string | null>(null);
    const [pickerIds, setPickerIds] = useState<ReadonlySet<string>>(new Set());
    const dragged = useRef<{ source: string; id: string } | null>(null);
    const importer = useRef<AbortController | null>(null), scanner = useRef<AbortController | null>(null), alive = useRef(true);
    const contentArea = useRef<HTMLDivElement>(null);
    const filesInput = useRef<HTMLInputElement>(null), folderInput = useRef<HTMLInputElement>(null);
    const importToken = useRef(0);
    useEffect(() => { alive.current = true; return () => { alive.current = false; importer.current?.abort(); scanner.current?.abort(); scanner.current = null; }; }, []);
    useEffect(() => {
        if (!undoStrip) return;
        const timer = window.setTimeout(() => setUndoStrip(null), 8000);
        return () => window.clearTimeout(timer);
    }, [undoStrip]);
    useEffect(() => { selection.selectNone(); setPickerPlaylistId(null); setPickerIds(new Set()); setMenuOpenId(null); }, [tab, collection, path, libraryView]);
    const displayTracks = useMemo(() => { const ids = new Set(uniqueMusicIds(p.tracks.map(track => track.id), p.tracks)); return p.tracks.filter(track => ids.has(track.id)); }, [p.tracks]);
    const trackMap = useMemo(() => new Map(p.tracks.map(t => [t.id, t])), [p.tracks]);
    const active = p.state.queues.find(q => q.id === p.state.activeId);
    const sortedTracks = useMemo(() => {
        const copy = [...displayTracks];
        if (librarySort === 'name') copy.sort((a, b) => (a.title || a.name).localeCompare(b.title || b.name, undefined, { numeric: true }));
        else if (librarySort === 'artist') copy.sort((a, b) => (a.artist || a.title || a.name).localeCompare(b.artist || b.title || b.name, undefined, { numeric: true }));
        return copy;
    }, [displayTracks, librarySort]);
    const collectionTracks = useMemo(() => displayTracks.filter(t => (t.collectionId || 'imported-files') === collection).sort((a, b) => (a.relativePath || a.name).localeCompare(b.relativePath || b.name, undefined, { numeric: true })), [displayTracks, collection]);
    const entries = useMemo(() => musicFolderEntries(collectionTracks, path, search, flat), [collectionTracks, path, search, flat]);
    const visible = useMemo(() => {
        if (libraryView === 'folders' && collection)
            return entries.files;
        return sortedTracks.filter(t => `${t.name} ${t.title || ''} ${t.artist || ''} ${t.album || ''} ${t.collectionName || ''} ${t.relativePath || ''}`.toLowerCase().includes(search.toLowerCase()));
    }, [libraryView, collection, entries.files, sortedTracks, search]);
    const [page, setPage] = useState(1);
    const pageSize = 48;
    useLayoutEffect(() => { setPage(1); if (contentArea.current) contentArea.current.scrollTop = 0; }, [search, tab, collection, path, flat, libraryView, librarySort, p.state.activeId]);
    const collectionName = collectionTracks[0]?.collectionName || 'Imported files';
    const folders = useMemo(() => { const map = new Map<string, { id: string; name: string; ids: string[] }>(); for (const t of displayTracks) { const id = t.collectionId || 'imported-files'; const group = map.get(id) || { id, name: t.collectionName || 'Imported files', ids: [] }; group.ids.push(t.id); map.set(id, group); } const result = [...map.values()]; result.forEach(group => group.ids.sort((a, b) => (trackMap.get(a)?.relativePath || trackMap.get(a)?.name || '').localeCompare(trackMap.get(b)?.relativePath || trackMap.get(b)?.name || '', undefined, { numeric: true }))); return result.sort((a, b) => a.name.localeCompare(b.name)); }, [displayTracks, trackMap]);
    const queueAction = (update: (q: MusicQueue) => MusicQueue) => { if (active) p.change({ ...p.state, queues: p.state.queues.map(q => q.id === active.id ? update(q) : q) }); };
    const safe = async (work: () => Promise<void>) => { try { await work(); } catch (error) { showToast(error instanceof Error ? error.message : 'Unable to update music library', 'error'); } };
    const savePlaylist = async (playlist: MusicPlaylist, afterCommit?: () => void) => { await musicWrite('playlists', { ...playlist, trackIds: uniqueMusicIds(playlist.trackIds, p.tracks) }); afterCommit?.(); await p.reload(); };

    const showUndo = (message: string, undo: () => void | Promise<void>) => setUndoStrip({ message, undo });
    const requestPlay = (name: string, key: string, ids: string[], shuffled = false) => {
        const unique = uniqueMusicIds(ids, p.tracks);
        if (!unique.length) return;
        const result = p.playSource(name, key, unique, shuffled);
        if (!result || result.outcome === 'empty') return;
        showUndo(`Playing ‘${name}’`, () => p.change(result.undo));
    };
    const selectionIds = () => [...selection.selectedIds];
    const playSelection = () => {
        const ids = selectionIds();
        if (!ids.length) return;
        requestPlay('Selected songs', 'selection', ids);
        selection.selectNone();
    };
    const addIdsToPlaylist = (target: { id: string } | { newName: string }, ids: string[], after?: () => void) => {
        if (!ids.length) return;
        try {
            const result = addToPlaylist(p.playlists, target, ids, p.tracks);
            void safe(async () => {
                await musicWrite('playlists', result.playlist);
                await p.reload();
                after?.();
                const skippedNote = result.skipped ? ` · ${result.skipped} already in playlist` : '';
                showUndo(`Added ${result.added} ${result.added === 1 ? 'song' : 'songs'} to ${result.playlist.name}${skippedNote}`, async () => {
                    if (result.created) await deleteMusicPlaylist(result.playlist.id);
                    else {
                        const previous = result.undo.find(pl => pl.id === result.playlist.id);
                        if (previous) await musicWrite('playlists', previous);
                    }
                    await p.reload();
                });
            });
        } catch (error) { showToast(error instanceof Error ? error.message : 'Could not update playlist', 'error'); }
    };
    const addSelectionToPlaylist = (target: { id: string } | { newName: string }) => {
        const ids = selectionIds();
        addIdsToPlaylist(target, ids, () => selection.selectNone());
    };
    const pickerPlaylist = pickerPlaylistId ? p.playlists.find(pl => pl.id === pickerPlaylistId) || null : null;
    const pickerExisting = useMemo(() => new Set(pickerPlaylist?.trackIds || []), [pickerPlaylist]);
    const pickerVisible = useMemo(() => sortedTracks.filter(t => `${t.name} ${t.title || ''} ${t.artist || ''} ${t.album || ''} ${t.collectionName || ''} ${t.relativePath || ''}`.toLowerCase().includes(search.toLowerCase())), [sortedTracks, search]);
    const openPicker = (playlist: MusicPlaylist) => { setOpenPlaylistId(playlist.id); setPickerPlaylistId(playlist.id); setPickerIds(new Set()); setPage(1); };
    const closePicker = () => { setPickerPlaylistId(null); setPickerIds(new Set()); };
    const togglePickerId = (id: string) => setPickerIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
    const confirmPicker = () => {
        if (!pickerPlaylist) { closePicker(); return; }
        const ids = [...pickerIds];
        addIdsToPlaylist({ id: pickerPlaylist.id }, ids, closePicker);
    };
    const finishImport = (files: ImportFile[]) => {
        const plan = planImport(files);
        if (plan.needsReview) setReview(plan);
        else void importFiles(files);
    };
    async function importFiles(files: ImportFile[]) {
        if (p.loading || p.error) {
            showToast('Open the local library successfully before importing', 'error');
            return;
        }
        if (importer.current || scanner.current) {
            showToast('An import is already running', 'error');
            return;
        }
        const controller = new AbortController();
        importer.current = controller;
        const token = ++importToken.current;
        setImportResult(null);
        setUndoStrip(null);
        let imported = 0, duplicates = 0, skipped = 0;
        const addedIds: string[] = [];
        try {
            const supported = files.filter(({ file }) => isAudio(file) && file.size > 0);
            skipped = files.length - supported.length;
            if (!supported.length) {
                showToast('No supported audio files found', 'error');
                return;
            }
            const old = p.tracks.filter(t => !t.contentId);
            for (let i = 0; i < old.length; i++) {
                controller.signal.throwIfAborted();
                setProgress(`Checking existing songs ${i + 1}/${old.length}`);
                const stored = await musicRead<StoredMusicTrack>('tracks', old[i].id);
                if (stored?.blob)
                    await identifyExistingMusic(old[i], await musicContentId(stored.blob, controller.signal));
            }
            const roots = new Map<string, string>();
            const folderToIds = new Map<string, string[]>();
            for (let i = 0; i < supported.length; i++) {
                controller.signal.throwIfAborted();
                const { file, path: relative } = supported[i];
                setProgress(`Importing ${i + 1}/${supported.length} · ${file.name}`);
                const parts = relative.replace(/\\/g, '/').split('/').filter(Boolean), folder = parts.length > 1 ? parts[0] : 'Imported files';
                let collectionId = roots.get(folder);
                if (!collectionId) {
                    collectionId = parts.length > 1 ? crypto.randomUUID() : 'imported-files';
                    roots.set(folder, collectionId);
                }
                const id = crypto.randomUUID();
                const contentId = await musicContentId(file, controller.signal);
                controller.signal.throwIfAborted();
                const result = await insertMusic({ id, name: file.name, blob: file, contentId, addedAt: Date.now(), lastModified: file.lastModified, collectionId, collectionName: folder, relativePath: parts.length > 1 ? parts.slice(1).join('/') : file.name });
                if (result.added) {
                    imported++;
                } else {
                    duplicates++;
                }
                const ids = folderToIds.get(folder) || [];
                ids.push(result.id);
                folderToIds.set(folder, ids);
            }
            // Create or update playlists for each folder
            for (const [folderName, ids] of folderToIds.entries()) {
                const existingPlaylist = p.playlists.find(p => p.name === folderName);
                if (existingPlaylist) {
                    // Update existing playlist: sync with current folder contents
                    const updatedTrackIds = ids;
                    await musicWrite('playlists', { ...existingPlaylist, trackIds: updatedTrackIds });
                } else {
                    // Create new playlist for this folder
                    const newPlaylist = { id: crypto.randomUUID(), name: folderName, trackIds: ids, createdAt: Date.now() };
                    await musicWrite('playlists', newPlaylist);
                }
            }
            if (alive.current && importToken.current === token)
                setImportResult({ added: imported, duplicates, skipped, stopped: false, addedIds, token });
        }
        catch (error) {
            if (alive.current && importToken.current === token)
                setImportResult({ added: imported, duplicates, skipped, stopped: true, addedIds, token });
            showToast(controller.signal.aborted ? `Import stopped · ${imported} saved; completed songs were kept` : `Import stopped after ${imported} saved: ${error instanceof Error ? error.message : 'Storage unavailable'}`, controller.signal.aborted ? 'info' : 'error');
        }
        finally {
            importer.current = null;
            if (alive.current) setProgress('');
            await p.reload();
        }
    }
    const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        try {
            if (scanner.current || importer.current || review || removeChoice || p.loading || p.error) return;
            const files = pickedMusicFiles(input.files || []); if (files.length) finishImport(files);
        } catch (error) { showToast(error instanceof Error ? error.message : 'Could not review these files', 'error'); }
        finally { input.value = ''; }
    };
    const onDrop = (event: React.DragEvent) => {
        event.preventDefault(); setDragging(false);
        if (!event.dataTransfer.files.length && !Array.from(event.dataTransfer.items).some(item => item.kind === 'file')) return;
        if (scanner.current || importer.current || review || removeChoice || p.loading || p.error) { showToast('Finish or cancel the current music action before dropping another folder', 'info'); return; }
        const controller = new AbortController(); scanner.current = controller; setImportResult(null); setUndoStrip(null); setProgress('Scanning dropped folders…');
        void droppedMusicFiles(event.dataTransfer, { signal: controller.signal, onProgress: (visited, count) => { if (alive.current && !controller.signal.aborted) setProgress(`Scanning folders · ${visited} entries · ${count} files found`); } })
            .then(files => { if (alive.current && !controller.signal.aborted) { if (files.length) finishImport(files); else showToast('No files found in this selection', 'info'); } })
            .catch(error => { if (alive.current) showToast(controller.signal.aborted ? 'Folder scan cancelled; no songs were imported' : error instanceof Error ? error.message : 'Could not read this folder', 'info'); })
            .finally(() => { if (scanner.current === controller) scanner.current = null; if (alive.current) setProgress(''); });
    };
    const dragOrder = (source: string, id: string, commit: (ids: string[]) => void, ids: string[]) => ({
        draggable: true,
        onDragStart: (event: React.DragEvent) => { dragged.current = { source, id }; event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move'; },
        onDragEnd: () => { dragged.current = null; setDragging(false); },
        onDragOver: (event: React.DragEvent) => { if (dragged.current?.source === source) { event.preventDefault(); event.stopPropagation(); } },
        onDrop: (event: React.DragEvent) => { if (dragged.current?.source === source) { event.preventDefault(); event.stopPropagation(); commit(moveMusicId(ids, dragged.current.id, id)); dragged.current = null; setDragging(false); } },
    });
    const title = (track: MusicTrack) => track.title || track.name.replace(/\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|wma|aiff|aif|alac|webm)$/i, '');
    const subtitle = (track: MusicTrack) => track.artist ? [track.artist, track.album].filter(Boolean).join(' · ') : track.relativePath?.includes('/') ? track.relativePath.split('/').slice(0, -1).join(' / ') : track.collectionName || 'Local audio';
    const folderResults = folders.filter(folder => folder.name.toLowerCase().includes(search.toLowerCase()) || folder.ids.some(id => { const track = trackMap.get(id); return track && `${track.name} ${track.title || ''} ${track.artist || ''} ${track.album || ''}`.toLowerCase().includes(search.toLowerCase()); }));
    const queueRows = (active?.trackIds || []).map((id, index) => ({ id, index })).filter(({ id }) => { const track = trackMap.get(id); return track && `${title(track)} ${subtitle(track)} ${track.name}`.toLowerCase().includes(search.toLowerCase()); });
    const pager = (total: number) => <IncrementalLoader key={`${tab}:${collection}:${path}:${search}:${openPlaylistId}:${p.state.activeId}:${libraryView}:${librarySort}`} shown={page * pageSize} total={total} onMore={() => setPage(value => value + 1)} label="songs" />;
    const reorderButtons = (ids: string[], index: number, commit: (ids: string[]) => void, label: string) => <span className="music-reorder-actions">{([-1, 1] as const).map(delta => <button key={delta} type="button" className="music-icon-action" aria-label={`Move ${label} ${delta < 0 ? 'up' : 'down'}`} disabled={index + delta < 0 || index + delta >= ids.length} onClick={() => { const next = [...ids]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; commit(next); }}>{delta < 0 ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</button>)}</span>;
    const empty = (icon: React.ReactNode, heading: string, detail: string) => <div className="music-empty"><span>{icon}</span><strong>{heading}</strong><p>{detail}</p></div>;
    const orderRow = (ids: string[], index: number, id: string, commit: (ids: string[]) => void, source: string, label: string, opts: { current?: boolean; playing?: boolean; queueId?: string } = {}) => {
        const track = trackMap.get(id); if (!track) return null;
        const current = !!opts.current;
        return <div key={id} {...dragOrder(source, id, commit, ids)} className={`music-order-row ${current ? 'is-current' : ''}`}><span className="music-drag-handle" title="Drag to reorder" aria-hidden="true"><GripVertical size={14} /></span><span className="music-order-number" aria-hidden="true">{current ? <Headphones size={13} /> : index + 1}</span><button type="button" className="music-song-copy" aria-current={current ? 'true' : undefined} onClick={() => p.play(id, opts.queueId)}><strong>{title(track)}</strong><span>{current ? (opts.playing ? 'Now playing' : 'Current song') : subtitle(track)}</span></button>{reorderButtons(ids, index, commit, label)}<button type="button" className="music-icon-action" aria-label={`Remove ${track.name}`} onClick={() => commit(ids.filter(value => value !== id))}><X size={13} /></button></div>;
    };
    const queueCommit = (ids: string[]) => queueAction(queue => {
        const currentId = queue.currentId && ids.includes(queue.currentId) ? queue.currentId : null;
        return { ...queue, trackIds: ids, currentId, position: currentId === queue.currentId ? queue.position : 0 };
    });
    const playlistSongRows = (playlist: MusicPlaylist) => playlist.trackIds.map((id, index) => orderRow(playlist.trackIds, index, id, ids => void savePlaylist({ ...playlist, trackIds: ids }), `playlist:${playlist.id}`, `song in ${playlist.name}`));
    const goToFolder = (track: MusicTrack) => {
        const relative = track.relativePath || track.name;
        const slash = relative.lastIndexOf('/');
        if (track.collectionId && slash > 0) {
            setCollection(track.collectionId); setPath(relative.slice(0, slash)); setLibraryView('folders');
        }
    };
    const selectTrack = (id: string, shiftKey: boolean) => selection.toggleSelection(id, shiftKey, visible.map(t => t.id));
    const shownTracks = visible.slice(0, page * pageSize);
    const shownPickerTracks = pickerVisible.slice(0, page * pageSize);
    const newIds = useMemo(() => importResult ? new Set(importResult.addedIds) : undefined, [importResult]);
    const importBusy = !!progress || !!review || !!removeChoice || p.loading || p.error;
    const summary = importResult ? importSummary({ added: importResult.added, duplicates: importResult.duplicates, skipped: importResult.skipped, failed: 0, stopped: importResult.stopped }) : '';

    return <div onKeyDown={event => { if (event.key === 'Escape' && (review || removeChoice || menuOpenId === '__add__')) { event.preventDefault(); event.stopPropagation(); setReview(null); setRemoveChoice(null); setMenuOpenId(current => current === '__add__' ? null : current); } }} className={`music-library-browser ${dragging ? 'is-file-dragging' : ''}`}
        onDragOver={event => { if (Array.from(event.dataTransfer.types).includes('Files')) { event.preventDefault(); setDragging(true); } }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }} onDrop={onDrop}>
        <div className="music-library-header">
            <div className="music-search-row">
                <div className="music-search-field">
                    <Search size={14} />
                    <input type="text" placeholder="Search library…" value={search} onChange={event => setSearch(event.target.value)} aria-label="Search music" />
                    {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear music search"><X size={13} /></button>}
                </div>
                <div className="music-add-menu-container">
                    <button type="button" className="music-add-button" disabled={importBusy} aria-haspopup="menu" aria-expanded={menuOpenId === '__add__'} onClick={() => setMenuOpenId(menuOpenId === '__add__' ? null : '__add__')}>
                        <Plus size={14} /><span>Add music</span><ChevronDown size={11} />
                    </button>
                    {menuOpenId === '__add__' && (
                        <div className="music-add-menu" role="menu" aria-label="Add music">
                            <button type="button" role="menuitem" onClick={() => { setMenuOpenId(null); filesInput.current?.click(); }}><Upload size={13} /><span>Files…</span></button>
                            <button type="button" role="menuitem" onClick={() => { setMenuOpenId(null); folderInput.current?.click(); }}><Upload size={13} /><span>Folder…</span></button>
                        </div>
                    )}
                </div>
            </div>
        </div>
        <input ref={filesInput} aria-label="Import audio files" type="file" accept="audio/*,.flac,.opus,.m4a,.wma,.aiff" multiple hidden disabled={importBusy} onChange={pick} />
        <input ref={folderInput} aria-label="Import music folder" type="file" multiple hidden disabled={importBusy} {...({ webkitdirectory: '', directory: '' } as object)} onChange={pick} />
        <MusicTabs activeTab={tab} onTabChange={setTab} libraryView={libraryView} onLibraryViewChange={setLibraryView} librarySort={librarySort} onLibrarySortChange={setLibrarySort}
            songCount={displayTracks.length} queueCount={active?.trackIds.length || 0} playlistCount={p.playlists.length} />
        {progress && <div className="music-import-strip" role="status"><Loader2 size={13} className="music-import-spinner" /><span className="music-import-strip-text">{progress}</span><button type="button" onClick={() => { scanner.current?.abort(); importer.current?.abort(); }}>Cancel</button></div>}
        {importResult && !progress && <div className="music-result-strip" role="status">
            <span className="music-result-text">{summary}</span>
            {importResult.addedIds.length > 0 && <button type="button" onClick={() => { requestPlay('Imported music', `import:${importResult.token}`, importResult.addedIds); setImportResult(null); }}><Play size={11} /> Play</button>}
            <button type="button" onClick={() => { setTab('library'); setLibraryView('songs'); setLibrarySort('recent'); setSearch(''); setCollection(null); setPath(''); }}><Library size={11} /> View</button>
            {importResult.addedIds.length > 0 && <button type="button" onClick={() => void safe(async () => { await Promise.all(importResult.addedIds.map(id => deleteMusicTrack(id))); setImportResult(null); await p.reload(); })}><Undo2 size={11} /> Undo</button>}
            <button type="button" aria-label="Dismiss import summary" onClick={() => setImportResult(null)}><X size={12} /></button>
        </div>}
        {undoStrip && <div className="music-undo-strip" role="status"><span>{undoStrip.message}</span><button type="button" onClick={() => void safe(async () => { const undo = undoStrip.undo; setUndoStrip(null); await undo(); })}><Undo2 size={11} /> Undo</button><button type="button" aria-label="Dismiss" onClick={() => setUndoStrip(null)}><X size={12} /></button></div>}
        {review && <section role="dialog" aria-label="Review music import" className="music-feedback"><div className="music-feedback-heading"><Upload size={15} /><strong>Check before importing</strong><button type="button" aria-label="Cancel import review" onClick={() => setReview(null)}><X size={14} /></button></div>
            <p>{review.reasons.join(' · ') || 'Nothing to import'}</p>
            <div className="music-review-files">{[...review.unsupported, ...review.empty].slice(0, 8).map((item, index) => <span key={index} title={item.path}>{item.path}</span>)}{review.unsupported.length + review.empty.length > 8 && <span>+ {review.unsupported.length + review.empty.length - 8} more files</span>}</div>
            <p>{review.supported.length} music {review.supported.length === 1 ? 'file' : 'files'} will be copied onto this device. Folder structure stays intact. Identical files are skipped.</p>
            <div className="music-toolbar"><button type="button" className="music-primary-action" disabled={!review.supported.length || !!progress} onClick={() => { const files = review.supported.map(item => ({ file: item.file as File, path: item.path })); setReview(null); void importFiles(files); }}>Import music</button><button type="button" className="music-secondary-action" onClick={() => setReview(null)}>Cancel</button></div></section>}
        {removeChoice && <section role="dialog" aria-label="Remove music from library" className="music-feedback"><strong>Remove from library?</strong><p>“{title(removeChoice)}” will leave this library and its queues/playlists. Your original file is unchanged.</p><div className="music-toolbar"><button type="button" className="music-secondary-action music-danger" onClick={() => void safe(async () => { await p.remove(removeChoice.id); setRemoveChoice(null); })}>Remove</button><button type="button" className="music-secondary-action" onClick={() => setRemoveChoice(null)}>Keep song</button></div></section>}
        <div className="music-body">
            <div ref={contentArea} className="music-library-content">
                {p.loading ? empty(<Loader2 size={24} />, 'Opening your library', 'Your saved music stays on this device.') : p.error ? <div className="music-empty"><Music2 size={24} /><strong>Library unavailable</strong><p>We couldn’t open local music storage.</p><button type="button" className="music-secondary-action" onClick={() => void p.reload()}>Try again</button></div> : <>
                    {tab === 'library' && !p.tracks.length && <div className="music-empty music-empty-hero"><Music2 size={30} /><strong>Make yourself at home</strong><p>Drop music here or add files — everything stays on this device.</p><div className="music-toolbar"><button type="button" className="music-primary-action" onClick={() => filesInput.current?.click()} disabled={importBusy}><Upload size={12} /> Add files</button><button type="button" className="music-secondary-action" onClick={() => folderInput.current?.click()} disabled={importBusy}><FolderOpen size={12} /> Add folder</button></div></div>}
                    {tab === 'library' && p.tracks.length > 0 && libraryView === 'folders' && !collection && <><div className="music-section-heading"><strong>Collections</strong><span>{folderResults.length}</span></div>{folderResults.map(folder => <div key={folder.id} className="music-collection-card"><span className="music-collection-glyph"><FolderOpen size={20} /></span><button type="button" className="music-song-copy" onClick={() => { setCollection(folder.id); setPath(''); }}><strong>{folder.name}</strong><span>{folder.ids.length} {folder.ids.length === 1 ? 'song' : 'songs'}</span></button><button type="button" className="music-icon-action" aria-label={`Play ${folder.name}`} onClick={() => requestPlay(folder.name, `folder:${folder.id}`, folder.ids)}><Play size={14} /></button><button type="button" className="music-icon-action" aria-label={`Add ${folder.name} to queue`} onClick={() => p.enqueue(folder.ids, 'end')}><Plus size={15} /></button></div>)}{!folderResults.length && empty(<Search size={22} />, 'No matching collections', 'Try a folder, song or artist name.')}</>}
                    {tab === 'library' && p.tracks.length > 0 && libraryView === 'folders' && collection && <><nav aria-label="Music folder path" className="music-breadcrumbs"><button type="button" aria-label="Back to collections" onClick={() => { setCollection(null); setPath(''); }}><ArrowLeft size={13} /></button><button type="button" onClick={() => setPath('')}>{collectionName}</button>{path.split('/').filter(Boolean).map((part, index) => <span key={index}><ChevronRight size={11} /><button type="button" onClick={() => setPath(path.split('/').slice(0, index + 1).join('/'))}>{part}</button></span>)}</nav><div className="music-toolbar"><button type="button" className="music-primary-action" onClick={() => requestPlay(path || collectionName, `folder:${collection}:${path}`, collectionTracks.filter(track => (track.relativePath || track.name).startsWith(path ? `${path}/` : '')).map(track => track.id))}><Play size={12} /> Play folder</button><button type="button" className="music-secondary-action" onClick={() => requestPlay(path || collectionName, `folder:${collection}:${path}`, collectionTracks.filter(track => (track.relativePath || track.name).startsWith(path ? `${path}/` : '')).map(track => track.id), true)}><Shuffle size={12} /> Shuffle</button><button type="button" className="music-icon-action" aria-label="Add folder to queue" title="Add folder to queue" onClick={() => p.enqueue(collectionTracks.filter(track => (track.relativePath || track.name).startsWith(path ? `${path}/` : '')).map(track => track.id), 'end')}><ListMusic size={16} /></button></div><label className="music-inline-option"><input type="checkbox" checked={flat} onChange={event => setFlat(event.target.checked)} /> Include nested songs</label>{entries.folders.map(folder => <button key={folder} type="button" className="music-nested-folder" onClick={() => setPath(folder)}><FolderOpen size={16} /><span>{folder.split('/').pop()}</span><ChevronRight size={13} /></button>)}</>}
                    {tab === 'library' && p.tracks.length > 0 && (libraryView === 'songs' || !!collection) && <><div className="music-section-heading"><strong>{visible.length} {visible.length === 1 ? 'song' : 'songs'}</strong><button type="button" onClick={() => selection.selectAll(visible.map(t => t.id))}>Select all</button></div><MusicSongList tracks={shownTracks} selectedIds={selection.selectedIds} currentId={p.currentId} isPlaying={p.isPlaying} onPlay={id => p.play(id)} onSelect={selectTrack} onEnqueue={p.enqueue} onMenuToggle={setMenuOpenId} menuOpenId={menuOpenId} onGoToFolder={goToFolder} onRemove={track => setRemoveChoice(track)} newIds={newIds} />{pager(visible.length)}{!visible.length && empty(<Search size={22} />, 'No songs here', search ? 'Try a different search.' : 'Open a subfolder, or include nested songs.')}</>}
                    {tab === 'up-next' && <div role="tabpanel" id="music-panel-up-next" aria-labelledby="music-tab-up-next">
                        {active ? <><section className="music-queue-summary"><div className="music-toolbar"><span className="music-queue-badge"><ListMusic size={12} /> {active.name}</span><span className="music-queue-count">{active.trackIds.length} {active.trackIds.length === 1 ? 'song' : 'songs'}</span><button type="button" className="music-secondary-action" disabled={!active.trackIds.length} onClick={() => p.play(active.currentId || active.trackIds[0], active.id)}><Play size={12} /> Play</button><button type="button" className="music-secondary-action" disabled={!active.trackIds.length} onClick={() => queueAction(queue => ({ ...queue, shuffle: !queue.shuffle }))}><Shuffle size={12} /> {active.shuffle ? 'Shuffled' : 'Shuffle'}</button><button type="button" className="music-secondary-action" disabled={!active.trackIds.length} onClick={() => void safe(async () => { const result = saveQueueAsPlaylist(active, active.name, p.playlists, p.tracks); await musicWrite('playlists', result.playlist); await p.reload(); showToast('Queue saved as playlist'); })}><Library size={12} /> Save as playlist</button><button type="button" className="music-secondary-action music-danger" disabled={!active.trackIds.length} onClick={() => queueAction(queue => ({ ...queue, trackIds: [], currentId: null, position: 0 }))}>Clear</button>{p.state.queues.length > 1 && <div className="music-add-menu-container"><button type="button" className="music-icon-action" aria-label="Recent queues" aria-expanded={queueMenuOpen} onClick={() => setQueueMenuOpen(v => !v)}><MoreHorizontal size={16} /></button>{queueMenuOpen && <div className="music-playlist-menu" role="menu" aria-label="Recent queues">{p.state.queues.map(queue => <div key={queue.id} className="music-queue-menu-item"><button type="button" role="menuitemradio" aria-checked={queue.id === active.id} className="music-queue-menu-pick" onClick={() => { p.change({ ...p.state, activeId: queue.id }); setQueueMenuOpen(false); }}><span>{queue.name}</span><span className="music-playlist-menu-count">{queue.trackIds.length}</span>{queue.id === active.id && <Check size={11} />}</button>{p.state.queues.length > 1 && <button type="button" className="music-icon-action" aria-label={`Delete queue ${queue.name}`} onClick={() => p.change({ ...p.state, activeId: p.state.queues.find(q => q.id !== queue.id)?.id || null, queues: p.state.queues.filter(q => q.id !== queue.id) })}><Trash2 size={11} /></button>}</div>)}</div>}</div>}</div></section>
                            <div className="music-song-list">{queueRows.slice(0, page * pageSize).map(({ id, index }) => orderRow(active.trackIds, index, id, queueCommit, `queue:${active.id}`, `song in ${active.name}`, { current: id === active.currentId, playing: p.isPlaying, queueId: active.id }))}</div>
                            {pager(queueRows.length)}
                            {!queueRows.length && (search ? empty(<Search size={22} />, 'No matching songs', 'Try a title, artist or folder name.') : empty(<ListMusic size={22} />, 'Nothing queued', 'Choose songs in Library and press + Queue.'))}
                        </> : empty(<ListMusic size={24} />, 'Nothing queued', 'Choose songs in Library and press + Queue.')}
                    </div>}
                    {tab === 'playlists' && <div role="tabpanel" id="music-panel-playlists" aria-labelledby="music-tab-playlists">
                        {pickerPlaylist ? <>
                            <div className="music-picker-head">
                                <button type="button" className="music-icon-action" aria-label="Back to playlists" onClick={closePicker}><ArrowLeft size={14} /></button>
                                <div className="music-picker-title"><strong>Add songs to {pickerPlaylist.name}</strong><span>{pickerPlaylist.trackIds.length} already in this playlist</span></div>
                            </div>
                            <MusicPlaylistPicker tracks={shownPickerTracks} existingIds={pickerExisting} selectedIds={pickerIds} currentId={p.currentId} isPlaying={p.isPlaying} onToggle={togglePickerId} onPlay={id => p.play(id)} />
                            {pager(pickerVisible.length)}
                            {!pickerVisible.length && empty(<Search size={22} />, 'No matching songs', 'Try a different search.')}
                        </> : <>
                        <div className="music-toolbar music-playlist-toolbar"><button type="button" className="music-secondary-action" onClick={() => setNewPlaylistOpen(v => !v)}><Plus size={12} /> New playlist</button></div>
                        {newPlaylistOpen && <div className="music-input-row"><input aria-label="New playlist name" value={playlistName} onChange={event => setPlaylistName(event.target.value)} placeholder="Name a new playlist…" onKeyDown={event => { if (event.key === 'Enter' && playlistName.trim()) { void safe(async () => { const id = crypto.randomUUID(); await savePlaylist({ id, name: playlistName.trim(), trackIds: [], createdAt: Date.now() }); setPlaylistName(''); setNewPlaylistOpen(false); setOpenPlaylistId(id); }); } }} /><button type="button" className="music-secondary-action" aria-label="Create playlist" disabled={!playlistName.trim()} onClick={() => void safe(async () => { const id = crypto.randomUUID(); await savePlaylist({ id, name: playlistName.trim(), trackIds: [], createdAt: Date.now() }); setPlaylistName(''); setNewPlaylistOpen(false); setOpenPlaylistId(id); })}><Plus size={15} /></button></div>}
                        {p.playlists.filter(playlist => playlist.name.toLowerCase().includes(search.toLowerCase())).map(playlist => <section key={playlist.id} className="music-playlist-card">
                            <div className="music-playlist-heading">
                                <span className="music-collection-glyph"><Library size={18} /></span>
                                {renamingPlaylistId === playlist.id ? <input aria-label={`Rename playlist ${playlist.name}`} defaultValue={playlist.name} autoFocus onBlur={event => { if (event.target.value.trim() && event.target.value.trim() !== playlist.name) void savePlaylist({ ...playlist, name: event.target.value.trim() }); setRenamingPlaylistId(null); }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setRenamingPlaylistId(null); }} /> : <button type="button" className="music-song-copy" onClick={() => { setOpenPlaylistId(openPlaylistId === playlist.id ? null : playlist.id); setPage(1); }}><strong>{playlist.name}</strong><span>{playlist.trackIds.length} {playlist.trackIds.length === 1 ? 'song' : 'songs'}</span></button>}
                                <button type="button" className="music-icon-action" aria-label={`Play ${playlist.name}`} disabled={!playlist.trackIds.length} onClick={() => requestPlay(playlist.name, `playlist:${playlist.id}`, playlist.trackIds)}><Play size={13} /></button>
                                <button type="button" className="music-icon-action" aria-label={`Shuffle ${playlist.name}`} disabled={!playlist.trackIds.length} onClick={() => requestPlay(playlist.name, `playlist:${playlist.id}`, playlist.trackIds, true)}><Shuffle size={13} /></button>
                                <button type="button" className="music-icon-action" aria-label={`Add ${playlist.name} to queue`} disabled={!playlist.trackIds.length} onClick={() => p.enqueue(playlist.trackIds, 'end')}><Plus size={13} /></button>
                                <button type="button" className="music-icon-action" aria-label={`Actions for ${playlist.name}`} aria-expanded={playlistMenuId === playlist.id} onClick={() => setPlaylistMenuId(playlistMenuId === playlist.id ? null : playlist.id)}><MoreHorizontal size={15} /></button>
                            </div>
                            {playlistMenuId === playlist.id && <div className="music-row-options"><button type="button" onClick={() => { setRenamingPlaylistId(playlist.id); setPlaylistMenuId(null); }}><Library size={12} /> Rename</button><button type="button" onClick={() => { openPicker(playlist); setPlaylistMenuId(null); }}><Plus size={12} /> Add songs</button><button type="button" onClick={() => { p.enqueue(playlist.trackIds, 'end'); setPlaylistMenuId(null); }}><ListMusic size={12} /> Add to queue</button><button type="button" className="music-danger" onClick={() => void safe(async () => { await deleteMusicPlaylist(playlist.id); if (openPlaylistId === playlist.id) setOpenPlaylistId(null); await p.reload(); })}><Trash2 size={12} /> Delete</button></div>}
                            {openPlaylistId === playlist.id && <div className="music-playlist-songs"><div className="music-toolbar"><button type="button" className="music-secondary-action" onClick={() => openPicker(playlist)}><Plus size={12} /> Add songs</button><button type="button" className="music-secondary-action" disabled={!playlist.trackIds.length} onClick={() => requestPlay(playlist.name, `playlist:${playlist.id}`, playlist.trackIds)}><Play size={11} /> Play</button><button type="button" className="music-secondary-action" disabled={!playlist.trackIds.length} onClick={() => requestPlay(playlist.name, `playlist:${playlist.id}`, playlist.trackIds, true)}><Shuffle size={11} /> Shuffle</button></div><div className="music-song-list">{playlistSongRows(playlist).slice(0, page * pageSize)}</div>{pager(playlist.trackIds.length)}{!playlist.trackIds.length && <p className="music-help">This playlist is empty. Press “Add songs” to pick tracks from your library.</p>}</div>}
                        </section>)}
                        {!p.playlists.length && empty(<Library size={24} />, 'No playlists yet', 'Select songs in Library, then use the Playlist menu in the selection bar.')}
                        {p.playlists.length > 0 && !p.playlists.some(pl => pl.name.toLowerCase().includes(search.toLowerCase())) && empty(<Search size={22} />, 'No matching playlists', 'Try a different name.')}
                        </>}
                    </div>}
                </>}
            </div>
            <div aria-live="polite" className="sr-only">{selection.selectedIds.size ? `${selection.selectedIds.size} selected` : ''}</div>
            {pickerPlaylist && <div className="music-picker-bar"><span>{pickerIds.size} selected</span><button type="button" className="music-primary-action" disabled={!pickerIds.size} onClick={confirmPicker}>Add {pickerIds.size ? `${pickerIds.size} ` : ''}songs</button><button type="button" className="music-secondary-action" onClick={closePicker}>Cancel</button></div>}
            {selection.selectedIds.size > 0 && tab === 'library' && <MusicSelectionBar selectedCount={selection.selectedIds.size} onPlay={playSelection} onPlayNext={() => { const ids = selectionIds(); if (ids.length) { p.enqueue(ids, 'next'); selection.selectNone(); } }} onEnqueue={() => { const ids = selectionIds(); if (ids.length) { p.enqueue(ids, 'end'); selection.selectNone(); } }} onSelectAll={() => selection.selectAll(visible.map(t => t.id))} playlists={p.playlists} onAddToPlaylist={id => addSelectionToPlaylist({ id })} onCreatePlaylist={name => addSelectionToPlaylist({ newName: name })} onClear={selection.selectNone} />}
        </div>
        {dragging && <div className="music-drop-notice"><Upload size={22} /><strong>Drop to add music</strong><span>Files and folders · duplicates skipped</span></div>}
    </div>;
}
export default memo(MusicLibraryBrowser);
