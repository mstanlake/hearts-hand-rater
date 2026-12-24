/** Web Workers that run the simulations in parallel, the browser twin of the CLI's worker-thread pool (src/sim/pool.ts). */
import type { TaskPool } from '../../../src/sim/live';
import type { RatingChunk } from '../../../src/sim/rate-sim';
// "inline" builds the worker into the page itself, so the whole app stays one file.
import SimWorker from './worker?worker&inline';

/** One worker per spare core, leaving one for the page. Phones typically get 3 to 7. */
export function workerCount(): number {
  const cores = navigator.hardwareConcurrency || 4;
  return Math.min(12, Math.max(2, cores - 1));
}

export class BrowserPool implements TaskPool {
  private workers: Worker[];
  constructor(readonly size = workerCount()) {
    this.workers = Array.from({ length: size }, () => new SimWorker());
  }

  run<T>(tasks: RatingChunk[], onResult?: (r: T, done: number) => void): Promise<T[]> {
    const results: T[] = new Array(tasks.length);
    let next = 0, done = 0;
    const active = this.workers.slice(0, Math.min(this.size, tasks.length));
    return Promise.all(active.map(w => new Promise<void>((resolve, reject) => {
      const finish = (err?: Error) => { w.onmessage = null; w.onerror = null; err ? reject(err) : resolve(); };
      const feed = () => {
        if (next >= tasks.length) { finish(); return; }
        const id = next++;
        w.postMessage({ id, task: tasks[id] });
      };
      w.onmessage = (e: MessageEvent<{ id: number; result?: T; error?: string }>) => {
        if (e.data.error) { finish(new Error(e.data.error)); return; }
        results[e.data.id] = e.data.result as T;
        done++;
        onResult?.(e.data.result as T, done);
        feed();
      };
      w.onerror = e => { e.preventDefault(); finish(new Error(e.message || 'A simulation worker failed')); };
      feed();
    }))).then(() => results);
  }
}
