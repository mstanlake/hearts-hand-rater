import { PassDirection, passTarget } from './rules.js';

/** Apply passes. passes[p] = cards p gives away. Returns new hands (does not mutate). */
export function applyPasses(hands: number[][], passes: number[][], dir: PassDirection): number[][] {
  if (dir === 'hold') return hands.map(h => [...h]);
  const out = hands.map((h, p) => h.filter(c => !passes[p].includes(c)));
  for (let p = 0; p < 4; p++) out[passTarget(p, dir)].push(...passes[p]);
  return out;
}

/** All 3-card (or k-card) combinations of a hand. */
export function combinations<T>(arr: T[], k: number): T[][] {
  const out: T[][] = [];
  const cur: T[] = [];
  const rec = (start: number) => {
    if (cur.length === k) { out.push([...cur]); return; }
    for (let i = start; i <= arr.length - (k - cur.length); i++) { cur.push(arr[i]); rec(i + 1); cur.pop(); }
  };
  rec(0);
  return out;
}

export function directionForHand(handIndex: number, rotation: PassDirection[]): PassDirection {
  return rotation[handIndex % rotation.length];
}
