import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { runTasks, defaultThreads } from '../sim/pool.js';
import { DatagenChunk, DataRow } from '../sim/datagen.js';

export async function datagenCommand(flags: { deals: number; out: string; playBot: string; passBot: string; explore: number; seed: number; threads?: number; chunk: number }) {
  mkdirSync(dirname(flags.out), { recursive: true });
  const out = createWriteStream(flags.out, { flags: 'a' });
  const tasks: DatagenChunk[] = [];
  for (let s = 0; s < flags.deals; s += flags.chunk) {
    tasks.push({ kind: 'datagen', deals: Math.min(flags.chunk, flags.deals - s), seed: flags.seed * 1_000_003 + s, startIndex: s,
      playBot: flags.playBot, passBot: flags.passBot, exploreRate: flags.explore });
  }
  const t0 = Date.now();
  let dealsDone = 0;
  const threads = flags.threads ?? defaultThreads();
  console.log(`Generating ${flags.deals} deals with ${flags.playBot} (passes: ${flags.passBot}) on ${threads} threads -> ${flags.out}`);
  await runTasks<DataRow[]>(tasks, threads, (rows, done) => {
    for (const r of rows) out.write(JSON.stringify(r) + '\n');
    dealsDone += rows.length / 4;
    if (done % 10 === 0 || done === tasks.length) {
      const el = (Date.now() - t0) / 1000;
      const eta = (el / dealsDone) * (flags.deals - dealsDone);
      console.log(`  ${dealsDone}/${flags.deals} deals  ${el.toFixed(0)}s elapsed  ~${eta.toFixed(0)}s left`);
    }
  });
  await new Promise<void>(r => out.end(r));
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
