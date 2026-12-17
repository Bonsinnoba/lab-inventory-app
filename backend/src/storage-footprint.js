import { lstat, opendir, realpath } from 'node:fs/promises';
import path from 'node:path';

// Only inspect the layouts LabOS owns. This is a bounded read, never a sweep.
export async function measureStorageFootprint(storageDir, backupDir) {
  const totals = {
    preview_bytes: null,
    temporary_upload_bytes: null,
    backup_archive_bytes: null,
    partial: false,
  };
  let remaining = 4000;
  const deadline = performance.now() + 2000;
  const inBudget = () => remaining > 0 && performance.now() < deadline;
  const missing = error => error?.code === 'ENOENT';

  async function* entries(directory, expectedRoot) {
    if (!inBudget()) { totals.partial = true; return; }
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) { totals.partial = true; return; }
    const canonical = await realpath(directory);
    const relative = path.relative(expectedRoot, canonical);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      totals.partial = true;
      return;
    }
    const dir = await opendir(canonical);
    for await (const entry of dir) {
      if (!inBudget()) { totals.partial = true; break; }
      remaining -= 1;
      yield entry;
    }
  }

  async function bytes(directory, root, matches = () => true) {
    let size = 0;
    try {
      for await (const entry of entries(directory, root)) {
        if (!entry.isFile() || !matches(entry.name)) continue;
        const file = await lstat(path.join(directory, entry.name)).catch(error => {
          if (!missing(error)) totals.partial = true;
          return null;
        });
        if (file?.isFile()) size += file.size;
      }
      return Number.isSafeInteger(size) ? size : null;
    } catch (error) {
      if (missing(error)) return 0;
      totals.partial = true;
      return null;
    }
  }

  try {
    const root = await realpath(storageDir);
    totals.temporary_upload_bytes = await bytes(path.join(root, '_incoming'), root);
    totals.preview_bytes = 0;
    for await (const entry of entries(root, root)) {
      if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/i.test(entry.name)) continue;
      // Reject symbolic resource roots before looking at their preview directory.
      const resource = path.join(root, entry.name);
      const info = await lstat(resource).catch(() => null);
      if (!info?.isDirectory() || info.isSymbolicLink()) { totals.partial = true; continue; }
      const measured = await bytes(path.join(resource, '.previews'), root);
      if (measured !== null) {
        totals.preview_bytes += measured;
        if (!Number.isSafeInteger(totals.preview_bytes)) { totals.preview_bytes = null; break; }
      }
    }
  } catch {
    totals.preview_bytes = null;
    totals.partial = true;
  }
  if (backupDir) {
    try {
      const root = await realpath(backupDir);
      totals.backup_archive_bytes = await bytes(root, root, name => /^labos-postgres-.*.dump(?:.sha256)?$/.test(name));
    } catch { totals.partial = true; }
  }
  return totals;
}
