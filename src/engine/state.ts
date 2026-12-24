import {
  CLUBS, DIAMONDS, SPADES, HEARTS, QUEEN_SPADES, RANK_Q,
  suitOf, rankOf, highBit, popcount, cardsToMasks, masksToCards,
} from './cards.js';
import { Rules, totalPoints } from './rules.js';

/**
 * Play-phase state of one hand of Hearts (after passing).
 * Hands are per-suit 13-bit masks: hands[p*4 + suit].
 * All rule checks go through legalMoves(), which reads the Rules config.
 */
export class GameState {
  hands = new Int32Array(16);
  played = new Int32Array(4);       // cards played so far, per suit (incl. current trick)
  points = new Int32Array(4);       // raw points taken
  hearts = new Int32Array(4);       // hearts taken
  voids = new Int32Array(4);        // public inference: suits each player is known to be out of
  trickCards = new Int32Array(4);   // in play order
  trickCount = 0;
  leader = 0;
  turn = 0;
  trickNum = 0;
  heartsBroken = false;
  qsTaker = -1;
  lastTrickWinner = -1;

  constructor(public rules: Rules) {}

  static fromHands(rules: Rules, hands: number[][]): GameState {
    const g = new GameState(rules);
    for (let p = 0; p < 4; p++) {
      const m = cardsToMasks(hands[p]);
      for (let s = 0; s < 4; s++) g.hands[p * 4 + s] = m[s];
    }
    const fs = suitOf(rules.firstLeadCard), fb = 1 << rankOf(rules.firstLeadCard);
    for (let p = 0; p < 4; p++) if (g.hands[p * 4 + fs] & fb) g.leader = g.turn = p;
    return g;
  }

  clone(): GameState {
    const g = new GameState(this.rules);
    g.hands.set(this.hands); g.played.set(this.played); g.points.set(this.points);
    g.hearts.set(this.hearts); g.voids.set(this.voids); g.trickCards.set(this.trickCards);
    g.trickCount = this.trickCount; g.leader = this.leader; g.turn = this.turn;
    g.trickNum = this.trickNum; g.heartsBroken = this.heartsBroken; g.qsTaker = this.qsTaker;
    g.lastTrickWinner = this.lastTrickWinner;
    return g;
  }

  /** Copy everything from another state into this one (avoids allocation in hot loops). */
  copyFrom(o: GameState): void {
    this.hands.set(o.hands); this.played.set(o.played); this.points.set(o.points);
    this.hearts.set(o.hearts); this.voids.set(o.voids); this.trickCards.set(o.trickCards);
    this.trickCount = o.trickCount; this.leader = o.leader; this.turn = o.turn;
    this.trickNum = o.trickNum; this.heartsBroken = o.heartsBroken; this.qsTaker = o.qsTaker;
    this.lastTrickWinner = o.lastTrickWinner;
  }

  get isTerminal(): boolean { return this.trickNum >= 13; }
  get leadSuit(): number { return this.trickCount ? suitOf(this.trickCards[0]) : -1; }
  handCards(p: number): number[] { return masksToCards(this.hands, p * 4); }
  handSize(p: number): number {
    const b = p * 4;
    return popcount(this.hands[b]) + popcount(this.hands[b + 1]) + popcount(this.hands[b + 2]) + popcount(this.hands[b + 3]);
  }

  /** Legal plays for the player to move, as per-suit masks written into out[0..3]. */
  legalMasks(out: Int32Array | number[]): void {
    const r = this.rules, b = this.turn * 4, h = this.hands;
    if (this.trickCount === 0) {
      if (this.trickNum === 0) {
        out[0] = out[1] = out[2] = out[3] = 0;
        out[suitOf(r.firstLeadCard)] = 1 << rankOf(r.firstLeadCard);
        return;
      }
      out[0] = h[b]; out[1] = h[b + 1]; out[2] = h[b + 2]; out[3] = h[b + 3];
      if (!this.heartsBroken) {
        if (r.heartsMustBeBroken) out[HEARTS] = 0;
        if (r.queenOfSpadesLeadRequiresBroken) out[SPADES] &= ~(1 << RANK_Q);
        if (!(out[0] | out[1] | out[2] | out[3])) { out[0] = h[b]; out[1] = h[b + 1]; out[2] = h[b + 2]; out[3] = h[b + 3]; }
      }
      return;
    }
    const ls = suitOf(this.trickCards[0]);
    if (h[b + ls]) { out[0] = out[1] = out[2] = out[3] = 0; out[ls] = h[b + ls]; return; }
    out[0] = h[b]; out[1] = h[b + 1]; out[2] = h[b + 2]; out[3] = h[b + 3];
    if (this.trickNum === 0 && r.noPointsOnFirstTrick) {
      out[HEARTS] = 0; out[SPADES] &= ~(1 << RANK_Q);
      if (!(out[0] | out[1] | out[2] | out[3])) { out[0] = h[b]; out[1] = h[b + 1]; out[2] = h[b + 2]; out[3] = h[b + 3]; }
    }
  }

  legalMoves(): number[] {
    const m = [0, 0, 0, 0];
    this.legalMasks(m);
    return masksToCards(m);
  }

  isLegal(c: number): boolean {
    const m = [0, 0, 0, 0];
    this.legalMasks(m);
    return (m[suitOf(c)] & (1 << rankOf(c))) !== 0;
  }

  /** Current winner of the trick in progress (seat), or -1 if no cards played. */
  currentWinner(): number {
    if (!this.trickCount) return -1;
    const ls = suitOf(this.trickCards[0]);
    let best = 0, bestRank = rankOf(this.trickCards[0]);
    for (let i = 1; i < this.trickCount; i++) {
      const c = this.trickCards[i];
      if (suitOf(c) === ls && rankOf(c) > bestRank) { best = i; bestRank = rankOf(c); }
    }
    return (this.leader + best) % 4;
  }

  currentWinningRank(): number {
    if (!this.trickCount) return -1;
    const ls = suitOf(this.trickCards[0]);
    let bestRank = rankOf(this.trickCards[0]);
    for (let i = 1; i < this.trickCount; i++) {
      const c = this.trickCards[i];
      if (suitOf(c) === ls && rankOf(c) > bestRank) bestRank = rankOf(c);
    }
    return bestRank;
  }

  trickPoints(): number {
    let pts = 0;
    for (let i = 0; i < this.trickCount; i++) {
      const c = this.trickCards[i];
      if (suitOf(c) === HEARTS) pts += this.rules.heartPoints;
      else if (c === QUEEN_SPADES) pts += this.rules.queenOfSpadesPoints;
    }
    return pts;
  }

  /** Play a card for the player to move. Assumes it is legal (check with isLegal for untrusted input). */
  play(c: number): void {
    const p = this.turn, s = suitOf(c), bit = 1 << rankOf(c), r = this.rules;
    this.hands[p * 4 + s] &= ~bit;
    this.played[s] |= bit;
    if (this.trickCount === 0) {
      // Leading a heart (or a Q♠ that needs hearts broken) before broken means nothing else was held.
      if (!this.heartsBroken && this.trickNum > 0 &&
          ((s === HEARTS && r.heartsMustBeBroken) || (c === QUEEN_SPADES && r.queenOfSpadesLeadRequiresBroken))) {
        this.voids[p] |= (1 << CLUBS) | (1 << DIAMONDS);
        if (s === HEARTS && !r.queenOfSpadesLeadRequiresBroken) this.voids[p] |= 1 << SPADES;
        if (c === QUEEN_SPADES && r.heartsMustBeBroken) this.voids[p] |= 1 << SPADES;
      }
    } else {
      const ls = suitOf(this.trickCards[0]);
      if (s !== ls) {
        this.voids[p] |= 1 << ls;
        if (this.trickNum === 0 && r.noPointsOnFirstTrick && (s === HEARTS || c === QUEEN_SPADES)) {
          // Only point cards were left.
          this.voids[p] |= (1 << CLUBS) | (1 << DIAMONDS);
          if (c === QUEEN_SPADES) this.voids[p] |= 1 << SPADES;
        }
      }
    }
    if (s === HEARTS || (c === QUEEN_SPADES && r.queenOfSpadesBreaksHearts)) this.heartsBroken = true;
    this.trickCards[this.trickCount++] = c;
    if (this.trickCount === 4) this.finishTrick();
    else this.turn = (p + 1) & 3;
  }

  private finishTrick(): void {
    const w = this.currentWinner();
    for (let i = 0; i < 4; i++) {
      const c = this.trickCards[i];
      if (suitOf(c) === HEARTS) { this.points[w] += this.rules.heartPoints; this.hearts[w]++; }
      else if (c === QUEEN_SPADES) { this.points[w] += this.rules.queenOfSpadesPoints; this.qsTaker = w; }
    }
    this.lastTrickWinner = w;
    this.leader = this.turn = w;
    this.trickCount = 0;
    this.trickNum++;
  }

  /** Seat that took control (all points), or -1. Only meaningful when terminal. */
  controlTaker(): number {
    if (!this.rules.control.enabled) return -1;
    const tot = totalPoints(this.rules);
    for (let p = 0; p < 4; p++) if (this.points[p] === tot) return p;
    return -1;
  }

  /** Final scores for the hand, with the control rule applied. */
  finalScores(): number[] {
    const tot = totalPoints(this.rules);
    const ct = this.controlTaker();
    if (ct < 0) return Array.from(this.points);
    if (this.rules.control.scoring === 'subtract26') return [0, 1, 2, 3].map(p => (p === ct ? -tot : 0));
    return [0, 1, 2, 3].map(p => (p === ct ? 0 : tot));
  }

  /** Has any player other than p taken points? */
  othersTookPoints(p: number): boolean {
    for (let q = 0; q < 4; q++) if (q !== p && this.points[q] > 0) return true;
    return false;
  }

  /** Is card c (not in `excludeSeat`'s hand) still unplayed? */
  isUnplayed(c: number): boolean { return (this.played[suitOf(c)] & (1 << rankOf(c))) === 0; }

  /** Highest unplayed rank of suit s held outside seat p, or -1. Uses full information (determinized states). */
  highestOutside(p: number, s: number): number {
    let m = 0;
    for (let q = 0; q < 4; q++) if (q !== p) m |= this.hands[q * 4 + s];
    return m ? highBit(m) : -1;
  }
}
