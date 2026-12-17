import { statfs } from 'node:fs/promises';
import { STORAGE_DIR } from './storage.js';

export const SERVER_STORAGE_RESERVE_BYTES = 512 * 1024 ** 2;

export function createStoragePressure(path, { read = statfs, reserve = SERVER_STORAGE_RESERVE_BYTES } = {}) {
  let result;
  let sampledAt = -Infinity;
  let pending;

  return async function storagePressure() {
    if (pending) return pending;
    if (performance.now() - sampledAt < 5000) return result;
    pending = Promise.resolve().then(() => read(path)).then(disk => {
      if (!disk || !Number.isFinite(disk.bavail * disk.bsize)) return 'unknown';
      return disk.bavail * disk.bsize < reserve ? 'low' : 'normal';
    }).catch(() => 'unknown').then(value => {
      result = value;
      return result;
    }).finally(() => {
      sampledAt = performance.now();
      pending = undefined;
    });
    return pending;
  };
}

export const readServerStoragePressure = createStoragePressure(STORAGE_DIR);
