/** Cards are "QS", "TH" etc. (same as the API). Display order: clubs, diamonds, spades, hearts; high to low. */
export const SUITS = ['C', 'D', 'S', 'H'] as const;
export const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const;
export const SYMBOL: Record<string, string> = { C: '♣', D: '♦', S: '♠', H: '♥' };
export const SUIT_NAME: Record<string, string> = { C: 'clubs', D: 'diamonds', S: 'spades', H: 'hearts' };

export const suitOf = (c: string) => c[1];
export const rankLabel = (c: string) => (c[0] === 'T' ? '10' : c[0]);
export const isRed = (c: string) => c[1] === 'H' || c[1] === 'D';
export const label = (c: string) => rankLabel(c) + SYMBOL[suitOf(c)];

export const ALL_CARDS: string[] = SUITS.flatMap(s => RANKS.map(r => r + s));

export function sortCards(cards: string[]): string[] {
  const idx = (c: string) => SUITS.indexOf(c[1] as never) * 13 + RANKS.indexOf(c[0] as never);
  return [...cards].sort((a, b) => idx(a) - idx(b));
}

export const sameCards = (a: string[], b: string[]) => sortCards(a).join() === sortCards(b).join();
