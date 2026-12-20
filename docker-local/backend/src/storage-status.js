import { cpus } from 'node:os';
import { statfs } from 'node:fs/promises';

export function cpuUsage(previous, current) {
  if (!previous || !current || previous.count !== current.count) return null;
  const elapsed = current.total - previous.total;
  const idle = current.idle - previous.idle;
  if (elapsed <= 0 || idle < 0 || idle > elapsed) return null;
  return Math.round(100 * (elapsed - idle) / elapsed);
}

function readCpu() {
  const cores = cpus();
  if (!cores.length) return null;
  let idle = 0;
  let total = 0;
  for (const { times } of cores) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { count: cores.length, idle, total };
}

export function createStorageMonitor(storagePath) {
  let previousCpu;
  let cached;
  let pending;
  let lastSample = -Infinity;

  return async function readStorageStatus() {
    if (pending) return pending;
    if (cached && performance.now() - lastSample < 2000) return cached;
    pending = (async () => {
      const cpu = readCpu();
      const cpu_percent = cpuUsage(previousCpu, cpu);
      previousCpu = cpu;
      const disk = await statfs(storagePath).catch(() => null);
      cached = {
        sampled_at: new Date().toISOString(),
        cpu_percent,
        disk_total_bytes: disk ? disk.blocks * disk.bsize : null,
        disk_available_bytes: disk ? disk.bavail * disk.bsize : null,
      };
      lastSample = performance.now();
      return cached;
    })();
    try {
      return await pending;
    } finally {
      pending = undefined;
    }
  };
}
