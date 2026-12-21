import { Check, Library, Plus, X } from 'lucide-react';
import { memo, useCallback, useRef, useState } from 'react';
import type { MusicPlaylist } from '../lib/musicLibrary';

interface Props {
    selectedCount: number;
    onPlay: () => void;
    onPlayNext: () => void;
    onEnqueue: () => void;
    onSelectAll: () => void;
    playlists: MusicPlaylist[];
    onAddToPlaylist: (playlistId: string) => void;
    onCreatePlaylist: (name: string) => void;
    onClear: () => void;
}

export default memo(function MusicSelectionBar({
    selectedCount, onPlay, onPlayNext, onEnqueue, onSelectAll, playlists, onAddToPlaylist, onCreatePlaylist, onClear,
}: Props) {
    const [menuOpen, setMenuOpen] = useState(false);
    const [newPlaylistMode, setNewPlaylistMode] = useState(false);
    const [newPlaylistName, setNewPlaylistName] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);

    const handleCreatePlaylist = useCallback(() => {
        if (newPlaylistName.trim()) {
            onCreatePlaylist(newPlaylistName.trim());
            setNewPlaylistName('');
            setNewPlaylistMode(false);
            setMenuOpen(false);
        }
    }, [newPlaylistName, onCreatePlaylist]);

    const handleKeyDown = useCallback((event: React.KeyboardEvent) => {
        if (event.key === 'Escape') {
            setMenuOpen(false);
            setNewPlaylistMode(false);
        }
        if (event.key === 'Enter' && newPlaylistMode) {
            event.preventDefault();
            handleCreatePlaylist();
        }
    }, [newPlaylistMode, handleCreatePlaylist]);

    return (
        <div className="music-selection-bar-slim">
            <span className="music-selection-count">
                <Check size={13} />
                {selectedCount} selected
            </span>
            <div className="music-selection-actions">
                <button type="button" className="music-selection-action" onClick={onPlay}>Play</button>
                <button type="button" className="music-selection-action" onClick={onPlayNext}>Next</button>
                <button type="button" className="music-selection-action" onClick={onEnqueue}>
                    <Plus size={12} /> Queue
                </button>
                <div className="music-playlist-menu-container">
                    <button
                        type="button"
                        className="music-selection-action"
                        aria-expanded={menuOpen}
                        aria-haspopup="menu"
                        onClick={() => setMenuOpen((value) => !value)}
                    >
                        Playlist ▾
                    </button>
                    {menuOpen && (
                        <div className="music-playlist-menu" role="menu" aria-label="Add to playlist" onKeyDown={handleKeyDown}>
                            {newPlaylistMode ? (
                                <div className="music-new-playlist-form">
                                    <input
                                        ref={inputRef}
                                        type="text"
                                        placeholder="New playlist name"
                                        value={newPlaylistName}
                                        onChange={(event) => setNewPlaylistName(event.target.value)}
                                        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); handleCreatePlaylist(); } }}
                                        autoFocus
                                    />
                                    <button type="button" onClick={handleCreatePlaylist} disabled={!newPlaylistName.trim()}>
                                        Create
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <button type="button" role="menuitem" onClick={() => setNewPlaylistMode(true)}>
                                        <Plus size={12} />
                                        <span>+ New playlist from these {selectedCount}</span>
                                    </button>
                                    {playlists.map((playlist) => (
                                        <button
                                            key={playlist.id}
                                            type="button"
                                            role="menuitem"
                                            onClick={() => { onAddToPlaylist(playlist.id); setMenuOpen(false); }}
                                        >
                                            <Library size={12} />
                                            <span>{playlist.name}</span>
                                            <span className="music-playlist-menu-count">{playlist.trackIds.length}</span>
                                        </button>
                                    ))}
                                </>
                            )}
                        </div>
                    )}
                </div>
                <button type="button" className="music-selection-action" onClick={onSelectAll}>Select all</button>
            </div>
            <button type="button" className="music-selection-clear" aria-label="Clear selection" onClick={onClear}>
                <X size={14} />
            </button>
        </div>
    );
});
