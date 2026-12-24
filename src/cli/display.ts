import { SUIT_SYMBOLS, RANK_CHARS, suitOf, rankOf, sortForDisplay, HEARTS, DIAMONDS } from '../engine/cards.js';

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (code: string) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
export const c = {
  bold: wrap('1'), dim: wrap('2'), red: wrap('31'), green: wrap('32'), yellow: wrap('33'), cyan: wrap('36'), magenta: wrap('35'),
};

export function cardStr(card: number): string {
  const s = RANK_CHARS[rankOf(card)].replace('T', '10') + SUIT_SYMBOLS[suitOf(card)];
  return suitOf(card) === HEARTS || suitOf(card) === DIAMONDS ? c.red(s) : s;
}
export const cardsStr = (cards: number[]) => sortForDisplay(cards).map(cardStr).join(' ');
const visibleLen = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '').length;
export const padV = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - visibleLen(s)));

export function handStr(cards: number[], highlight: number[] = []): string {
  const by: number[][] = [[], [], [], []];
  for (const x of sortForDisplay(cards)) by[suitOf(x)].push(x);
  return by.map((cs, s) => {
    const sym = s === HEARTS || s === DIAMONDS ? c.red(SUIT_SYMBOLS[s]) : SUIT_SYMBOLS[s];
    const ranks = cs.map(x => { const r = RANK_CHARS[rankOf(x)].replace('T', '10'); return highlight.includes(x) ? c.bold(c.cyan(r)) : r; });
    return `${sym} ${ranks.join(' ') || c.dim('—')}`;
  }).join('    ');
}

export const pct = (p: number) => `${(p * 100).toFixed(p < 0.1 && p > 0 ? 1 : 0)}%`;
export const signed = (v: number, digits = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(digits);
export const signedPct = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0);

function difficultyWord(percentile: number): string {
  if (percentile >= 90) return c.red('very hard');
  if (percentile >= 70) return c.yellow('hard');
  if (percentile >= 30) return 'average';
  if (percentile >= 10) return c.green('easy');
  return c.green('very easy');
}

export type { Shown } from '../service/shown.js';
export { fromSim, fromModel } from '../service/shown.js';
import type { Shown } from '../service/shown.js';

export function ratingBlock(title: string, r: Shown): string[] {
  const L: string[] = [c.bold(title)];
  const src = r.source === 'simulation' ? c.dim(`   ±${r.ci!.toFixed(1)}, live simulation of ${r.deals!.toLocaleString()} deals`) : c.dim('   fast model estimate');
  L.push(`  Expected points   ${c.bold(r.expectedPoints.toFixed(1).padStart(5))}   ${difficultyWord(r.percentile)}, harder than ${Math.round(r.percentile)}% of hands${src}`);
  L.push(`  Likely range      ${`${r.range[0]}–${r.range[1]}`.padStart(5)}   middle 80% of outcomes`);
  L.push(`  Q♠ risk           ${pct(r.qsRisk).padStart(5)}   expected hearts ${r.expectedHearts.toFixed(1)}`);
  L.push(`  Control odds      ${pct(r.controlOdds).padStart(5)}   exposure ${pct(r.exposure)} (an opponent takes control)`);
  if (r.why.length) L.push(`  Why               ${r.why.map(w => `${w.label} (${signed(w.points)})`).join('; ')}`);
  if (r.check) L.push(`  Model check       ${r.check.agrees ? c.green('Agrees') + c.dim(` (model ${r.check.modelPoints.toFixed(1)})`) : c.yellow(`Unusual hand: the fast model says ${r.check.modelPoints.toFixed(1)}`) + c.dim('  (the simulation is the better guide; --deep for a full check)')}`);
  return L;
}

export function summaryTable(cols: { name: string; r: Shown }[]): string[] {
  const rows: [string, (r: Shown) => string, (r: Shown, p: Shown) => string][] = [
    ['Expected points', r => r.expectedPoints.toFixed(1), (r, p) => signed(r.expectedPoints - p.expectedPoints)],
    ['Likely range', r => `${r.range[0]}–${r.range[1]}`, () => ''],
    ['Harder than', r => `${Math.round(r.percentile)}%`, (r, p) => signed(r.percentile - p.percentile, 0)],
    ['Q♠ risk', r => pct(r.qsRisk), (r, p) => signedPct(r.qsRisk - p.qsRisk)],
    ['Expected hearts', r => r.expectedHearts.toFixed(1), (r, p) => signed(r.expectedHearts - p.expectedHearts)],
    ['Control odds', r => pct(r.controlOdds), (r, p) => signedPct(r.controlOdds - p.controlOdds)],
    ['Exposure', r => pct(r.exposure), (r, p) => signedPct(r.exposure - p.exposure)],
    ['Model check', r => (r.check ? (r.check.agrees ? 'Agrees' : 'Unusual') : '—'), () => ''],
  ];
  const w = 22;
  const L = [c.bold('  ' + ''.padEnd(17) + cols.map(x => x.name.padEnd(w)).join(''))];
  for (const [label, f, d] of rows) {
    let line = '  ' + label.padEnd(17);
    cols.forEach((col, i) => {
      const delta = i > 0 ? d(col.r, cols[i - 1].r) : '';
      line += (f(col.r) + (delta ? ` (${delta})` : '')).padEnd(w);
    });
    L.push(line);
  }
  return L;
}
