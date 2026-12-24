/** Run tasks across worker threads. Each task is a plain JSON message handled by worker.ts. */
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const workerPath = join(dirname(fileURLToPath(import.meta.url)), 'worker.js');

export function defaultThreads(): number { return Math.max(1, availableParallelism() - 1); }

/** A pool of worker threads that stays up between batches (the live rater reuses it for every rating). */
export class WorkerPool {
  private workers: Worker[];
  constructor(readonly size = defaultThreads()) {
    this.workers = Array.from({ length: size }, () => new Worker(workerPath));
  }

  async run<T>(tasks: any[], onResult?: (r: T, done: number) => void): Promise<T[]> {
    const results: T[] = new Array(tasks.length);
    let next = 0, done = 0;
    const active = this.workers.slice(0, Math.min(this.size, tasks.length));
    await Promise.all(active.map(w => new Promise<void>((resolve, reject) => {
      const onMessage = (m: { id: number; result?: any; error?: string }) => {
        if (m.error) { cleanup(); reject(new Error(m.error)); return; }
        results[m.id] = m.result;
        done++;
        onResult?.(m.result, done);
        feed();
      };
      const onError = (e: Error) => { cleanup(); reject(e); };
      const cleanup = () => { w.off('message', onMessage); w.off('error', onError); };
      const feed = () => {
        if (next >= tasks.length) { cleanup(); resolve(); return; }
        const id = next++;
        w.postMessage({ id, task: tasks[id] });
      };
      w.on('message', onMessage);
      w.on('error', onError);
      feed();
    })));
    return results;
  }

  async close(): Promise<void> { await Promise.all(this.workers.map(w => w.terminate())); }
}

/** One-off batch on a temporary pool. */
export async function runTasks<T>(tasks: any[], threads = defaultThreads(), onResult?: (r: T, done: number) => void): Promise<T[]> {
  const pool = new WorkerPool(Math.max(1, Math.min(threads, tasks.length)));
  try { return await pool.run<T>(tasks, onResult); } finally { await pool.close(); }
}
