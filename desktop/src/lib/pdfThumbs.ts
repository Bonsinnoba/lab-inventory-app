// Pure helpers for lazy PDF card thumbnails: cache keys, a bounded FIFO
// concurrency limiter and a small in-memory data-URL cache. No DOM or pdfjs
// imports so the logic stays unit-testable.

export function pdfThumbKey(id: string, updatedAt?: string | null): string {
  return `${id}:${updatedAt || ''}`;
}

export function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Limiter needs a positive integer');
  let active = 0;
  const queue: Array<() => void> = [];
  const pump = () => {
    while (active < limit && queue.length) {
      active++;
      queue.shift()!();
    }
  };
  return task => new Promise((resolve, reject) => {
    queue.push(() => {
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => { active--; pump(); });
    });
    pump();
  });
}

export class ThumbnailCache {
  private entries = new Map<string, string>();
  constructor(private max = 120) {
    if (!Number.isInteger(max) || max < 1) throw new Error('Cache needs a positive integer');
  }
  get(key: string): string | undefined { return this.entries.get(key); }
  set(key: string, value: string): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value!);
  }
  get size(): number { return this.entries.size; }
}
