import test from 'node:test';
import assert from 'node:assert/strict';
import { playSource, enqueue, addToPlaylist, saveQueueAsPlaylist, uniquePlaylistName, planImport, importSummary, isAudioFile, UP_NEXT_KEY } from './musicFlow.ts';

const tracks = ['a', 'b', 'c', 'd'].map(id => ({ id, name: `${id}.mp3` }));
const state = (queues = [], activeId = null) => ({ id: 'player', activeId, queues });
let n = 0; const mk = () => `id${++n}`;

test('playing a source that has no queue yet starts it, with no dialog', () => {
  const r = playSource(state(), { name: 'Folder', key: 'folder:1', ids: ['a', 'b'] }, tracks, mk);
  assert.equal(r.outcome, 'started'); assert.deepEqual(r.state.queues[0].trackIds, ['a', 'b']); assert.equal(r.state.queues[0].currentId, 'a'); assert.equal(r.state.activeId, r.state.queues[0].id);
});
test('playing the same list again resumes where the person left off', () => {
  const first = playSource(state(), { name: 'F', key: 'k', ids: ['a', 'b', 'c'] }, tracks, mk).state;
  const moved = { ...first, queues: [{ ...first.queues[0], currentId: 'c', position: 42 }] };
  const r = playSource(moved, { name: 'F', key: 'k', ids: ['a', 'b', 'c'] }, tracks, mk);
  assert.equal(r.outcome, 'resumed'); assert.equal(r.state.queues[0].currentId, 'c'); assert.equal(r.state.queues[0].position, 42);
});
test('a changed list replaces the order and offers undo to the previous state', () => {
  const first = playSource(state(), { name: 'F', key: 'k', ids: ['a', 'b'] }, tracks, mk).state;
  const r = playSource(first, { name: 'F', key: 'k', ids: ['a', 'b', 'c'] }, tracks, mk);
  assert.equal(r.outcome, 'replaced'); assert.deepEqual(r.state.queues[0].trackIds, ['a', 'b', 'c']); assert.equal(r.undo, first);
});
test('shuffling always counts as a new order and never repeats songs', () => {
  const r = playSource(state(), { name: 'F', key: 'k', ids: ['a', 'b', 'c', 'd', 'a'], shuffled: true }, tracks, mk, () => 0.1);
  assert.equal(new Set(r.state.queues[0].trackIds).size, 4); assert.equal(r.state.queues[0].shuffle, true);
  assert.equal(playSource(r.state, { name: 'F', key: 'k', ids: ['a', 'b', 'c', 'd'] }, tracks, mk).outcome, 'replaced');
});
test('an empty or unknown source changes nothing', () => {
  const s = state(); const r = playSource(s, { name: 'x', key: 'k', ids: ['zzz'] }, tracks, mk);
  assert.equal(r.outcome, 'empty'); assert.equal(r.state, s);
});
test('adding to the queue creates "Up next" when nothing is active, and never duplicates', () => {
  const r = enqueue(state(), ['a', 'b', 'a'], 'end', tracks, mk);
  assert.equal(r.added, 2); assert.equal(r.state.queues[0].name, 'Up next'); assert.equal(r.state.queues[0].sourceKey, UP_NEXT_KEY);
  assert.equal(enqueue(r.state, ['a'], 'end', tracks, mk).added, 0);
});
test('play next puts songs after the current one', () => {
  const s = playSource(state(), { name: 'F', key: 'k', ids: ['a', 'b'] }, tracks, mk).state;
  const r = enqueue(s, ['d'], 'next', tracks, mk); assert.deepEqual(r.state.queues[0].trackIds, ['a', 'd', 'b']);
});
test('adding songs to a playlist skips repeats and reports both numbers', () => {
  const pl = [{ id: 'p', name: 'Gym', trackIds: ['a'], createdAt: 1 }];
  const r = addToPlaylist(pl, { id: 'p' }, ['a', 'b', 'c'], tracks);
  assert.equal(r.added, 2); assert.equal(r.skipped, 1); assert.deepEqual(r.playlist.trackIds, ['a', 'b', 'c']); assert.equal(r.undo, pl);
});
test('creating a playlist from a selection is one call; duplicate names get a number', () => {
  const r1 = addToPlaylist([], { newName: '  Road   trip ' }, ['a', 'b'], tracks, 5, mk);
  assert.equal(r1.created, true); assert.equal(r1.playlist.name, 'Road trip'); assert.equal(r1.playlist.createdAt, 5);
  const r2 = addToPlaylist(r1.playlists, { newName: 'road trip' }, ['c'], tracks, 6, mk);
  assert.equal(r2.playlist.name, 'road trip 2'); assert.equal(r2.playlists.length, 2);
  assert.throws(() => addToPlaylist([], { newName: '   ' }, ['a'], tracks), /Name the playlist/);
  assert.throws(() => addToPlaylist([], { id: 'gone' }, ['a'], tracks), /no longer exists/);
  assert.equal(uniquePlaylistName('x'.repeat(200), []).length, 80);
});
test('saving the queue as a playlist copies its order', () => {
  const s = playSource(state(), { name: 'Study', key: 'k', ids: ['c', 'a', 'b'] }, tracks, mk).state;
  const r = saveQueueAsPlaylist(s.queues[0], '', [], tracks, 1, mk); assert.equal(r.playlist.name, 'Study'); assert.deepEqual(r.playlist.trackIds, ['c', 'a', 'b']);
});
const f = (name, size = 1000, type = '') => ({ file: { name, size, type }, path: name });
test('a normal import goes straight through with no review dialog', () => {
  const p = planImport([f('a.mp3'), f('b.flac'), f('c.m4a')]); assert.equal(p.needsReview, false); assert.equal(p.supported.length, 3);
});
test('review is asked for only when there is something to decide', () => {
  assert.equal(planImport([f('a.mp3'), f('notes.txt')]).needsReview, true);
  assert.deepEqual(planImport([f('a.mp3'), f('empty.mp3', 0)]).reasons, ['1 empty']);
  assert.equal(planImport(Array.from({ length: 301 }, (_, i) => f(`${i}.mp3`))).needsReview, true);
  assert.equal(planImport([f('big.wav', 3 * 1024 ** 3)]).needsReview, true);
  assert.equal(planImport([f('a.txt')]).needsReview, true, 'nothing importable is explained, not ignored');
  assert.equal(planImport([]).needsReview, false);
  assert.ok(isAudioFile({ name: 'x', type: 'audio/ogg' }) && !isAudioFile({ name: 'x.jpg', type: 'image/jpeg' }));
});
test('result summary reads as one short line', () => {
  assert.equal(importSummary({ added: 38, duplicates: 2, skipped: 1, failed: 0 }), 'Added 38 songs · 2 already in library · 1 skipped');
  assert.equal(importSummary({ added: 1, duplicates: 0, skipped: 0, failed: 0 }), 'Added 1 song');
  assert.equal(importSummary({ added: 0, duplicates: 5, skipped: 0, failed: 0 }), 'No new songs added · 5 already in library');
  assert.match(importSummary({ added: 3, duplicates: 0, skipped: 0, failed: 0, stopped: true }), /^Stopped\./);
});
