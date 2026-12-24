/**
 * Baseline bot: the simple rules most casual players use. It exists as the benchmark the strong bot must beat.
 *  - Pass: Q♠, A♠, K♠, then the highest hearts, then the highest cards.
 *  - Follow: the highest card that still loses; if it can't lose, the highest card when last, else the lowest.
 *  - Void: dump Q♠, then the highest heart, then the highest card.
 *  - Lead: the lowest legal card (avoiding spades while holding Q♠).
 */
import { Bot, PassRequest, SeatKnowledge } from './types.js';
import { GameState } from '../engine/state.js';
import { Rng, SPADES, HEARTS, QUEEN_SPADES, RANK_Q, suitOf, rankOf, card, highBit, lowBit } from '../engine/cards.js';

export class BaselineBot implements Bot {
  readonly name = 'baseline';

  choosePass(req: PassRequest): number[] {
    const score = (c: number) => {
      if (c === QUEEN_SPADES) return 1000;
      if (suitOf(c) === SPADES && rankOf(c) > RANK_Q) return 900 + rankOf(c);
      if (suitOf(c) === HEARTS) return 100 + rankOf(c) * 2;
      return rankOf(c) * 2;
    };
    return [...req.hand].sort((a, b) => score(b) - score(a)).slice(0, req.rules.passCount);
  }

  chooseCard(g: GameState, _k: SeatKnowledge, _rng: Rng): number {
    const legal = [0, 0, 0, 0];
    g.legalMasks(legal);
    const p = g.turn;
    if (g.trickCount === 0) {
      const holdQ = (g.hands[p * 4 + SPADES] >> RANK_Q) & 1;
      let best = -1, bestR = 99;
      for (let s = 0; s < 4; s++) {
        if (!legal[s]) continue;
        const r = lowBit(legal[s]) + (s === SPADES && holdQ ? 20 : 0) + (s === HEARTS ? 5 : 0);
        if (r < bestR) { bestR = r; best = card(s, lowBit(legal[s])); }
      }
      return best;
    }
    const ls = suitOf(g.trickCards[0]);
    if (legal[ls]) {
      const m = legal[ls];
      const win = g.currentWinningRank();
      const below = m & ((1 << win) - 1);
      if (below) return card(ls, highBit(below));
      return g.trickCount === 3 ? card(ls, highBit(m)) : card(ls, lowBit(m));
    }
    if ((legal[SPADES] >> RANK_Q) & 1) return QUEEN_SPADES;
    if (legal[HEARTS]) return card(HEARTS, highBit(legal[HEARTS]));
    let best = -1, bestR = -1;
    for (let s = 0; s < 4; s++) if (legal[s] && highBit(legal[s]) > bestR) { bestR = highBit(legal[s]); best = card(s, bestR); }
    return best;
  }
}
