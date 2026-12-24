/**
 * Rate one hand by simulation: deal the other 39 cards at random many times, run the pass
 * (yours fixed, the opponents' chosen by their bot, and if you've already received cards, the
 * passer's pass fixed to those), then play the hand out with the chosen bot in every seat.
 * You always sit in seat 0. Seats are symmetric, since whoever holds the 2♣ leads.
 */
import { makeBot } from '../bots/registry.js';
import { playHand } from './game.js';
import { loadRules, PassDirection, passSource, passTarget } from '../engine/rules.js';
import { Rng, newDeck } from '../engine/cards.js';

export interface RatingChunk {
  kind: 'rate';
  dealt: number[];
  direction: PassDirection;
  myPass: number[];          // [] on hold
  received: number[] | null; // known incoming cards, or null if not yet received
  deals: number;
  seed: number;
  playBot: string;
  heroBot?: string;          // bot for your seat (default: playBot)
  oppPassBot: string;
}

export interface Outcome { score: number; points: number; hearts: number; qs: boolean; ctrl: number }

export function runRatingChunk(t: RatingChunk): Outcome[] {
  const rules = loadRules();
  const rng = new Rng(t.seed);
  const play = makeBot(t.playBot);
  const passer = makeBot(t.oppPassBot);
  const hero = t.heroBot && t.heroBot !== t.playBot ? makeBot(t.heroBot) : play;
  const bots = [hero, play, play, play];
  const dir = t.direction;
  const src = passSource(0, dir);
  const received = t.received ?? [];
  const pool = newDeck().filter(c => !t.dealt.includes(c) && !received.includes(c));
  const out: Outcome[] = [];
  for (let i = 0; i < t.deals; i++) {
    const sh = rng.shuffle(pool.slice());
    const hands: number[][] = [t.dealt, [], [], []];
    let k = 0;
    for (let p = 1; p < 4; p++) {
      const fromRecv = dir !== 'hold' && t.received && p === src ? received : [];
      const n = 13 - fromRecv.length;
      hands[p] = [...fromRecv, ...sh.slice(k, k + n)];
      k += n;
    }
    const passes: (number[] | null)[] = [t.myPass, null, null, null];
    if (dir !== 'hold') {
      for (let p = 1; p < 4; p++) {
        if (t.received && p === src) passes[p] = received;
        else passes[p] = passer.choosePass({ seat: p, hand: [...hands[p]], direction: dir, rules, rng });
      }
    }
    const r = playHand(bots, rules, dir, rng, { hands, passes });
    const me = r.seats[0];
    out.push({ score: me.score, points: me.points, hearts: me.hearts, qs: me.tookQS,
      ctrl: r.controlTaker < 0 ? 0 : r.controlTaker === 0 ? 1 : -1 });
  }
  return out;
}

void passTarget;
