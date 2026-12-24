/**
 * Accuracy check: rate fresh random hands (never in the training data) with the formula and model,
 * then compare against full simulations of each exact hand with the strong bot.
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { Rng, deal } from '../engine/cards.js';
import { loadRules, PassDirection } from '../engine/rules.js';
import { directionForHand } from '../engine/pass.js';
import { loadModel } from '../scoring/model-file.js';
import { dealtContext, passedContext, receivedContext, simulateIncoming } from '../scoring/rater.js';
import { rateFast, FastRating } from '../scoring/model.js';
import { simulatePass } from '../bots/ismcts.js';
import { groupStylePass } from '../bots/heuristic.js';
import { runTasks } from '../sim/pool.js';
import { Outcome, RatingChunk } from '../sim/rate-sim.js';
import { summarize, SimRating } from '../sim/rate.js';

interface Case { hand: number; stage: string; dir: PassDirection; fast: FastRating; deep?: SimRating; quick?: SimRating; req: Omit<RatingChunk, 'deals' | 'seed' | 'playBot' | 'oppPassBot' | 'kind'> }

/** Re-score saved eval cases with a (new) model, reusing the saved simulation results. */
export function rescoreCommand(file: string, modelPath?: string) {
  const model = loadModel(modelPath);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  console.log(`Re-scoring ${saved.cases.length} cases from ${file} (sims by ${saved.options.bot}, ${saved.options.deals} deals) with model ${model.version}\n`);
  console.log('stage      n     model MAE  within ±1  bias formula MAE  within ±1  blend MAE  quick-sim MAE  sim SE');
  for (const stage of ['dealt', 'passed', 'received', 'hold', 'all']) {
    const cs = saved.cases.filter((c: any) => stage === 'all' || c.stage === stage);
    if (!cs.length) continue;
    const fr = cs.map((c: any) => {
      const ctx = c.stage === 'hold' ? receivedContext(c.dealt, [], [], 'hold') : c.stage === 'dealt' ? dealtContext(c.dealt, c.dir)
        : c.stage === 'passed' ? passedContext(c.dealt, c.pass, c.dir) : receivedContext(c.dealt, c.pass, c.received, c.dir);
      return rateFast(model, ctx);
    });
    const fe = cs.map((c: any, i: number) => fr[i].expectedPoints - c.sim), me = cs.map((c: any, i: number) => fr[i].formulaPoints - c.sim);
    const be = cs.map((c: any, i: number) => (fr[i].expectedPoints + fr[i].formulaPoints) / 2 - c.sim), qe = cs.map((c: any) => c.quick - c.sim);
    const mae = (e: number[]) => e.reduce((s, v) => s + Math.abs(v), 0) / e.length;
    const within = (e: number[]) => e.filter(v => Math.abs(v) <= 1).length / e.length;
    const se = Math.sqrt(cs.reduce((s: number, c: any) => s + c.simSE ** 2, 0) / cs.length);
    console.log(`${stage.padEnd(9)}${String(cs.length).padStart(4)}   ${mae(fe).toFixed(2).padStart(9)}  ${(within(fe) * 100).toFixed(0).padStart(7)}%  ${(fe.reduce((s: number, v: number) => s + v, 0) / fe.length).toFixed(2).padStart(5)}   ${mae(me).toFixed(2).padStart(9)}  ${(within(me) * 100).toFixed(0).padStart(7)}%  ${mae(be).toFixed(2).padStart(9)}  ${mae(qe).toFixed(2).padStart(13)}  ${se.toFixed(2).padStart(6)}`);
  }
}

export async function evalCommand(o: { hands: number; deals: number; quickDeals: number; seed: number; bot: string; out: string; modelPath?: string }) {
  const rules = loadRules();
  const model = loadModel(o.modelPath);
  const rng = new Rng(o.seed);
  const cases: Case[] = [];
  for (let h = 0; h < o.hands; h++) {
    const dir = directionForHand(h, rules.passRotation);
    const dealt = deal(rng)[0];
    if (dir === 'hold') {
      cases.push({ hand: h, stage: 'hold', dir, fast: rateFast(model, receivedContext(dealt, [], [], 'hold')), req: { dealt, direction: dir, myPass: [], received: null } });
      continue;
    }
    const botPass = simulatePass(dealt, 0, dir, rules, rng).best;
    // Your pass in house style; incoming cards from a house-style passer, as at the table.
    const safest = groupStylePass(dealt);
    const incoming = simulateIncoming(dealt, dir, rules, rng, 'quick').cards;
    cases.push({ hand: h, stage: 'dealt', dir, fast: rateFast(model, dealtContext(dealt, dir)), req: { dealt, direction: dir, myPass: botPass, received: null } });
    cases.push({ hand: h, stage: 'passed', dir, fast: rateFast(model, passedContext(dealt, safest, dir)), req: { dealt, direction: dir, myPass: safest, received: null } });
    cases.push({ hand: h, stage: 'received', dir, fast: rateFast(model, receivedContext(dealt, safest, incoming, dir)), req: { dealt, direction: dir, myPass: safest, received: incoming } });
  }
  const chunk = 25;
  const tasks: (RatingChunk & { ci: number; deep: boolean })[] = [];
  cases.forEach((cs, ci) => {
    for (let s = 0; s < o.deals; s += chunk) tasks.push({ kind: 'rate', ...cs.req, deals: Math.min(chunk, o.deals - s), seed: rng.int(1e9), playBot: o.bot, oppPassBot: 'smart', ci, deep: true });
    tasks.push({ kind: 'rate', ...cs.req, deals: o.quickDeals, seed: rng.int(1e9), playBot: 'smart', oppPassBot: 'smart', ci, deep: false });
  });
  console.log(`Evaluating ${cases.length} hand/stage cases: ${o.deals} deals each with ${o.bot} (opponents pass house style), plus ${o.quickDeals} quick deals (${tasks.length} tasks)`);
  const t0 = Date.now();
  const results = await runTasks<Outcome[]>(tasks, undefined, (_r, done) => {
    if (done % 100 === 0) { const el = (Date.now() - t0) / 1000; console.log(`  ${done}/${tasks.length} tasks, ${el.toFixed(0)}s elapsed, ~${((el / done) * (tasks.length - done)).toFixed(0)}s left`); }
  });
  const deepOut: Outcome[][] = cases.map(() => []), quickOut: Outcome[][] = cases.map(() => []);
  tasks.forEach((t, i) => (t.deep ? deepOut : quickOut)[t.ci].push(...results[i]));
  cases.forEach((cs, i) => { cs.deep = summarize(deepOut[i]); cs.quick = summarize(quickOut[i]); });

  const report: Record<string, any> = {};
  console.log(`\nResults (truth = ${o.bot} simulation of each exact hand, ${o.deals} deals)\n`);
  console.log('stage      n     model MAE  within ±1  bias formula MAE  within ±1  quick-sim MAE  sim noise (SE)  noise-corrected model RMSE');
  for (const stage of ['dealt', 'passed', 'received', 'hold', 'all']) {
    const cs = cases.filter(c => stage === 'all' || c.stage === stage);
    if (!cs.length) continue;
    const err = (f: (c: Case) => number) => cs.map(c => f(c) - c.deep!.expectedPoints);
    const fe = err(c => c.fast.expectedPoints), me = err(c => c.fast.formulaPoints), qe = err(c => c.quick!.expectedPoints);
    const mae = (e: number[]) => e.reduce((s, v) => s + Math.abs(v), 0) / e.length;
    const within = (e: number[]) => e.filter(v => Math.abs(v) <= 1).length / e.length;
    const noise = Math.sqrt(cs.reduce((s, c) => s + c.deep!.stdErr ** 2, 0) / cs.length);
    const rmse = Math.sqrt(fe.reduce((s, v) => s + v * v, 0) / fe.length);
    const corrected = Math.sqrt(Math.max(0, rmse ** 2 - noise ** 2));
    const row = {
      n: cs.length, modelMAE: mae(fe), modelWithin1: within(fe), bias: fe.reduce((s, v) => s + v, 0) / fe.length,
      formulaMAE: mae(me), formulaWithin1: within(me), quickMAE: mae(qe), simSE: noise, modelRMSE: rmse, modelRMSECorrected: corrected,
      ctrlPred: cs.reduce((s, c) => s + c.fast.controlOdds, 0) / cs.length, ctrlSim: cs.reduce((s, c) => s + c.deep!.controlOdds, 0) / cs.length,
      expPred: cs.reduce((s, c) => s + c.fast.exposure, 0) / cs.length, expSim: cs.reduce((s, c) => s + c.deep!.exposure, 0) / cs.length,
      qsPred: cs.reduce((s, c) => s + c.fast.qsRisk, 0) / cs.length, qsSim: cs.reduce((s, c) => s + c.deep!.qsRisk, 0) / cs.length,
    };
    report[stage] = row;
    console.log(`${stage.padEnd(9)}${String(row.n).padStart(4)}   ${row.modelMAE.toFixed(2).padStart(9)}  ${(row.modelWithin1 * 100).toFixed(0).padStart(7)}%  ${row.bias.toFixed(2).padStart(5)}   ${row.formulaMAE.toFixed(2).padStart(9)}  ${(row.formulaWithin1 * 100).toFixed(0).padStart(7)}%  ${row.quickMAE.toFixed(2).padStart(13)}  ${row.simSE.toFixed(2).padStart(14)}  ${row.modelRMSECorrected.toFixed(2).padStart(10)}`);
  }
  const a = report.all;
  console.log(`\nAverage control odds: predicted ${(a.ctrlPred * 100).toFixed(1)}% vs simulated ${(a.ctrlSim * 100).toFixed(1)}%`);
  console.log(`Average exposure:     predicted ${(a.expPred * 100).toFixed(1)}% vs simulated ${(a.expSim * 100).toFixed(1)}%`);
  console.log(`Average Q♠ risk:      predicted ${(a.qsPred * 100).toFixed(1)}% vs simulated ${(a.qsSim * 100).toFixed(1)}%`);
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  mkdirSync('data/eval', { recursive: true });
  writeFileSync(o.out, JSON.stringify({ model: model.version, options: o, summary: report,
    cases: cases.map(c => ({ hand: c.hand, stage: c.stage, dir: c.dir, dealt: c.req.dealt, pass: c.req.myPass, received: c.req.received,
      model: c.fast.expectedPoints, formula: c.fast.formulaPoints, sim: c.deep!.expectedPoints, simSE: c.deep!.stdErr, quick: c.quick!.expectedPoints,
      ctrlPred: c.fast.controlOdds, ctrlSim: c.deep!.controlOdds })) }, null, 1));
  console.log(`Wrote ${o.out}`);
}
