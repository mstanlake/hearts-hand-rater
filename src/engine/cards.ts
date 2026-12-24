// Card encoding: id = suit * 13 + rank, rank 0 = "2" ... 12 = "A".
// Suits: 0 clubs, 1 diamonds, 2 spades, 3 hearts.
// A hand is stored as four 13-bit masks, one per suit.

export const CLUBS = 0, DIAMONDS = 1, SPADES = 2, HEARTS = 3;
export const SUIT_CHARS = ['C', 'D', 'S', 'H'];
export const SUIT_SYMBOLS = ['♣', '♦', '♠', '♥'];
export const RANK_CHARS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const RANK_J = 9, RANK_Q = 10, RANK_K = 11, RANK_A = 12;

export const TWO_CLUBS = 0;
export const QUEEN_SPADES = SPADES * 13 + RANK_Q; // 36
export const KING_SPADES = SPADES * 13 + RANK_K;
export const ACE_SPADES = SPADES * 13 + RANK_A;
export const FULL_SUIT = (1 << 13) - 1;

export const suitOf = (c: number) => (c / 13) | 0;
export const rankOf = (c: number) => c % 13;
export const card = (suit: number, rank: number) => suit * 13 + rank;

export function lowBit(m: number): number { return 31 - Math.clz32(m & -m); }
export function highBit(m: number): number { return 31 - Math.clz32(m); }
export function popcount(m: number): number {
  m = m - ((m >>> 1) & 0x55555555);
  m = (m & 0x33333333) + ((m >>> 2) & 0x33333333);
  return (((m + (m >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function cardPoints(c: number, heartPoints = 1, queenPoints = 13): number {
  if (suitOf(c) === HEARTS) return heartPoints;
  if (c === QUEEN_SPADES) return queenPoints;
  return 0;
}

export function cardToString(c: number, symbols = true): string {
  return RANK_CHARS[rankOf(c)] + (symbols ? SUIT_SYMBOLS : SUIT_CHARS)[suitOf(c)];
}

/** Parse "QS", "10h", "A♠", "th" etc. */
export function parseCard(s: string): number {
  const t = s.trim().toUpperCase().replace('10', 'T');
  if (t.length !== 2) throw new Error(`Bad card: "${s}"`);
  const rank = RANK_CHARS.indexOf(t[0]);
  let suit = SUIT_CHARS.indexOf(t[1]);
  if (suit < 0) suit = SUIT_SYMBOLS.indexOf(t[1]);
  if (rank < 0 || suit < 0) throw new Error(`Bad card: "${s}"`);
  return card(suit, rank);
}

export function parseCards(s: string): number[] {
  return s.split(/[\s,]+/).filter(Boolean).map(parseCard);
}

export function cardsToMasks(cards: Iterable<number>): number[] {
  const m = [0, 0, 0, 0];
  for (const c of cards) m[suitOf(c)] |= 1 << rankOf(c);
  return m;
}

export function masksToCards(m: ArrayLike<number>, offset = 0): number[] {
  const out: number[] = [];
  for (let s = 0; s < 4; s++) {
    let x = m[offset + s];
    while (x) { const r = lowBit(x); x &= x - 1; out.push(s * 13 + r); }
  }
  return out;
}

/** Sort by suit (♣ ♦ ♠ ♥) then rank descending, for display. */
export function sortForDisplay(cards: number[]): number[] {
  return [...cards].sort((a, b) => suitOf(a) - suitOf(b) || rankOf(b) - rankOf(a));
}

export function handToString(cards: number[]): string {
  const bySuit: string[][] = [[], [], [], []];
  for (const c of sortForDisplay(cards)) bySuit[suitOf(c)].push(RANK_CHARS[rankOf(c)]);
  return [0, 1, 2, 3].map(s => `${SUIT_SYMBOLS[s]} ${bySuit[s].join(' ') || '—'}`).join('   ');
}

// ---- RNG: small, fast, seedable (mulberry32) ----
export class Rng {
  private s: number;
  constructor(seed = (Math.random() * 2 ** 32) >>> 0) { this.s = seed >>> 0; }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number { return (this.next() * n) | 0; }
  shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) { const j = this.int(i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
}

export function newDeck(): number[] { return Array.from({ length: 52 }, (_, i) => i); }

export function deal(rng: Rng): number[][] {
  const d = rng.shuffle(newDeck());
  return [0, 1, 2, 3].map(p => d.slice(p * 13, p * 13 + 13));
}
