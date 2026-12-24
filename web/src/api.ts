import { request } from './engine';

export type Direction = 'left' | 'right' | 'across' | 'hold';
export type Mode = 'live' | 'quick' | 'fast';

export interface Rating {
  source: 'simulation' | 'model';
  expectedPoints: number; ci: number | null; deals: number | null;
  range: [number, number]; percentile: number;
  qsRisk: number; expectedHearts: number; controlOdds: number; exposure: number;
  why: { label: string; points: number }[];
  check: { modelPoints: number; agrees: boolean } | null;
}
export interface Choice { cards: string[]; makesVoid: boolean; rating: Rating }
export interface HandResult {
  direction: Direction; mode: Mode; ms: number;
  hold?: Rating;
  asDealt?: Rating; compared?: number;
  options?: { safest: Choice; control: Choice; house: Choice; void: Choice | null };
}

// Each call runs in this browser (the model on the page, simulations in Web Workers); nothing goes over the network.
const post = <T>(path: Parameters<typeof request>[0], body: unknown): Promise<T> => request<T>(path, body);

export const api = {
  deal: (direction?: Direction) => post<{ hand: string[]; direction: Direction }>('deal', direction ? { direction } : {}),
  rateHand: (hand: string[], direction: Direction, mode: Mode) => post<HandResult>('rate/hand', { hand, direction, mode }),
  ratePass: (hand: string[], direction: Direction, pass: string[], mode: Mode) =>
    post<{ rating: Rating; makesVoid: boolean; ms: number }>('rate/pass', { hand, direction, pass, mode }),
  rateReceived: (hand: string[], direction: Direction, pass: string[], received: string[] | null, mode: Mode) =>
    post<{ rating: Rating; received: string[]; simulated: boolean; ms: number }>('rate/received', { hand, direction, pass, received, mode }),
};
