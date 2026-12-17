import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { measureStorageFootprint } from './storage-footprint.js';
import { createStoragePressure } from './storage-pressure.js';

test('footprint counts only known folders and backup archives', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'labos-footprint-test-'));
  const incoming = path.join(root, '_incoming');
  const resource = path.join(root, '00000000-0000-4000-8000-000000000123');
  const previews = path.join(resource, '.previews');
  const backup = path.join(root, 'backups');
  const dirs = [incoming, resource, previews, backup];
  const files = [
    [path.join(incoming, 'upload'), 7],
    [path.join(previews, 'poster.jpg'), 12],
    [path.join(resource, 'original.pdf'), 100],
    [path.join(backup, 'labos-postgres-test.dump'), 23],
    [path.join(backup, 'foreign.txt'), 200],
  ];
  try {
    for (const dir of dirs) await mkdir(dir);
    for (const [file, size] of files) await writeFile(file, Buffer.alloc(size));
    const totals = await measureStorageFootprint(root, backup);
    assert.deepEqual(totals, { preview_bytes:12, temporary_upload_bytes:7, backup_archive_bytes:23, partial:false });
    assert.equal((await measureStorageFootprint(root)).backup_archive_bytes, null);
  } finally {
    for (const [file] of files) await unlink(file).catch(() => {});
    for (const dir of dirs.reverse()) await rmdir(dir).catch(() => {});
    await rmdir(root);
  }
});

test('storage pressure uses caller-available blocks and shares concurrent reads', async () => {
  let reads = 0;
  const low = createStoragePressure('unused', { reserve:500, read: async () => {
    reads += 1;
    return { blocks:1000, bavail:49, bsize:10 };
  } });
  assert.deepEqual(await Promise.all([low(), low()]), ['low','low']);
  assert.equal(reads, 1);
  const normal = createStoragePressure('unused',{ reserve:500, read: async () => ({bavail:50,bsize:10}) });
  assert.equal(await normal(), 'normal');
  const unavailable = createStoragePressure('unused',{ read: async () => { throw Error('test fixture'); } });
  assert.equal(await unavailable(), 'unknown');
});
