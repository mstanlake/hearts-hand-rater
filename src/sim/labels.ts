/**
 * Training labels for the fast model: for random hands, the live simulation's averaged result at each stage
 * (instead of one noisy played-out outcome). Runs inside a worker; each task labels a batch of hands.
 */
import { Rng, deal } from '../engine/cards.js';
import { loadRules, PassDirection } from '../engine/rules.js';
import { directionForHand, combinations } from '../engine/pass.js';
import { runRatingChunk } from './rate-sim.js';
import { summarize, SimRating } from './summary.js';
import { groupStylePass, plainPass, rankPassCandidates } from '../bots/heuristic.js';
import { simulateIncoming } from '../scoring/rater.js';

export interface LabelRow {
  stage: 'dealt' | 'passed' | 'received';
  dir: PassDirection;
  dealt: number[];
  pass: number[];
  received: number[] | null;
  ep: number; se: number; p10: number; p90: number;
  qs: number; hearts: number; ctrl: number; exp: number; mean: number;
  /** Same context rated by the cheaper bot (correction-layer rows only). */
  lo?: { ep: number; qs: number; ctrl: number; exp: number; p10: number; p90: number };
}

export interface LabelChunk {
  kind: 'label'; hands: number; seed: number; startIndex: number; deals: number; candDeals: number; playBot: string; heroBot: string;
  screenBot?: string;                  // bot used to pick the "as dealt" pass among candidates (default: playBot)
  lo?: { bot: string; deals: number }; // also rate every row with this cheaper bot
}

export function runLabelChunk(t: LabelChunk): LabelRow[] {
  const rules = loadRules();
  const rng = new Rng(t.seed);
  const out: LabelRow[] = [];
  const simWith = (bot: string, hero: string, dealt: number[], dir: PassDirection, pass: number[], received: number[] | null, deals: number, seed: number): SimRating =>
    summarize(runRatingChunk({ kind: 'rate', dealt, direction: dir, myPass: pass, received, deals, seed, playBot: bot, heroBot: hero, oppPassBot: 'smart' }));
  const sim = (dealt: number[], dir: PassDirection, pass: number[], received: number[] | null, deals: number, seed: number) =>
    simWith(t.playBot, t.heroBot, dealt, dir, pass, received, deals, seed);
  const screen = t.screenBot ?? t.playBot;
  const row = (stage: LabelRow['stage'], dir: PassDirection, dealt: number[], pass: number[], received: number[] | null, r: SimRating): LabelRow => {
    const out: LabelRow = {
      stage, dir, dealt, pass, received, ep: r.expectedPoints, se: r.stdErr, p10: r.range[0], p90: r.range[1],
      qs: r.qsRisk, hearts: r.expectedHearts, ctrl: r.controlOdds, exp: r.exposure, mean: r.meanScore,
    };
    if (t.lo) {
      const l = simWith(t.lo.bot, t.lo.bot, dealt, dir, pass, received, t.lo.deals, rng.int(1e9));
      out.lo = { ep: l.expectedPoints, qs: l.qsRisk, ctrl: l.controlOdds, exp: l.exposure, p10: l.range[0], p90: l.range[1] };
    }
    return out;
  };
  for (let h = 0; h < t.hands; h++) {
    const dir = directionForHand(t.startIndex + h, rules.passRotation);
    const dealt = deal(rng)[0];
    if (dir === 'hold') { out.push(row('received', dir, dealt, [], null, sim(dealt, dir, [], null, t.deals, rng.int(1e9)))); continue; }
    // As dealt = after the safest of a handful of strong candidates (same deals for each), re-rated on fresh deals.
    const cands = rankPassCandidates(dealt, 3, 6, 2, 2);
    const seed = rng.int(1e9);
    let best = cands[0], bestEp = Infinity;
    for (const c of cands) { const r = simWith(screen, screen, dealt, dir, c, null, t.candDeals, seed); if (r.expectedPoints < bestEp) { bestEp = r.expectedPoints; best = c; } }
    out.push(row('dealt', dir, dealt, best, null, sim(dealt, dir, best, null, t.deals, rng.int(1e9))));
    // After your pass: a spread of passes (strong, house style, plain, and random) so the model sees them all.
    const all = combinations(dealt, 3);
    const passes = [best, groupStylePass(dealt), plainPass(dealt), all[rng.int(all.length)]];
    const pass = passes[rng.int(passes.length)];
    out.push(row('passed', dir, dealt, pass, null, sim(dealt, dir, pass, null, t.deals, rng.int(1e9))));
    // After receiving: incoming from a house-style passer.
    const incoming = simulateIncoming(dealt, dir, rules, rng, 'quick').cards;
    out.push(row('received', dir, dealt, pass, incoming, sim(dealt, dir, pass, incoming, t.deals, rng.int(1e9))));
  }
  return out;
}
