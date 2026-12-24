/**
 * Hand features shared by the formula and the model.
 * A "hand context" is the cards you hold at a stage, plus what you passed (if anything) and the direction.
 */
import { CLUBS, DIAMONDS, SPADES, HEARTS, QUEEN_SPADES, RANK_Q, RANK_K, RANK_A, RANK_J, suitOf, rankOf, popcount, highBit } from '../engine/cards.js';
import { PassDirection } from '../engine/rules.js';
import { controlPotential } from '../bots/heuristic.js';

export type Stage = 'dealt' | 'passed' | 'received';

export interface HandContext {
  stage: Stage;
  cards: number[];      // 13 (dealt / received) or 10 (passed: incoming cards unknown)
  passed: number[];     // [] for dealt stage or hold
  direction: PassDirection;
}

export interface FeatureDef { name: string; label: string; detail?: boolean }

/** Feature definitions, in vector order. Labels are used in "Why" explanations. */
export const FEATURES: FeatureDef[] = [
  { name: 'qs', label: 'holding the Q♠' },
  { name: 'qsBare', label: 'Q♠ with at most 1 low spade (unguarded)' },
  { name: 'qsShort', label: 'Q♠ with only 2 low spades' },
  { name: 'qsGuards', label: 'low spades guarding the Q♠' },
  { name: 'as', label: 'holding the A♠' },
  { name: 'ks', label: 'holding the K♠' },
  { name: 'akBare', label: 'A♠/K♠ with at most 1 low spade' },
  { name: 'akShort', label: 'A♠/K♠ with only 2 low spades' },
  { name: 'akWithQ', label: 'A♠/K♠ alongside the Q♠' },
  { name: 'spadeLen', label: 'spade length' },
  { name: 'lowSpades', label: 'low spades (below the Q)' },
  { name: 'heartLen', label: 'heart length' },
  { name: 'lowHearts', label: 'low hearts (2–6)' },
  { name: 'midHearts', label: 'middle hearts (7–10)' },
  { name: 'highHearts', label: 'high hearts (J–A)' },
  { name: 'topHearts', label: 'top hearts in sequence from the A' },
  { name: 'heartsNoLow', label: 'hearts with no low heart to duck with' },
  { name: 'voids', label: 'void suits' },
  { name: 'singletons', label: 'singletons' },
  { name: 'doubletons', label: 'doubletons' },
  { name: 'minorVoid', label: 'a void in clubs or diamonds' },
  { name: 'aces', label: 'aces' },
  { name: 'kings', label: 'kings' },
  { name: 'queensJacks', label: 'queens and jacks (not Q♠)' },
  { name: 'highMinor', label: 'A/K/Q in clubs or diamonds' },
  { name: 'stuckHigh', label: 'high clubs/diamonds with no low card in the suit' },
  { name: 'exits', label: 'low exit cards (2–5) outside hearts' },
  { name: 'avgRank', label: 'high cards overall (average rank, 2 = 0 … A = 12)' },
  { name: 'highLoad', label: 'rank of average card height above 6 (a very high hand)' },
  { name: 'highCards', label: 'cards J or higher' },
  { name: 'longSuit', label: 'longest suit length' },
  { name: 'shortMinorHigh', label: 'high card in a short club/diamond suit' },
  { name: 'shortest', label: 'shortest suit length (0 = a void)' },
  { name: 'voidable', label: 'shortest club/diamond/spade suit of 1–3 cards (could be voided)' },
  { name: 'passVoid', label: 'the pass made a void' },
  { name: 'passProtect', label: 'the pass includes a low card you can still beat' },
  { name: 'has2c', label: 'holding the 2♣' },
  { name: 'ctrlPot', label: 'control potential (top cards, running suits)' },
  { name: 'runSuit', label: 'a long suit headed by A-K' },
  { name: 'passedQs', label: 'passed the Q♠' },
  { name: 'passedAk', label: 'passed the A♠/K♠' },
  { name: 'passedHighHearts', label: 'passed high hearts' },
  { name: 'passedLow', label: 'passed low cards (2–6)' },
  // Per-suit detail (model only; not used in the readable formula). Ranks: 2 = 0 … A = 12, -1 = none.
  ...(['c', 'd', 's', 'h'].flatMap(x => [
    { name: `${x}Low`, label: `lowest ${x}`, detail: true }, { name: `${x}Low2`, label: `second-lowest ${x}`, detail: true },
    { name: `${x}High`, label: `highest ${x}`, detail: true }, { name: `${x}Hi`, label: `${x} ranked J or higher`, detail: true },
    { name: `${x}Lo`, label: `${x} ranked 2–6`, detail: true }, { name: `${x}Passed`, label: `${x} passed`, detail: true },
  ])),
  { name: 'dirLeft', label: 'passing left' },
  { name: 'dirRight', label: 'passing right' },
  { name: 'dirAcross', label: 'passing across' },
  { name: 'dirHold', label: 'a hold round' },
];
export const FEATURE_INDEX: Record<string, number> = Object.fromEntries(FEATURES.map((f, i) => [f.name, i]));

export function extractFeatures(ctx: HandContext): number[] {
  const m = [0, 0, 0, 0];
  for (const c of ctx.cards) m[suitOf(c)] |= 1 << rankOf(c);
  const len = m.map(popcount);
  const has = (c: number) => ((m[suitOf(c)] >> rankOf(c)) & 1) === 1;
  const qs = has(QUEEN_SPADES) ? 1 : 0;
  const as = (m[SPADES] >> RANK_A) & 1, ks = (m[SPADES] >> RANK_K) & 1;
  const lowSpades = popcount(m[SPADES] & ((1 << RANK_Q) - 1));
  const lowHearts = popcount(m[HEARTS] & 0x1f);          // 2..6
  const midHearts = popcount(m[HEARTS] & 0x1e0);         // 7..T
  const highHearts = popcount(m[HEARTS] & 0x1e00);       // J..A
  let topHearts = 0;
  for (let r = RANK_A; r >= 0 && (m[HEARTS] >> r) & 1; r--) topHearts++;
  let voids = 0, singletons = 0, doubletons = 0;
  for (let s = 0; s < 4; s++) { if (len[s] === 0) voids++; else if (len[s] === 1) singletons++; else if (len[s] === 2) doubletons++; }
  const minorVoid = len[CLUBS] === 0 || len[DIAMONDS] === 0 ? 1 : 0;
  let aces = 0, kings = 0, qj = 0, rankSum = 0;
  for (const c of ctx.cards) {
    const r = rankOf(c);
    rankSum += r;
    if (r === RANK_A) aces++; else if (r === RANK_K) kings++; else if ((r === RANK_Q && c !== QUEEN_SPADES) || r === RANK_J) qj++;
  }
  let highMinor = 0, stuckHigh = 0, shortMinorHigh = 0, exits = 0;
  for (const s of [CLUBS, DIAMONDS]) {
    const hi = popcount(m[s] & 0x1c00); // Q K A
    highMinor += hi;
    if (hi && !(m[s] & 0x1f)) stuckHigh += hi;        // no 2..6 in suit
    if (hi && len[s] <= 2) shortMinorHigh += hi;
  }
  for (const s of [CLUBS, DIAMONDS, SPADES]) exits += popcount(m[s] & 0xf);
  let runSuit = 0;
  for (let s = 0; s < 4; s++) if (len[s] >= 5 && ((m[s] >> RANK_K) & 3) === 3) runSuit = 1;
  const passed = ctx.passed;
  const shortest = Math.min(...len);
  let voidable = 0;
  for (const s of [CLUBS, DIAMONDS, SPADES]) if (len[s] >= 1 && len[s] <= 3 && (voidable === 0 || len[s] < voidable)) voidable = len[s];
  // The pass emptied a side suit (for the dealt stage there is no pass, so 0).
  let passVoid = 0;
  for (const s of [CLUBS, DIAMONDS, SPADES]) if (passed.some(c => suitOf(c) === s) && !ctx.cards.some(c => suitOf(c) === s)) passVoid = 1;
  const passHigh = passed.filter(c => rankOf(c) >= RANK_J).length;
  const passProtect = passHigh >= 2 && passed.some(c => rankOf(c) <= 7 && ctx.cards.some(k => suitOf(k) === suitOf(c) && rankOf(k) > rankOf(c))) ? 1 : 0;
  const pq = passed.includes(QUEEN_SPADES) ? 1 : 0;
  const pak = passed.filter(c => suitOf(c) === SPADES && rankOf(c) > RANK_Q).length;
  const phh = passed.filter(c => suitOf(c) === HEARTS && rankOf(c) >= RANK_J).length;
  const plow = passed.filter(c => rankOf(c) <= 4).length;
  const d = ctx.direction;
  const f = [
    qs, qs && lowSpades <= 1 ? 1 : 0, qs && lowSpades === 2 ? 1 : 0, qs ? Math.min(lowSpades, 5) : 0,
    as, ks, (as + ks) * (lowSpades <= 1 ? 1 : 0), (as + ks) * (lowSpades === 2 ? 1 : 0), (as + ks) * qs,
    len[SPADES], lowSpades,
    len[HEARTS], lowHearts, midHearts, highHearts, topHearts, len[HEARTS] > 0 && lowHearts === 0 ? len[HEARTS] : 0,
    voids, singletons, doubletons, minorVoid,
    aces, kings, qj, highMinor, stuckHigh, exits, rankSum / Math.max(1, ctx.cards.length), Math.max(0, rankSum / Math.max(1, ctx.cards.length) - 6), ctx.cards.filter(c => rankOf(c) >= RANK_J).length, Math.max(...len), shortMinorHigh,
    shortest, voidable, passVoid, passProtect,
    has(0) ? 1 : 0,
    ctx.cards.length === 13 ? controlPotential(ctx.cards) : controlPotential(ctx.cards) * 1.15,
    runSuit,
    pq, pak, phh, plow,
    ...[CLUBS, DIAMONDS, SPADES, HEARTS].flatMap(st => {
      const mm = m[st];
      const lo = mm ? 31 - Math.clz32(mm & -mm) : -1;
      const rest = mm & (mm - 1);
      const lo2 = rest ? 31 - Math.clz32(rest & -rest) : -1;
      return [lo, lo2, mm ? highBit(mm) : -1, popcount(mm & 0x1e00), popcount(mm & 0x1f), passed.filter(c => suitOf(c) === st).length];
    }),
    d === 'left' ? 1 : 0, d === 'right' ? 1 : 0, d === 'across' ? 1 : 0, d === 'hold' ? 1 : 0,
  ];
  return f;
}

void highBit;
