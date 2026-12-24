/**
 * Sample hidden hands consistent with what one seat knows:
 * its own hand, every card played, each opponent's card count, inferred voids,
 * and the cards it passed (which the receiver still holds unless played).
 */
import { GameState } from '../engine/state.js';
import { Rng, suitOf, rankOf, FULL_SUIT, masksToCards } from '../engine/cards.js';
import { SeatKnowledge } from '../bots/types.js';

export class Determinizer {
  private unknown: number[] = [];
  private fixed: { c: number; q: number }[] = [];
  private need = [0, 0, 0, 0];

  constructor(private root: GameState, private seat: number, knowledge: SeatKnowledge) {
    const o = seat;
    const isKnown = new Set<number>();
    if (knowledge.passedTo !== o) {
      for (const c of knowledge.passedCards) {
        if (root.isUnplayed(c)) { this.fixed.push({ c, q: knowledge.passedTo }); isKnown.add(c); }
      }
    }
    for (let s = 0; s < 4; s++) {
      let m = FULL_SUIT & ~root.played[s] & ~root.hands[o * 4 + s];
      while (m) { const r = 31 - Math.clz32(m & -m); m &= m - 1; const c = s * 13 + r; if (!isKnown.has(c)) this.unknown.push(c); }
    }
    for (let q = 0; q < 4; q++) this.need[q] = q === o ? 0 : root.handSize(q);
  }

  /** Write a sampled world into `out` (a copy of root with opponents' hands replaced). */
  sample(rng: Rng, out: GameState): void {
    out.copyFrom(this.root);
    const o = this.seat;
    for (let tries = 0; tries < 60; tries++) {
      if (this.trySample(rng, out, o, tries < 50)) return;
    }
    throw new Error('Could not sample a consistent deal');
  }

  private trySample(rng: Rng, out: GameState, o: number, respectVoids: boolean): boolean {
    const cap = [this.need[0], this.need[1], this.need[2], this.need[3]];
    for (let q = 0; q < 4; q++) if (q !== o) { out.hands[q * 4] = out.hands[q * 4 + 1] = out.hands[q * 4 + 2] = out.hands[q * 4 + 3] = 0; }
    for (const { c, q } of this.fixed) { out.hands[q * 4 + suitOf(c)] |= 1 << rankOf(c); cap[q]--; }
    const cards = rng.shuffle(this.unknown.slice());
    // Place the most constrained cards first: cards whose suit few players can hold.
    const voids = this.root.voids;
    const elig = (s: number) => { let n = 0; for (let q = 0; q < 4; q++) if (q !== o && !((voids[q] >> s) & 1)) n++; return n; };
    const e = [elig(0), elig(1), elig(2), elig(3)];
    if (respectVoids) cards.sort((a, b) => e[suitOf(a)] - e[suitOf(b)]);
    for (const c of cards) {
      const s = suitOf(c);
      let total = 0;
      for (let q = 0; q < 4; q++) if (q !== o && cap[q] > 0 && (!respectVoids || !((voids[q] >> s) & 1))) total += cap[q];
      if (total === 0) return false;
      let x = rng.int(total), pick = -1;
      for (let q = 0; q < 4; q++) {
        if (q === o || cap[q] <= 0 || (respectVoids && ((voids[q] >> s) & 1))) continue;
        x -= cap[q];
        if (x < 0) { pick = q; break; }
      }
      out.hands[pick * 4 + s] |= 1 << rankOf(c);
      cap[pick]--;
    }
    return true;
  }
}

export function handsOf(g: GameState): number[][] { return [0, 1, 2, 3].map(p => masksToCards(g.hands, p * 4)); }
