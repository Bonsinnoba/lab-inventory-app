import { Library, ListMusic, Music2 } from 'lucide-react';
import { useMemo, useRef } from 'react';

type Tab = 'library' | 'up-next' | 'playlists';
export type MusicLibraryTab = Tab;
export type MusicLibraryView = 'songs' | 'folders';
export type MusicLibrarySort = 'recent' | 'name' | 'artist';

interface Props {
    activeTab: Tab;
    onTabChange: (tab: Tab) => void;
    libraryView: MusicLibraryView;
    onLibraryViewChange: (view: MusicLibraryView) => void;
    librarySort: MusicLibrarySort;
    onLibrarySortChange: (sort: MusicLibrarySort) => void;
    songCount: number;
    queueCount: number;
    playlistCount: number;
}

const SORT_OPTIONS: { id: MusicLibrarySort; label: string }[] = [
    { id: 'recent', label: 'Recently added' },
    { id: 'name', label: 'Name' },
    { id: 'artist', label: 'Artist' },
];

export default function MusicTabs({
    activeTab, onTabChange, libraryView, onLibraryViewChange, librarySort, onLibrarySortChange,
    songCount, queueCount, playlistCount,
}: Props) {
    const tabs = useMemo(() => [
        { id: 'library' as Tab, label: 'Library', icon: Music2, count: songCount },
        { id: 'up-next' as Tab, label: 'Up next', icon: ListMusic, count: queueCount },
        { id: 'playlists' as Tab, label: 'Playlists', icon: Library, count: playlistCount },
    ], [songCount, queueCount, playlistCount]);
    const tablistRef = useRef<HTMLDivElement>(null);

    const onTabKeyDown = (event: React.KeyboardEvent) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        const index = tabs.findIndex((tab) => tab.id === activeTab);
        const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        onTabChange(next.id);
        tablistRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[tabs.indexOf(next)]?.focus();
    };

    return (
        <div className="music-tabs-container">
            <div className="music-tabs" role="tablist" aria-label="Music library" ref={tablistRef} onKeyDown={onTabKeyDown}>
                {tabs.map((tab) => {
                    const Icon = tab.icon;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === tab.id}
                            id={`music-tab-${tab.id}`}
                            aria-controls={`music-panel-${tab.id}`}
                            tabIndex={activeTab === tab.id ? 0 : -1}
                            className={activeTab === tab.id ? 'is-active' : ''}
                            onClick={() => onTabChange(tab.id)}
                        >
                            <Icon size={14} />
                            <span>{tab.label}</span>
                            {tab.count > 0 && <span className="music-tab-count">{tab.count}</span>}
                        </button>
                    );
                })}
            </div>
            {activeTab === 'library' && (
                <div className="music-library-controls">
                    <div className="music-view-switch" role="group" aria-label="Library view">
                        <button
                            type="button"
                            className={libraryView === 'songs' ? 'is-active' : ''}
                            aria-pressed={libraryView === 'songs'}
                            onClick={() => onLibraryViewChange('songs')}
                        >
                            Songs
                        </button>
                        <button
                            type="button"
                            className={libraryView === 'folders' ? 'is-active' : ''}
                            aria-pressed={libraryView === 'folders'}
                            onClick={() => onLibraryViewChange('folders')}
                        >
                            Folders
                        </button>
                    </div>
                    <label className="music-sort-label">
                        <span className="sr-only">Sort songs</span>
                        <select
                            aria-label="Sort songs"
                            value={librarySort}
                            onChange={(event) => onLibrarySortChange(event.target.value as MusicLibrarySort)}
                        >
                            {SORT_OPTIONS.map((option) => (
                                <option key={option.id} value={option.id}>{option.label}</option>
                            ))}
                        </select>
                    </label>
                </div>
            )}
        </div>
    );
}
