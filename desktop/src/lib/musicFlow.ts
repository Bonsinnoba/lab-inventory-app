// Reference for the redesigned music flow. Pure functions only: no React, no IndexedDB.
import { addMusicIds, shuffleMusicIds, uniqueMusicIds, type MusicPlaylist, type MusicQueue, type MusicState, type MusicTrack } from './musicLibrary.ts';

/* ---------- 1. Play a source (folder, playlist, selection) with no confirmation dialog ---------- */

export type PlayOutcome = 'started' | 'resumed' | 'replaced' | 'empty';
export interface PlayResult { state: MusicState; outcome: PlayOutcome; undo: MusicState }

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
const newQueue = (id: string, name: string, key: string): MusicQueue => ({ id, name, sourceKey: key, trackIds: [], currentId: null, position: 0, shuffle: false, repeat: 'off' });

/** Old behaviour: if a queue for this source existed the UI asked "Resume, Replace or Merge?".
 *  New behaviour: never ask.
 *   - no queue for this source      -> create it and start at the first song          ('started')
 *   - same songs in the same order  -> resume where the person left off                ('resumed')
 *   - different songs or shuffle on -> replace the order and start at the first song   ('replaced')
 *  `undo` is the previous state, so the UI can offer "Undo" instead of asking first. */
export function playSource(state: MusicState, source: { name: string; key: string; ids: string[]; shuffled?: boolean }, tracks: MusicTrack[],
  makeId: () => string = () => crypto.randomUUID(), random: () => number = Math.random): PlayResult {
  const ids = source.shuffled ? shuffleMusicIds(uniqueMusicIds(source.ids, tracks), random) : uniqueMusicIds(source.ids, tracks);
  if (!ids.length) return { state, outcome: 'empty', undo: state };
  const existing = state.queues.find(q => q.sourceKey === source.key);
  let outcome: PlayOutcome, queue: MusicQueue;
  if (!existing) { outcome = 'started'; queue = { ...newQueue(makeId(), source.name, source.key), trackIds: ids, currentId: ids[0], shuffle: !!source.shuffled }; }
  else if (!source.shuffled && sameOrder(existing.trackIds, ids)) { outcome = 'resumed'; queue = existing.currentId ? existing : { ...existing, currentId: ids[0], position: 0 }; }
  else { outcome = 'replaced'; queue = { ...existing, trackIds: ids, currentId: ids[0], position: 0, shuffle: !!source.shuffled }; }
  const queues = existing ? state.queues.map(q => (q.id === queue.id ? queue : q)) : [...state.queues, queue];
  return { state: { ...state, activeId: queue.id, queues }, outcome, undo: state };
}

/* ---------- 2. Add to the queue ("Play next" / "Add to queue") ---------- */

export const UP_NEXT_KEY = 'up-next';

/** Adds songs to the active queue, creating a queue called "Up next" if none is active. Never duplicates a song. */
export function enqueue(state: MusicState, ids: string[], where: 'next' | 'end', tracks: MusicTrack[], makeId: () => string = () => crypto.randomUUID()): { state: MusicState; added: number; undo: MusicState } {
  let working = state;
  let queue = working.queues.find(q => q.id === working.activeId);
  if (!queue) {
    queue = newQueue(makeId(), 'Up next', UP_NEXT_KEY);
    working = { ...working, activeId: queue.id, queues: [...working.queues, queue] };
  }
  const before = queue.trackIds.length;
  const updated = addMusicIds(queue, ids, where, tracks);
  const added = updated.trackIds.length - before;
  return { state: { ...working, queues: working.queues.map(q => (q.id === updated.id ? updated : q)) }, added, undo: state };
}

/* ---------- 3. Playlists in one step ---------- */

export type PlaylistTarget = { id: string } | { newName: string };
export interface PlaylistResult { playlists: MusicPlaylist[]; playlist: MusicPlaylist; added: number; skipped: number; created: boolean; undo: MusicPlaylist[] }
export const PLAYLIST_NAME_MAX = 80;

/** "Playlist 2" style names so a second playlist with the same name never silently merges into the first. */
export function uniquePlaylistName(name: string, existing: MusicPlaylist[]): string {
  const base = name.trim().replace(/\s+/g, ' ').slice(0, PLAYLIST_NAME_MAX);
  if (!base) throw new Error('Name the playlist');
  const taken = new Set(existing.map(p => p.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) { const candidate = `${base.slice(0, PLAYLIST_NAME_MAX - String(n).length - 1)} ${n}`; if (!taken.has(candidate.toLowerCase())) return candidate; }
}

/** Add songs to an existing playlist, or create a new one, in a single call. Songs already in the playlist are skipped, not repeated. */
export function addToPlaylist(playlists: MusicPlaylist[], target: PlaylistTarget, ids: string[], tracks: MusicTrack[], now: number = Date.now(), makeId: () => string = () => crypto.randomUUID()): PlaylistResult {
  const wanted = uniqueMusicIds(ids, tracks);
  let playlist: MusicPlaylist | undefined, created = false;
  if ('id' in target) { playlist = playlists.find(p => p.id === target.id); if (!playlist) throw new Error('That playlist no longer exists'); }
  else { playlist = { id: makeId(), name: uniquePlaylistName(target.newName, playlists), trackIds: [], createdAt: now }; created = true; }
  const have = new Set(playlist.trackIds);
  const fresh = wanted.filter(id => !have.has(id));
  const next: MusicPlaylist = { ...playlist, trackIds: uniqueMusicIds([...playlist.trackIds, ...fresh], tracks) };
  const list = created ? [...playlists, next] : playlists.map(p => (p.id === next.id ? next : p));
  return { playlists: list, playlist: next, added: fresh.length, skipped: wanted.length - fresh.length, created, undo: playlists };
}

/** "Save queue as playlist" from the Up next tab. */
export function saveQueueAsPlaylist(queue: MusicQueue, name: string, playlists: MusicPlaylist[], tracks: MusicTrack[], now?: number, makeId?: () => string): PlaylistResult {
  return addToPlaylist(playlists, { newName: name || queue.name }, queue.trackIds, tracks, now, makeId);
}

/* ---------- 4. Import: only ask for review when there is something to decide ---------- */

export type ImportFile = { file: Pick<File, 'name' | 'size' | 'type'>; path: string };
export const IMPORT_REVIEW_FILE_LIMIT = 300;
export const IMPORT_REVIEW_BYTES = 2 * 1024 ** 3;
const AUDIO_EXTENSIONS = /\.(mp3|wav|ogg|oga|flac|opus|m4a|aac|wma|aiff?|webm|mka)$/i;
export const isAudioFile = (file: Pick<File, 'name' | 'type'>) => file.type.startsWith('audio/') || AUDIO_EXTENSIONS.test(file.name);

export interface ImportPlan { supported: ImportFile[]; unsupported: ImportFile[]; empty: ImportFile[]; totalBytes: number; needsReview: boolean; reasons: string[] }

/** Today every import shows a "Ready to import" dialog. New rule: import straight away unless one of these is true:
 *  unsupported or empty files are present, there are more than 300 songs, or more than 2 GiB would be copied onto the device. */
export function planImport(files: ImportFile[]): ImportPlan {
  const supported: ImportFile[] = [], unsupported: ImportFile[] = [], empty: ImportFile[] = [];
  for (const item of files) {
    if (!isAudioFile(item.file)) unsupported.push(item);
    else if (item.file.size <= 0) empty.push(item);
    else supported.push(item);
  }
  const totalBytes = supported.reduce((sum, item) => sum + item.file.size, 0);
  const reasons: string[] = [];
  if (unsupported.length) reasons.push(`${unsupported.length} not music`);
  if (empty.length) reasons.push(`${empty.length} empty`);
  if (supported.length > IMPORT_REVIEW_FILE_LIMIT) reasons.push(`${supported.length} songs`);
  if (totalBytes > IMPORT_REVIEW_BYTES) reasons.push('over 2 GB to copy');
  return { supported, unsupported, empty, totalBytes, needsReview: reasons.length > 0 && supported.length > 0 || (!supported.length && files.length > 0), reasons };
}

export interface ImportOutcome { added: number; duplicates: number; skipped: number; failed: number; stopped?: boolean }
/** One line for the result strip, e.g. "Added 38 songs · 2 already in library · 1 skipped". */
export function importSummary(o: ImportOutcome): string {
  const noun = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;
  const parts = [o.added ? `Added ${noun(o.added)}` : 'No new songs added'];
  if (o.duplicates) parts.push(`${o.duplicates} already in library`);
  if (o.skipped) parts.push(`${o.skipped} skipped`);
  if (o.failed) parts.push(`${o.failed} failed`);
  return (o.stopped ? 'Stopped. ' : '') + parts.join(' · ');
}
