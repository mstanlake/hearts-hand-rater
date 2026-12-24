import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { runTasks } from '../sim/pool.js';
import { LabelChunk, LabelRow } from '../sim/labels.js';

export async function labelsCommand(o: { hands: number; out: string; deals: number; candDeals: number; seed: number; playBot: string; heroBot: string; screenBot?: string; lo?: { bot: string; deals: number } }) {
  mkdirSync(dirname(o.out), { recursive: true });
  const out = createWriteStream(o.out, { flags: 'a' });
  const per = o.playBot.startsWith('ismcts') ? 2 : 20;
  const tasks: LabelChunk[] = [];
  for (let s = 0; s < o.hands; s += per) tasks.push({ kind: 'label', hands: Math.min(per, o.hands - s), seed: o.seed * 1_000_003 + s, startIndex: s,
    deals: o.deals, candDeals: o.candDeals, playBot: o.playBot, heroBot: o.heroBot, screenBot: o.screenBot, lo: o.lo });
  console.log(`Labelling ${o.hands} hands (${o.deals} deals per rating, hero ${o.heroBot}, others ${o.playBot}) -> ${o.out}`);
  const t0 = Date.now();
  await runTasks<LabelRow[]>(tasks, undefined, (rows, done) => {
    for (const r of rows) out.write(JSON.stringify(r) + '\n');
    if (done % Math.max(1, Math.round(1000 / per / 10)) === 0 || done === tasks.length) {
      const el = (Date.now() - t0) / 1000;
      console.log(`  ${done * per}/${o.hands} hands  ${el.toFixed(0)}s elapsed  ~${((el / done) * (tasks.length - done)).toFixed(0)}s left`);
    }
  });
  await new Promise<void>(r => out.end(r));
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
