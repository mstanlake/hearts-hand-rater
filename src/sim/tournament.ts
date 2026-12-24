/**
 * Head-to-head matches. Two bot types sit in alternating seats (A B A B), and every deal is played
 * twice with the seats swapped (duplicate format), so card luck cancels out.
 */
import { makeBot } from '../bots/registry.js';
import { playHand } from './game.js';
import { loadRules } from '../engine/rules.js';
import { Rng, deal } from '../engine/cards.js';
import { directionForHand } from '../engine/pass.js';

export interface TournamentChunk { botA: string; botB: string; deals: number; seed: number; startIndex: number }
export interface TournamentStats {
  hands: number;
  sumA: number; sumB: number; sumSqDiff: number;
  controlA: number; controlB: number;
  /** Control by the side that ended with all points, among hands where an A seat tried (took 13+ while others had 0)... kept simple: */
  sumDiffs: number[];
}

export function runTournamentChunk(t: TournamentChunk): TournamentStats {
  const rules = loadRules();
  const rng = new Rng(t.seed);
  const A = makeBot(t.botA), B = makeBot(t.botB);
  const st: TournamentStats = { hands: 0, sumA: 0, sumB: 0, sumSqDiff: 0, controlA: 0, controlB: 0, sumDiffs: [] };
  for (let i = 0; i < t.deals; i++) {
    const dir = directionForHand(t.startIndex + i, rules.passRotation);
    const hands = deal(rng);
    let dealDiff = 0;
    for (const swap of [false, true]) {
      const bots = swap ? [B, A, B, A] : [A, B, A, B];
      const r = playHand(bots, rules, dir, new Rng(rng.next() * 2 ** 32 >>> 0), { hands });
      let a = 0, b = 0;
      r.seats.forEach((s, p) => { if ((p % 2 === 0) !== swap) a += s.score; else b += s.score; });
      st.sumA += a / 2; st.sumB += b / 2; st.hands++;
      dealDiff += (a - b) / 2;
      if (r.controlTaker >= 0) { if ((r.controlTaker % 2 === 0) !== swap) st.controlA++; else st.controlB++; }
    }
    st.sumDiffs.push(dealDiff / 2);
  }
  return st;
}

export function mergeStats(all: TournamentStats[]) {
  const hands = all.reduce((s, x) => s + x.hands, 0);
  const diffs = all.flatMap(x => x.sumDiffs);
  const meanDiff = diffs.reduce((s, x) => s + x, 0) / diffs.length;
  const sd = Math.sqrt(diffs.reduce((s, x) => s + (x - meanDiff) ** 2, 0) / (diffs.length - 1));
  return {
    hands,
    avgA: all.reduce((s, x) => s + x.sumA, 0) / hands,
    avgB: all.reduce((s, x) => s + x.sumB, 0) / hands,
    diffPerHand: meanDiff,
    stdErr: sd / Math.sqrt(diffs.length),
    controlRateA: all.reduce((s, x) => s + x.controlA, 0) / (hands * 2),
    controlRateB: all.reduce((s, x) => s + x.controlB, 0) / (hands * 2),
  };
}
