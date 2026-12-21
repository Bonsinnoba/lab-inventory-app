import { Check, Headphones, Music2 } from 'lucide-react';
import { memo } from 'react';
import type { MusicTrack } from '../lib/musicLibrary';

interface Props {
    tracks: MusicTrack[];
    existingIds: ReadonlySet<string>;
    selectedIds: ReadonlySet<string>;
    currentId: string | null;
    isPlaying: boolean;
    onToggle: (id: string) => void;
    onPlay: (id: string) => void;
}

const titleOf = (track: MusicTrack) => track.title || track.name.replace(/\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|wma|aiff|aif|alac|webm)$/i, '');
const subtitleOf = (track: MusicTrack) => track.artist
    ? [track.artist, track.album].filter(Boolean).join(' · ')
    : track.collectionName || 'Local audio';

/** Library list in selection mode for adding songs to one playlist. */
export default memo(function MusicPlaylistPicker({ tracks, existingIds, selectedIds, currentId, isPlaying, onToggle, onPlay }: Props) {
    return (
        <div className="music-song-list">
            {tracks.map((track) => {
                const inPlaylist = existingIds.has(track.id);
                const selected = selectedIds.has(track.id);
                const current = currentId === track.id;
                return (
                    <div key={track.id} className={`music-picker-row ${selected ? 'is-selected' : ''} ${inPlaylist ? 'is-added' : ''}`}>
                        <input
                            type="checkbox"
                            className="music-select"
                            aria-label={inPlaylist ? `${track.name} already in playlist` : `Select ${track.name}`}
                            checked={inPlaylist || selected}
                            disabled={inPlaylist}
                            onChange={() => onToggle(track.id)}
                        />
                        <span className={`music-song-glyph ${current ? 'is-current' : ''}`} aria-hidden="true">
                            {current ? <Headphones size={15} /> : <Music2 size={15} />}
                        </span>
                        <button type="button" className="music-song-copy" onClick={() => onPlay(track.id)} title={track.name}>
                            <strong>{titleOf(track)}</strong>
                            <span>{inPlaylist ? 'Already in playlist' : current && isPlaying ? 'Now playing' : subtitleOf(track)}</span>
                        </button>
                        {inPlaylist && <span className="music-in-playlist"><Check size={10} /> Added</span>}
                    </div>
                );
            })}
        </div>
    );
});
