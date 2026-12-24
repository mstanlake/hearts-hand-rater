/** Compare live-simulation settings against a saved truth set (from `eval`): accuracy vs time. */
import { readFileSync } from 'node:fs';
import { WorkerPool } from '../sim/pool.js';
import { LiveRater, LiveConfig } from '../sim/live.js';

export async function compareLiveCommand(file: string, configs: LiveConfig[]) {
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  const cases = saved.cases as any[];
  const pool = new WorkerPool();
  console.log(`Truth: ${saved.options.bot}, ${saved.options.deals} deals per case, ${cases.length} cases. Mean truth SE ${(cases.reduce((s, c) => s + c.simSE, 0) / cases.length).toFixed(2)}\n`);
  console.log('config                                              deals  avg error  within ±1  within ±2   bias   control err  s/rating');
  try {
    for (const cfg of configs) {
      const live = new LiveRater(pool, cfg);
      const t0 = Date.now();
      const errs: number[] = [], cerr: number[] = [];
      for (let i = 0; i < cases.length; i++) {
        const c = cases[i];
        const r = await live.rate(c.dealt, c.dir, c.pass ?? [], c.received, 900 + i);
        errs.push(r.expectedPoints - c.sim);
        cerr.push(Math.abs(r.controlOdds - c.ctrlSim));
      }
      const secs = (Date.now() - t0) / 1000 / cases.length;
      const mae = errs.reduce((s, v) => s + Math.abs(v), 0) / errs.length;
      const name = `hero ${cfg.heroBot}, others ${cfg.playBot}`;
      console.log(`${name.padEnd(50)} ${String(cfg.deals).padStart(6)}  ${mae.toFixed(2).padStart(9)}  ${(100 * errs.filter(e => Math.abs(e) <= 1).length / errs.length).toFixed(0).padStart(8)}%  ${(100 * errs.filter(e => Math.abs(e) <= 2).length / errs.length).toFixed(0).padStart(8)}%  ${(errs.reduce((s, v) => s + v, 0) / errs.length).toFixed(2).padStart(5)}   ${(100 * cerr.reduce((s, v) => s + v, 0) / cerr.length).toFixed(2).padStart(9)}%  ${secs.toFixed(2).padStart(8)}`);
    }
  } finally { await pool.close(); }
}
