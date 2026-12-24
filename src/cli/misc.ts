import { runTasks } from '../sim/pool.js';
import { mergeStats, TournamentChunk } from '../sim/tournament.js';
import { loadModel } from '../scoring/model-file.js';
import { formulaLines } from '../scoring/model.js';
import { c } from './display.js';
import { Rng, deal, handToString } from '../engine/cards.js';
import { loadRules } from '../engine/rules.js';
import { directionForHand } from '../engine/pass.js';
import { rateFast } from '../scoring/model.js';
import { dealtContext, receivedContext, recommendPasses, simulateIncoming, passedContext } from '../scoring/rater.js';

export async function tournamentCommand(o: { a: string; b: string; deals: number; seed: number }) {
  const chunk = o.a.startsWith('ismcts') || o.b.startsWith('ismcts') ? 10 : 500;
  const tasks: (TournamentChunk & { kind: string })[] = [];
  for (let s = 0; s < o.deals; s += chunk) tasks.push({ kind: 'tournament', botA: o.a, botB: o.b, deals: Math.min(chunk, o.deals - s), seed: o.seed * 7777 + s, startIndex: s });
  console.log(`${o.a} vs ${o.b}: ${o.deals} deals, each played twice with seats swapped (${o.deals * 2} hands)`);
  const t0 = Date.now();
  const r = mergeStats(await runTasks(tasks, undefined, (_x, done) => { if (done % 20 === 0) process.stdout.write(`  ${done}/${tasks.length} chunks\r`); }));
  console.log(`\n  ${o.a.padEnd(14)} ${r.avgA.toFixed(2)} points per hand   control taken in ${(r.controlRateA * 100).toFixed(1)}% of its hands`);
  console.log(`  ${o.b.padEnd(14)} ${r.avgB.toFixed(2)} points per hand   control taken in ${(r.controlRateB * 100).toFixed(1)}% of its hands`);
  const z = r.diffPerHand / r.stdErr;
  console.log(`  difference     ${r.diffPerHand.toFixed(2)} ± ${(1.96 * r.stdErr).toFixed(2)} points per hand (95%), z = ${z.toFixed(1)}  [${((Date.now() - t0) / 1000).toFixed(0)}s]`);
}

export function formulaCommand(modelPath?: string) {
  const m = loadModel(modelPath);
  console.log(c.dim(`Model ${m.version}: fitted to simulation results for ${m.source.hands.toLocaleString()} hands${m.source.correction ? `, corrected to ${m.source.correction.bot} on ${m.source.correction.hands.toLocaleString()}` : ''}`));
  for (const [stage, title] of [['dealt', 'AS DEALT (before passing)'], ['passed', 'AFTER YOUR PASS (10 cards kept)'], ['received', 'AFTER RECEIVING (also used for hold rounds)']] as const) {
    const sm = m.stages[stage];
    console.log(`\n${c.bold(title)}  expected points =`);
    formulaLines(sm).forEach(l => console.log(l));
    if (sm.test.modelMAE !== undefined) console.log(c.dim(`  held-out avg error vs the live search simulation: model ${sm.test.modelMAE}, this formula ${sm.test.formulaMAE} (label noise SE ${sm.test.searchSE})`));
    else console.log(c.dim(`  held-out avg error vs quick-bot labels: model ${sm.test.quickModelMAE}`));
  }
}

/** Rate many random hands quickly and print one line each (safest pass, simulated incoming). */
export function batchCommand(o: { hands: number; seed: number; modelPath?: string }) {
  const rules = loadRules();
  const m = loadModel(o.modelPath);
  const rng = new Rng(o.seed);
  const t0 = Date.now();
  console.log(c.bold('  #  dir     dealt  →  passed  →  received   ctrl  expo   hand'));
  const all: number[] = [];
  for (let h = 0; h < o.hands; h++) {
    const dir = directionForHand(h, rules.passRotation);
    const dealt = deal(rng)[0];
    if (dir === 'hold') {
      const r = rateFast(m, receivedContext(dealt, [], [], 'hold'));
      all.push(r.expectedPoints);
      console.log(`${String(h + 1).padStart(3)}  ${dir.padEnd(6)}  ${r.expectedPoints.toFixed(1).padStart(5)}                         ${(r.controlOdds * 100).toFixed(0).padStart(3)}%  ${(r.exposure * 100).toFixed(0).padStart(3)}%   ${handToString(dealt)}`);
      continue;
    }
    const before = rateFast(m, dealtContext(dealt, dir));
    const pass = recommendPasses(m, dealt, dir, rules).safest.cards;
    const after = rateFast(m, passedContext(dealt, pass, dir));
    const inc = simulateIncoming(dealt, dir, rules, rng, 'quick').cards;
    const recv = rateFast(m, receivedContext(dealt, pass, inc, dir));
    all.push(before.expectedPoints);
    console.log(`${String(h + 1).padStart(3)}  ${dir.padEnd(6)}  ${before.expectedPoints.toFixed(1).padStart(5)}  →  ${after.expectedPoints.toFixed(1).padStart(5)}  →  ${recv.expectedPoints.toFixed(1).padStart(5)}     ${(recv.controlOdds * 100).toFixed(0).padStart(3)}%  ${(recv.exposure * 100).toFixed(0).padStart(3)}%   ${handToString(dealt)}`);
  }
  console.log(c.dim(`\n  ${o.hands} hands in ${Date.now() - t0} ms. Mean dealt expected points ${(all.reduce((s, v) => s + v, 0) / all.length).toFixed(2)}`));
}
