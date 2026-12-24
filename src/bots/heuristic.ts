/**
 * Heuristic Hearts policy. Uses only information the acting player can see:
 * own hand, cards played, the trick in progress, points taken, and public void inferences.
 *
 * It has three modes per player, recomputed every move:
 *  - normal:  avoid points, dump danger cards, build voids
 *  - control: the player has taken every point so far and has the winners to keep going
 *  - defense: another player is on track to take control, so make sure someone else takes a point
 * It plays fast playouts for ISMCTS and plays as the stand-alone "smart" bot.
 */
import {
  CLUBS, DIAMONDS, SPADES, HEARTS, QUEEN_SPADES, RANK_J, RANK_Q, RANK_K, RANK_A, FULL_SUIT,
  suitOf, rankOf, lowBit, highBit, popcount, card, Rng,
} from '../engine/cards.js';
import { GameState } from '../engine/state.js';
import { totalPoints } from '../engine/rules.js';

const QS_BIT = 1 << RANK_Q;
const AK_SPADES = (1 << RANK_K) | (1 << RANK_A);

/** Cards of suit s that are still out (unplayed and not in p's hand). */
function outside(g: GameState, p: number, s: number): number {
  return FULL_SUIT & ~g.played[s] & ~g.hands[p * 4 + s];
}

/**
 * Tricks p can be fairly sure of taking from the cards left, from p's own point of view.
 * Counts top-of-suit winners, and the whole suit once p holds more than everyone else combined can stop.
 */
export function sureTricks(g: GameState, p: number): number {
  let total = 0;
  for (let s = 0; s < 4; s++) {
    let mine = g.hands[p * 4 + s];
    if (!mine) continue;
    const out = outside(g, p, s);
    const outCount = popcount(out);
    let winners = 0;
    let m = mine;
    // Walk down from the top: a card is a winner if every outside card above it has been drawn out by earlier winners.
    let outAbove = out;
    while (m) {
      const r = highBit(m);
      const higherOut = popcount(outAbove & ~((1 << (r + 1)) - 1));
      if (higherOut > winners) break;
      winners++;
      m &= ~(1 << r);
    }
    const len = popcount(mine);
    if (winners >= Math.min(outCount, 3) && winners > 0) winners = len; // long running suit
    total += Math.min(winners, len);
  }
  return total;
}

/** Tunable thresholds for control play (shared by playouts and the smart bot). */
export const CONTROL_TUNING = {
  /** Sure tricks needed (relative to tricks left) to start with no points taken. */
  startSlack: 0,
  /** ...after taking the Q♠. */
  queenSlack: 2,
  /** ...after taking some hearts but not the Q♠. */
  heartsSlack: 1,
  /** Defend once a lone point-taker has this many points... */
  threatPoints: 4,
  /** ...or from this trick on, with any points. */
  threatTrick: 5,
};

/** Is player p plausibly taking control right now? */
export function isGoingForControl(g: GameState, p: number): boolean {
  if (!g.rules.control.enabled) return false;
  if (g.othersTookPoints(p)) return false;
  const remaining = 13 - g.trickNum;
  const taken = g.points[p];
  const tot = totalPoints(g.rules);
  if (taken >= tot - 2) return true; // nearly there: keep going
  const sure = sureTricks(g, p);
  if (taken === 0) return g.trickNum >= 1 && sure >= remaining - CONTROL_TUNING.startSlack;
  if (taken >= g.rules.queenOfSpadesPoints) return sure >= remaining - CONTROL_TUNING.queenSlack;
  return sure >= remaining - CONTROL_TUNING.heartsSlack;
}

/** If someone other than p looks to be taking control, return that seat; else -1. */
export function controlThreat(g: GameState, p: number): number {
  if (!g.rules.control.enabled) return -1;
  let taker = -1;
  for (let q = 0; q < 4; q++) {
    if (g.points[q] > 0) { if (taker >= 0) return -1; taker = q; }
  }
  if (taker < 0 || taker === p) return -1;
  const pts = g.points[taker];
  if (pts >= CONTROL_TUNING.threatPoints || g.trickNum >= CONTROL_TUNING.threatTrick) return taker;
  return -1;
}

function anyOpponentVoid(g: GameState, p: number, s: number): boolean {
  for (let q = 0; q < 4; q++) if (q !== p && (g.voids[q] >> s) & 1) return true;
  return false;
}

/** Tunable play weights (the smart bot can override them per instance). */
export const PLAY_TUNING = {
  leadShort: 2,          // lead preference per card of suit length (shorter suits first, toward a void)
  discardVoid: 3,        // discard bonus for the last card of a suit (makes a void)
  discardShort: 1,       // discard bonus for a suit of 2 or fewer
};
export type PlayTuning = typeof PLAY_TUNING;

/** Choose a card for g.turn. `legal` holds legal per-suit masks (from legalMasks). */
export function heuristicMove(g: GameState, legal: Int32Array | number[], rng: Rng): number {
  const p = g.turn;
  // Single legal card: no thinking.
  let nLegal = 0, only = -1;
  for (let s = 0; s < 4; s++) if (legal[s]) { nLegal += popcount(legal[s]); only = card(s, highBit(legal[s])); }
  if (nLegal === 1) return only;

  if (isGoingForControl(g, p)) return controlMove(g, p, legal);
  const threat = controlThreat(g, p);
  if (g.trickCount === 0) {
    if (threat >= 0) {
      // Block: lead a heart that is sure to win, so I take a point.
      const h = legal[HEARTS];
      if (h && !(outside(g, p, HEARTS) & ~((1 << (highBit(h) + 1)) - 1))) return card(HEARTS, highBit(h));
    }
    return leadMove(g, p, legal, rng);
  }
  const ls = suitOf(g.trickCards[0]);
  if (legal[ls]) return followMove(g, p, legal[ls], ls, threat);
  return discardMove(g, p, legal, threat);
}

function leadMove(g: GameState, p: number, legal: Int32Array | number[], rng: Rng): number {
  let best = -1, bestScore = Infinity;
  const qsOut = g.isUnplayed(QUEEN_SPADES) && !(g.hands[p * 4 + SPADES] & QS_BIT);
  const holdQS = (g.hands[p * 4 + SPADES] & QS_BIT) !== 0;
  for (let s = 0; s < 4; s++) {
    const m = legal[s];
    if (!m) continue;
    const out = outside(g, p, s);
    const outCount = popcount(out);
    const len = popcount(g.hands[p * 4 + s]);
    let low = lowBit(m);
    if (s === SPADES && low === RANK_Q && (m & ~QS_BIT)) low = lowBit(m & ~QS_BIT);
    const below = popcount(out & ((1 << low) - 1));
    const above = outCount - below;
    // Probability-ish that leading the low card wins the trick.
    let risk = outCount === 0 ? 1 : below === 0 ? 0 : below / outCount;
    if (above === 0) risk = 1;
    let score = risk * 10;
    if (s === SPADES) {
      if (holdQS) score += 6;                                   // don't draw spades while holding the queen
      else if (qsOut && !(g.hands[p * 4 + SPADES] & AK_SPADES) && low < RANK_Q) score -= 3; // smoke out the queen
      else if (qsOut && (g.hands[p * 4 + SPADES] & AK_SPADES) && len <= 2) score += 3;
    }
    if (s === HEARTS) score += 1.5 * risk;
    if (anyOpponentVoid(g, p, s)) score += 4 * risk + 1;
    score += len * PLAY_TUNING.leadShort;                       // prefer short suits (toward a void)
    score += rng.next() * 0.5;                                  // small tie-break noise
    // Early, cash a high card in a short side suit while it is still safe.
    if (g.trickNum <= 2 && (s === CLUBS || s === DIAMONDS) && len <= 2 && outCount >= 6 && !anyOpponentVoid(g, p, s)) {
      const hi = highBit(m);
      if (hi >= RANK_K) { const sc = 1.0 + rng.next() * 0.5; if (sc < bestScore) { bestScore = sc; best = card(s, hi); } }
    }
    if (score < bestScore) { bestScore = score; best = card(s, low); }
  }
  return best;
}

function followMove(g: GameState, p: number, m: number, ls: number, threat: number): number {
  const winRank = g.currentWinningRank();
  const pts = g.trickPoints();
  const last = g.trickCount === 3;
  const winner = g.currentWinner();
  const below = m & ((1 << winRank) - 1);
  const aboveMine = m & ~((1 << (winRank + 1)) - 1);

  // Defense: the would-be controller is winning a trick with points and I can overtake.
  if (threat >= 0 && aboveMine) {
    if (winner === threat && (pts > 0 || last)) return card(ls, lowBit(aboveMine));
    // Points in the trick (or hearts led) and the threat still to play: win it with a sure winner if I hold one.
    const threatStillToPlay = ((threat - g.leader + 4) & 3) > g.trickCount;
    if ((ls === HEARTS || pts > 0) && threatStillToPlay) {
      const top = highBit(aboveMine);
      if (!(outside(g, p, ls) & ~((1 << (top + 1)) - 1))) return card(ls, top);
    }
  }

  // Against a control attempt, duck as low as possible and keep high cards: they are the stoppers.
  if (threat >= 0 && below && !(ls === SPADES && (m & QS_BIT) && winRank > RANK_Q)) {
    let pick = below;
    if (ls === SPADES && (pick & ~QS_BIT)) pick &= ~QS_BIT;
    return card(ls, lowBit(pick));
  }

  if (ls === SPADES) {
    const holdQ = (m & QS_BIT) !== 0;
    if (holdQ && winRank > RANK_Q && threat !== winner) return QUEEN_SPADES;   // someone played A/K over it
    const qsPending = g.isUnplayed(QUEEN_SPADES) && !holdQ && !last;
    if (below) {
      // Duck, but don't hand myself the queen: play the highest spade under the winner (never Q itself if it might win... it can't, it's below).
      let pick = below;
      if (holdQ && (pick & ~QS_BIT)) pick &= ~QS_BIT;
      return card(ls, highBit(pick));
    }
    // Must win (unless overtaken).
    const nonQ = m & ~QS_BIT;
    if (last) {
      if (pts === 0 && nonQ) return card(ls, highBit(nonQ));
      return card(ls, nonQ ? highBit(nonQ) : RANK_Q);
    }
    if (qsPending) {
      // Avoid A/K while the queen may still drop on this trick.
      const safe = nonQ & ~AK_SPADES;
      if (safe) return card(ls, lowBit(safe));
      return card(ls, lowBit(nonQ || m));
    }
    return card(ls, nonQ ? lowBit(nonQ) : RANK_Q);
  }

  if (below) {
    if (last && pts === 0 && aboveMine) return card(ls, highBit(m)); // safe win: shed the high card
    return card(ls, highBit(below));
  }
  if (last) return card(ls, highBit(m));
  // Not last and must play over: early tricks with no voids are usually safe, so shed high.
  if (pts === 0 && !anyOpponentVoid(g, p, ls) && g.trickNum <= 3) return card(ls, highBit(m));
  return card(ls, lowBit(m));
}

function discardMove(g: GameState, p: number, legal: Int32Array | number[], threat: number): number {
  const winner = g.currentWinner();
  const feedingThreat = threat >= 0 && winner === threat;
  const qsOut = g.isUnplayed(QUEEN_SPADES) && !(g.hands[p * 4 + SPADES] & QS_BIT);
  const myHearts = g.hands[p * 4 + HEARTS];
  const unplayedHearts = FULL_SUIT & ~g.played[HEARTS];
  const stopperRank = myHearts && (highBit(myHearts) === highBit(unplayedHearts) || highBit(myHearts) >= RANK_J) ? highBit(myHearts) : -1;
  const winnerCanControl = g.rules.control.enabled && !g.othersTookPoints(winner);
  let best = -1, bestScore = -Infinity;
  for (let s = 0; s < 4; s++) {
    let m = legal[s];
    const len = popcount(g.hands[p * 4 + s]);
    while (m) {
      const r = highBit(m); m &= ~(1 << r);
      const c = card(s, r);
      let score: number;
      if (c === QUEEN_SPADES) score = 100;
      else if (s === SPADES && r > RANK_Q && qsOut) score = 50 + r;
      else if (s === HEARTS) score = 20 + r;
      else score = r + (len === 1 ? PLAY_TUNING.discardVoid : 0) + (len <= 2 ? PLAY_TUNING.discardShort : 0);
      if (feedingThreat && (s === HEARTS || c === QUEEN_SPADES)) score = -50 + r; // don't feed a control attempt
      // Keep the top outstanding heart as a stopper while the trick winner could still take control.
      else if (s === HEARTS && stopperRank === r && winnerCanControl && g.trickNum < 11) score = 4;
      if (score > bestScore) { bestScore = score; best = c; }
    }
  }
  return best;
}

/** Play to win every trick. */
function controlMove(g: GameState, p: number, legal: Int32Array | number[]): number {
  if (g.trickCount === 0) {
    // Lead the best sure winner, else the top of the longest suit.
    let best = -1, bestScore = -Infinity;
    for (let s = 0; s < 4; s++) {
      const m = legal[s];
      if (!m) continue;
      const hi = highBit(m);
      const out = outside(g, p, s);
      const isTop = !(out & ~((1 << (hi + 1)) - 1));
      const score = (isTop ? 100 : 0) + popcount(g.hands[p * 4 + s]) * 2 + hi + (s === HEARTS ? -5 : 0);
      if (score > bestScore) { bestScore = score; best = card(s, hi); }
    }
    return best;
  }
  const ls = suitOf(g.trickCards[0]);
  const winRank = g.currentWinningRank();
  if (legal[ls]) {
    const m = legal[ls];
    const over = m & ~((1 << (winRank + 1)) - 1);
    if (over) {
      if (g.trickCount === 3) return card(ls, lowBit(over));
      return card(ls, highBit(over));
    }
    return card(ls, lowBit(m));
  }
  // Void: throw the lowest non-point card from the weakest suit.
  let best = -1, bestScore = Infinity;
  for (let s = 0; s < 4; s++) {
    let m = legal[s];
    while (m) {
      const r = lowBit(m); m &= m - 1;
      const c = card(s, r);
      const score = (s === HEARTS || c === QUEEN_SPADES ? 100 : 0) + r;
      if (score < bestScore) { bestScore = score; best = c; }
    }
  }
  return best;
}

// ---------------- Passing ----------------

/** Control potential of a 13-card hand: roughly, how many tricks it can run. */
export function controlPotential(hand: number[]): number {
  const bySuit = [0, 0, 0, 0];
  for (const c of hand) bySuit[suitOf(c)] |= 1 << rankOf(c);
  let score = 0;
  for (let s = 0; s < 4; s++) {
    const m = bySuit[s];
    const len = popcount(m);
    let top = 0;
    for (let r = 12; r >= 0 && (m >> r) & 1; r--) top++;
    const highs = popcount(m & 0x1e00); // J Q K A
    score += top * 1.2 + highs * 0.6 + (len >= 5 && top >= 2 ? (len - top) * 0.6 : 0);
    if (s === HEARTS) score += top * 0.8 + (len >= 6 ? 1 : 0);
  }
  return score;
}

/**
 * Pass style used by simulated players.
 *  - "group": the house style. A pass of several high cards (high hearts, or three Q-or-better cards) includes
 *    a low card the passer can still beat, so the receiver can't run that suit freely. This guards against
 *    the receiver taking control with the cards you gave them.
 *  - "plain": the three most dangerous cards, nothing else considered.
 * Set HEARTS_PASS_STYLE=plain to compare.
 */
export const PASS_STYLE: { style: 'group' | 'plain' } = {
  style: (typeof process !== 'undefined' && process.env?.HEARTS_PASS_STYLE === 'plain') ? 'plain' : 'group',
};

/** Per-card "danger of keeping" score for a defensive pass, indexed by card id. */
export function passDangerScores(hand: number[]): Float64Array {
  const lens = [0, 0, 0, 0];
  for (const c of hand) lens[suitOf(c)]++;
  const holdQS = hand.includes(QUEEN_SPADES);
  const res = new Float64Array(52);
  for (const c of hand) {
    const s = suitOf(c), r = rankOf(c);
    let sc: number;
    if (c === QUEEN_SPADES) sc = lens[SPADES] <= 4 ? 100 : 25;
    else if (s === SPADES && r > RANK_Q) sc = (lens[SPADES] <= 3 || holdQS) ? 60 + r : 18 + r;
    else if (s === SPADES) sc = r < RANK_Q ? r * 0.3 - (holdQS ? 3 : 0) : 0;
    else if (s === HEARTS) sc = r >= 8 ? 12 + r * 1.5 : r * 0.6;
    else sc = r * 1.2 + (lens[s] <= 2 ? 6 : lens[s] === 3 ? 2 : 0) - (r <= 3 ? 4 : 0);
    res[c] = sc;
  }
  return res;
}

/** Score of a 3-card pass: total danger removed, plus a bonus for each side suit it empties (a void). */
function passScore(danger: Float64Array, lens: number[], cards: number[]): number {
  let score = 0;
  const cnt = [0, 0, 0, 0];
  for (const x of cards) { score += danger[x]; cnt[suitOf(x)]++; }
  for (let s = 0; s < 4; s++) if (cnt[s] && cnt[s] === lens[s] && s !== HEARTS) score += 8;
  return score;
}

/** Plain defensive pass: the best-scoring 3 cards. */
export function plainPass(hand: number[]): number[] {
  const danger = passDangerScores(hand);
  const lens = [0, 0, 0, 0];
  for (const c of hand) lens[suitOf(c)]++;
  let best: number[] = [], bestScore = -Infinity;
  const n = hand.length, cards = [0, 0, 0];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) {
    cards[0] = hand[a]; cards[1] = hand[b]; cards[2] = hand[c];
    const sc = passScore(danger, lens, cards);
    if (sc > bestScore) { bestScore = sc; best = [hand[a], hand[b], hand[c]]; }
  }
  return best;
}

/** Does this pass hand the receiver enough power that it should carry a protecting low card? */
export function needsProtection(pass: number[]): boolean {
  const highHearts = pass.filter(c => suitOf(c) === HEARTS && rankOf(c) >= RANK_J).length;
  const highCards = pass.filter(c => rankOf(c) >= RANK_Q).length;
  return highHearts >= 2 || highCards >= 3;
}

/**
 * Low cards worth passing as protection: a card the passer can still beat with a card it keeps in the
 * same suit. Hearts first (they block a run at the hearts), then the suits of the high cards being passed.
 */
export function protectiveLows(hand: number[], highs: number[]): number[] {
  const kept = hand.filter(c => !highs.includes(c));
  const highSuits = new Set(highs.map(suitOf));
  const out: { c: number; key: number }[] = [];
  for (const c of kept) {
    const s = suitOf(c), r = rankOf(c);
    if (c === QUEEN_SPADES || r > 7) continue;                      // a genuinely low card (2-9)
    if (!kept.some(k => k !== c && suitOf(k) === s && rankOf(k) > r)) continue; // must keep a higher one
    out.push({ c, key: (s === HEARTS ? 0 : highSuits.has(s) ? 20 : 40) + r });
  }
  return out.sort((a, b) => a.key - b.key).map(x => x.c);
}

/** House-style pass: the plain pass, but a high-card pass swaps its least dangerous card for a protecting low card. */
export function groupStylePass(hand: number[]): number[] {
  const plain = plainPass(hand);
  if (!needsProtection(plain)) return plain;
  const danger = passDangerScores(hand);
  const highs = [...plain].sort((a, b) => danger[b] - danger[a]).slice(0, 2);
  const low = protectiveLows(hand, highs)[0];
  return low === undefined ? plain : [...highs, low];
}

/** The pass simulated players make (see PASS_STYLE). */
export function heuristicPass(hand: number[], _k = 3): number[] {
  return PASS_STYLE.style === 'group' ? groupStylePass(hand) : plainPass(hand);
}

/**
 * Candidate passes for the simulated pass search: the best defensive passes, protective variants
 * (two dangerous cards plus a low card you can still beat), and a few control passes (shed the lowest cards).
 */
export function rankPassCandidates(hand: number[], k: number, nDefensive: number, nControl = 0, nProtective = 6): number[][] {
  if (k !== 3) throw new Error('only 3-card passes supported in candidate ranking');
  const danger = passDangerScores(hand);
  const lens = [0, 0, 0, 0];
  for (const c of hand) lens[suitOf(c)]++;
  const scored: { cards: number[]; score: number; ctrl: number }[] = [];
  const n = hand.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) {
    const cards = [hand[a], hand[b], hand[c]];
    let ctrl = 0;
    for (const x of cards) {
      const r = rankOf(x), s = suitOf(x);
      ctrl += (12 - r) + (s === HEARTS ? -6 : 0) + (x === QUEEN_SPADES ? -20 : 0) + (lens[s] <= 2 ? 3 : 0);
    }
    scored.push({ cards, score: passScore(danger, lens, cards), ctrl });
  }
  const out: number[][] = [];
  const key = (cs: number[]) => [...cs].sort((x, y) => x - y).join(',');
  const seen = new Set<string>();
  const add = (cs: number[]) => { const kk = key(cs); if (seen.has(kk)) return false; seen.add(kk); out.push(cs); return true; };
  if (PASS_STYLE.style === 'group') add(groupStylePass(hand));
  scored.sort((x, y) => y.score - x.score);
  for (const s of scored) { if (out.length >= nDefensive) break; add(s.cards); }
  // Protective variants: pairs of the most dangerous cards plus each protecting low card.
  const top = [...hand].sort((a, b) => danger[b] - danger[a]).slice(0, 4);
  let prot = 0;
  for (let i = 0; i < top.length && prot < nProtective; i++) for (let j = i + 1; j < top.length && prot < nProtective; j++) {
    for (const low of protectiveLows(hand, [top[i], top[j]]).slice(0, 2)) { if (prot < nProtective && add([top[i], top[j], low])) prot++; }
  }
  if (nControl > 0) {
    scored.sort((x, y) => y.ctrl - x.ctrl);
    let added = 0;
    for (const s of scored) { if (added >= nControl) break; if (add(s.cards)) added++; }
  }
  return out;
}
