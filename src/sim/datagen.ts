/**
 * Training data: random deals played out fully by the strong bot, logging every seat's
 * dealt hand, pass, received cards and outcome.
 *
 * A small share of passes are random ("explore") so the after-pass scorer also learns what
 * unusual passes do. Explore rows are left out when fitting the dealt-hand scorer.
 */
import { makeBot } from '../bots/registry.js';
import { playHand } from './game.js';
import { loadRules } from '../engine/rules.js';
import { Rng, deal } from '../engine/cards.js';
import { directionForHand } from '../engine/pass.js';

export interface DataRow {
  dir: string;           // pass direction
  dealt: number[];
  passed: number[];
  received: number[];
  explore: boolean;      // this seat's pass was random
  points: number;        // raw points taken
  score: number;         // with the control rule
  hearts: number;
  qs: boolean;
  ctrl: number;          // 1 = this seat took control, -1 = an opponent did, 0 = none
  ctrlTo: number;        // if an opponent took control: 1 = the seat I passed to, 0 = another seat
}

export interface DatagenChunk { kind: 'datagen'; deals: number; seed: number; startIndex: number; playBot: string; passBot: string; exploreRate: number }

export function runDatagenChunk(t: DatagenChunk): DataRow[] {
  const rules = loadRules();
  const rng = new Rng(t.seed);
  const play = makeBot(t.playBot);
  const passer = makeBot(t.passBot);
  const bots = [play, play, play, play];
  const rows: DataRow[] = [];
  for (let i = 0; i < t.deals; i++) {
    const dir = directionForHand(t.startIndex + i, rules.passRotation);
    const hands = deal(rng);
    const explore = [0, 1, 2, 3].map(() => dir !== 'hold' && rng.next() < t.exploreRate);
    const passes = hands.map((h, p) => {
      if (dir === 'hold') return [];
      if (explore[p]) return rng.shuffle([...h]).slice(0, rules.passCount);
      return passer.choosePass({ seat: p, hand: [...h], direction: dir, rules, rng });
    });
    const r = playHand(bots, rules, dir, rng, { hands, passes });
    const target = (p: number) => (dir === 'left' ? (p + 1) % 4 : dir === 'right' ? (p + 3) % 4 : dir === 'across' ? (p + 2) % 4 : p);
    r.seats.forEach((s, p) => rows.push({
      dir, dealt: s.dealt, passed: s.passed, received: s.received, explore: explore[p],
      points: s.points, score: s.score, hearts: s.hearts, qs: s.tookQS,
      ctrl: r.controlTaker < 0 ? 0 : r.controlTaker === p ? 1 : -1,
      ctrlTo: r.controlTaker >= 0 && r.controlTaker !== p && r.controlTaker === target(p) ? 1 : 0,
    }));
  }
  return rows;
}
