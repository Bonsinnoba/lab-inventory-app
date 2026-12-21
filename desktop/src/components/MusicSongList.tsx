import { FolderOpen, Headphones, Music2, MoreHorizontal, Plus } from 'lucide-react';
import { memo } from 'react';
import type { MusicTrack } from '../lib/musicLibrary';

export interface SongListProps {
    tracks: MusicTrack[];
    selectedIds: ReadonlySet<string>;
    currentId: string | null;
    isPlaying: boolean;
    onPlay: (id: string) => void;
    onSelect: (id: string, shiftKey: boolean) => void;
    onEnqueue: (ids: string[], where: 'next' | 'end') => void;
    onMenuToggle: (id: string | null) => void;
    menuOpenId: string | null;
    onGoToFolder?: (track: MusicTrack) => void;
    onRemove?: (track: MusicTrack) => void;
    newIds?: ReadonlySet<string>;
}

const titleOf = (track: MusicTrack) => track.title || track.name.replace(/\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|wma|aiff|aif|alac|webm)$/i, '');
const subtitleOf = (track: MusicTrack) => track.artist
    ? [track.artist, track.album].filter(Boolean).join(' · ')
    : track.relativePath?.includes('/')
        ? track.relativePath.split('/').slice(0, -1).join(' / ')
        : track.collectionName || 'Local audio';

const MusicSongRow = memo(function MusicSongRow({
    track, current, selected, isPlaying, onPlay, onSelect, onEnqueue, onMenuToggle, menuOpen, onGoToFolder, onRemove, isNew,
}: {
    track: MusicTrack;
    current: boolean;
    selected: boolean;
    isPlaying: boolean;
    onPlay: (id: string) => void;
    onSelect: (id: string, shiftKey: boolean) => void;
    onEnqueue: (ids: string[], where: 'next' | 'end') => void;
    onMenuToggle: (id: string | null) => void;
    menuOpen: boolean;
    onGoToFolder?: (track: MusicTrack) => void;
    onRemove?: (track: MusicTrack) => void;
    isNew?: boolean;
}) {
    const title = titleOf(track);
    const subtitle = subtitleOf(track);
    return (
        <div className={`music-song-card ${current ? 'is-current' : ''} ${selected ? 'is-selected' : ''}`} data-track-id={track.id}>
            <div className="music-song-row">
                <input
                    type="checkbox"
                    className="music-select"
                    aria-label={`Select ${track.name}`}
                    checked={selected}
                    onClick={(event) => { if (event.shiftKey) { event.preventDefault(); onSelect(track.id, true); } }}
                    onChange={() => onSelect(track.id, false)}
                />
                <span className={`music-song-glyph ${current ? 'is-current' : ''}`} aria-hidden="true">
                    {current ? <Headphones size={15} /> : <Music2 size={15} />}
                </span>
                <button
                    type="button"
                    className="music-song-copy"
                    aria-current={current ? 'true' : undefined}
                    onClick={() => onPlay(track.id)}
                    title={`${title} · ${track.name}`}
                >
                    <strong>{title}{isNew && <em className="music-new-tag">New</em>}</strong>
                    <span>{current && isPlaying ? 'Now playing' : subtitle}</span>
                </button>
                <button
                    type="button"
                    className="music-icon-action"
                    title="Add to queue"
                    aria-label={`Add ${track.name} to queue`}
                    onClick={() => onEnqueue([track.id], 'end')}
                >
                    <Plus size={15} />
                </button>
                <button
                    type="button"
                    className="music-icon-action"
                    aria-label={`Actions for ${track.name}`}
                    aria-expanded={menuOpen}
                    onClick={() => onMenuToggle(menuOpen ? null : track.id)}
                >
                    <MoreHorizontal size={16} />
                </button>
            </div>
            {menuOpen && (
                <div className="music-row-options">
                    <button type="button" onClick={() => { onEnqueue([track.id], 'next'); onMenuToggle(null); }}>
                        <Plus size={13} /> Play next
                    </button>
                    <button type="button" onClick={() => { onEnqueue([track.id], 'end'); onMenuToggle(null); }}>
                        <Plus size={13} /> Add to queue
                    </button>
                    {onGoToFolder && (
                        <button type="button" onClick={() => { onGoToFolder(track); onMenuToggle(null); }}>
                            <FolderOpen size={13} /> Go to folder
                        </button>
                    )}
                    {onRemove && (
                        <button type="button" className="music-danger" onClick={() => { onRemove(track); onMenuToggle(null); }}>
                            Remove from library
                        </button>
                    )}
                </div>
            )}
        </div>
    );
});

export default memo(function MusicSongList({
    tracks, selectedIds, currentId, isPlaying, onPlay, onSelect, onEnqueue, onMenuToggle, menuOpenId, onGoToFolder, onRemove, newIds,
}: SongListProps) {
    return (
        <div className="music-song-list">
            {tracks.map((track) => (
                <MusicSongRow
                    key={track.id}
                    track={track}
                    current={currentId === track.id}
                    selected={selectedIds.has(track.id)}
                    isPlaying={isPlaying}
                    onPlay={onPlay}
                    onSelect={onSelect}
                    onEnqueue={onEnqueue}
                    onMenuToggle={onMenuToggle}
                    menuOpen={menuOpenId === track.id}
                    onGoToFolder={onGoToFolder}
                    onRemove={onRemove}
                    isNew={newIds?.has(track.id)}
                />
            ))}
        </div>
    );
});
