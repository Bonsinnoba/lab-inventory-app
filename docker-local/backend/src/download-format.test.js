import test from 'node:test';
import assert from 'node:assert/strict';
import { DOWNLOAD_QUALITIES, downloadArtifactMime, downloadFormatArgs } from './download-format.js';

test('audio-only jobs request an MP3 and will publish only the finished audio file', () => {
  assert.ok(DOWNLOAD_QUALITIES.includes('audio'));
  assert.deepEqual(downloadFormatArgs('audio'), ['-f', 'bestaudio/best', '--extract-audio', '--audio-format', 'mp3']);
  assert.equal(downloadArtifactMime('download-fixture.mp3', 'download-fixture', 'audio'), 'audio/mpeg');
  assert.equal(downloadArtifactMime('download-fixture.webm', 'download-fixture', 'audio'), undefined);
  assert.equal(downloadArtifactMime('download-fixture.mp3.part', 'download-fixture', 'audio'), undefined);
  assert.equal(downloadArtifactMime('other-fixture.mp3', 'download-fixture', 'audio'), undefined);
});

test('video jobs retain their selector, container support, and MIME type', () => {
  assert.deepEqual(downloadFormatArgs('720p'), ['-f', 'bv*[height<=720]+ba/b[height<=720]/b', '--merge-output-format', 'mp4']);
  assert.equal(downloadArtifactMime('download-fixture.mp4', 'download-fixture', '720p'), 'video/mp4');
  assert.equal(downloadArtifactMime('download-fixture.webm', 'download-fixture', 'best'), 'video/webm');
  assert.equal(downloadArtifactMime('download-fixture.mp3', 'download-fixture', 'best'), undefined);
});
