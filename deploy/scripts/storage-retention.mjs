import { createReadStream } from 'node:fs';
import { lstat, opendir, readFile, realpath, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, join, resolve } from 'node:path';

const backupName = /^labos-postgres-\d{8}T\d{6}Z(?:-[a-zA-Z0-9]{6})?\.dump$/;
const incomingName = /^\d{13}-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-.+$/i;
const isHash = /^[a-f0-9]{64}$/i;

async function regularFile(path) {
  const info = await lstat(path).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  return info?.isFile() && info.nlink === 1 ? info : null;
}

function identity(info) {
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
}

async function verifiedArchive(root, entry) {
  const archive = join(root, entry.name);
  const sidecar = archive + '.sha256';
  const sidecarInfo = await regularFile(sidecar);
  if (!sidecarInfo || sidecarInfo.size > 4096) return null;
  const expected = (await readFile(sidecar,'utf8')).trim().split(/\s+/,1)[0];
  if (!isHash.test(expected)) return null;
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(archive)) hash.update(bytes);
  const after = await regularFile(archive);
  const sidecarAfter = await regularFile(sidecar);
  if (!after || !sidecarAfter || identity(after) !== entry.identity ||
      identity(sidecarAfter) !== identity(sidecarInfo) || hash.digest('hex') !== expected.toLowerCase()) return null;
  return { ...entry, sha256:expected.toLowerCase(), sidecar:identity(sidecarInfo) };
}

async function plan(mode, directory, days, keep) {
  const requested = resolve(directory);
  const before = await lstat(requested);
  if (!before.isDirectory() || before.isSymbolicLink()) throw Error('Choose a regular storage directory.');
  const originalRoot = await realpath(requested);
  const root = mode === 'incoming' ? join(originalRoot,'_incoming') : originalRoot;
  const directoryInfo = await lstat(root);
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink() || await realpath(root) !== root) {
    throw Error('The maintenance folder must be a dedicated directory without a symbolic link.');
  }
  if (mode === 'incoming' && basename(root) !== '_incoming') throw Error('Invalid incoming upload folder.');
  const cutoff = Date.now() - days * 86_400_000;
  const files = [];
  let scanned = 0;
  for await (const item of await opendir(root)) {
    if (++scanned > 10000) throw Error('The directory exceeded the 10,000 entry review limit.');
    if (!item.isFile() || !(mode === 'backup' ? backupName : incomingName).test(item.name)) continue;
    const info = await regularFile(join(root,item.name));
    if (info) files.push({ name:item.name, size:info.size, mtime:info.mtimeMs, identity:identity(info) });
  }
  files.sort((a,b) => b.mtime-a.mtime || b.name.localeCompare(a.name));
  if (mode === 'backup') {
    // Keep the newest archives by age and verify them before removing older ones.
    const retained = files.slice(0,keep);
    if (retained.length < keep) return { root, retained:[], eligible:[] };
    const verified = [];
    for (const entry of retained) {
      const archive = await verifiedArchive(root,entry);
      if (!archive) throw Error('A recent archive failed verification. Older backups were preserved.');
      verified.push(archive);
    }
    const eligible = [];
    for (const entry of files.slice(keep).filter(file => file.mtime < cutoff).slice(0,16)) {
      const archive = await verifiedArchive(root,entry);
      if (archive) eligible.push(archive);
    }
    return { root, retained:verified, eligible };
  }
  return { root, retained:[], eligible:files.filter(file => file.mtime < cutoff).slice(0,32) };
}

async function main(args) {
  const [mode, directory, age, ...flags] = args;
  const days = Number(age);
  const apply = flags.find(value => value.startsWith('--apply='));
  const keepArg = flags.find(value => value.startsWith('--keep='));
  const keep = keepArg ? Number(keepArg.slice(7)) : 2;
  if (!['backup','incoming'].includes(mode) || !directory || !Number.isSafeInteger(days) || days < 1 ||
      !Number.isSafeInteger(keep) || keep < 2 || keep > 10 ||
      flags.some(flag => !/^--(?:apply=[a-f0-9]{64}|keep=\d+|writers-stopped)$/.test(flag))) {
    throw Error('Usage: node storage-retention.mjs backup|incoming <backup folder or storage root> <days> [--keep=2] [--apply=<review>] [--writers-stopped]');
  }
  if (apply && mode === 'incoming' && !flags.includes('--writers-stopped')) {
    throw Error('Stop all API instances and confirm --writers-stopped before removing incoming scratch files.');
  }
  const review = await plan(mode,directory,days,keep);
  const token = createHash('sha256').update(JSON.stringify([mode,days,keep,review])).digest('hex');
  if (!apply) {
    console.log(JSON.stringify({ mode, files:review.eligible.map(({name,size})=>({name,size})), review:token },null,2));
    return;
  }
  if (apply.slice(8) !== token) throw Error('Candidates changed. Review again before applying.');
  for (const entry of [...review.retained,...review.eligible]) {
    const file = await regularFile(join(review.root,entry.name));
    const sidecar = mode === 'backup' ? await regularFile(join(review.root,entry.name+'.sha256')) : null;
    if (await realpath(review.root) !== review.root || !file || identity(file) !== entry.identity ||
        (entry.sidecar && (!sidecar || identity(sidecar) !== entry.sidecar))) {
      throw Error('A reviewed file changed. Review again.');
    }
  }
  for (const entry of review.eligible) {
    await unlink(join(review.root,entry.name));
    if (mode === 'backup') await unlink(join(review.root,entry.name+'.sha256'));
  }
  console.log(`Removed ${review.eligible.length} reviewed ${mode === 'backup' ? 'backup archives' : 'incoming scratch files'}.`);
}

try { await main(process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 1; }
