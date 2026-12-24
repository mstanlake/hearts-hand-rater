/** The fitted model file and the code that applies it (shared by the CLI and the browser). */
import { Gbt, gbtPredict, linearPredict } from './fitmath.js';
import { FEATURES, HandContext, Stage, extractFeatures } from './features.js';

export interface LinearPart { feats: number[]; beta: number[] }
export interface StageModel {
  formula: LinearPart;                 // readable formula for expected points (used for "Why")
  models: { ep: Gbt; qs: Gbt; ctrl: Gbt; exp: Gbt; p10: Gbt; p90: Gbt };
  /** Optional correction layer: (rating bots) − (quick bots), learned from paired labels; added to models. */
  correction?: { ep: Gbt; qs: Gbt; ctrl: Gbt; exp: Gbt; p10: Gbt; p90: Gbt };
  means: number[];                     // feature means (for "Why" contributions)
  test: Record<string, number>;
}
export interface ModelFile {
  kind: 'distilled';
  version: string;
  createdAt: string;
  source: { file: string; hands: number; rows: number; live: string; correction?: { file: string; hands: number; bot: string } };
  featureNames: string[];
  stages: Record<Stage, StageModel>;
  percentiles: number[];               // 101 quantiles of live-simulation expected points over dealt hands
  unusualMargin: number;
}

export interface FastRating {
  stage: Stage;
  expectedPoints: number;   // model (trained on live-simulation results)
  formulaPoints: number;    // readable formula
  range: [number, number];
  percentile: number;       // share of dealt hands that are easier (0..100)
  qsRisk: number;
  expectedHearts: number;
  controlOdds: number;
  exposure: number;
  why: { label: string; points: number }[];
}

/** Check a parsed model file was fitted on this build's features. */
export function checkModel(m: ModelFile, where = 'the model file'): ModelFile {
  if (m.featureNames.join() !== FEATURES.map(f => f.name).join())
    throw new Error(`Model at ${where} was fitted on a different feature set. Re-run "npm run hearts -- fit".`);
  return m;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Hold rounds collapse to the "received" model with direction hold. */
function stageFor(ctx: HandContext): Stage { return ctx.direction === 'hold' ? 'received' : ctx.stage; }

export function rateFast(model: ModelFile, ctx: HandContext): FastRating {
  const sm = model.stages[stageFor(ctx)];
  const x = extractFeatures(ctx);
  const pred = (k: keyof StageModel['models']) => gbtPredict(sm.models[k], x) + (sm.correction ? gbtPredict(sm.correction[k], x) : 0);
  const ep = Math.max(0, pred('ep'));
  const qs = clamp01(pred('qs'));
  const lo = Math.max(0, Math.round(pred('p10')));
  const hi = Math.min(26, Math.max(lo, Math.round(pred('p90'))));
  return {
    stage: ctx.stage,
    expectedPoints: ep,
    formulaPoints: Math.max(0, linearPredict(sm.formula.beta, sm.formula.feats, x)),
    range: [lo, hi],
    percentile: percentileOf(model.percentiles, ep),
    qsRisk: qs,
    expectedHearts: Math.max(0, ep - 13 * qs),
    controlOdds: clamp01(pred('ctrl')),
    exposure: clamp01(pred('exp')),
    why: whyTerms(sm, x),
  };
}

export function percentileOf(q: number[], v: number): number {
  if (v <= q[0]) return 0;
  if (v >= q[q.length - 1]) return 100;
  for (let i = 1; i < q.length; i++) if (v <= q[i]) { const t = (v - q[i - 1]) / Math.max(1e-9, q[i] - q[i - 1]); return (i - 1 + t) * (100 / (q.length - 1)); }
  return 100;
}

/** Largest formula terms moving this hand's points, relative to an average hand. */
function whyTerms(sm: StageModel, x: number[]): { label: string; points: number }[] {
  const terms = sm.formula.feats.map((f, j) => ({ f, points: sm.formula.beta[j + 1] * (x[f] - sm.means[f]) }));
  const named = terms.filter(t => !FEATURES[t.f].name.startsWith('dir')).sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return named.slice(0, 3).filter(t => Math.abs(t.points) >= 0.3).map(t => ({ label: describe(t.f, x[t.f], sm.means[t.f]), points: t.points }));
}

const plural = (v: number, one: string, many = one + 's') => `${v} ${v === 1 ? one : many}`;
/** A short natural phrase for a feature value, e.g. "Q♠ with ≤1 low spade", "4 low hearts". */
export function describe(f: number, v: number, mean = 0): string {
  const name = FEATURES[f].name;
  const yes = v > 0;
  switch (name) {
    case 'qs': return yes ? 'holding the Q♠' : 'no Q♠';
    case 'qsBare': return yes ? 'Q♠ with ≤1 low spade' : 'no bare Q♠';
    case 'qsShort': return yes ? 'Q♠ with only 2 low spades' : 'Q♠ not short';
    case 'qsGuards': return plural(v, 'low spade') + ' guarding the Q♠';
    case 'as': return yes ? 'holding the A♠' : 'no A♠';
    case 'ks': return yes ? 'holding the K♠' : 'no K♠';
    case 'akBare': return yes ? 'A♠/K♠ with ≤1 low spade' : 'no bare A♠/K♠';
    case 'akShort': return yes ? 'A♠/K♠ with only 2 low spades' : 'no short A♠/K♠';
    case 'akWithQ': return yes ? 'A♠/K♠ together with the Q♠' : 'no A♠/K♠ with the Q♠';
    case 'spadeLen': return plural(v, 'spade');
    case 'lowSpades': return plural(v, 'low spade');
    case 'heartLen': return plural(v, 'heart');
    case 'lowHearts': return plural(v, 'low heart') + ' (2–6)';
    case 'midHearts': return plural(v, 'middle heart') + ' (7–10)';
    case 'highHearts': return plural(v, 'high heart') + ' (J–A)';
    case 'topHearts': return yes ? `top ${plural(v, 'heart')} from the A` : 'no A♥';
    case 'heartsNoLow': return yes ? `${plural(v, 'heart')} and none low` : 'a low heart to duck with';
    case 'voids': return yes ? plural(v, 'void') : 'no voids';
    case 'singletons': return plural(v, 'singleton');
    case 'doubletons': return plural(v, 'doubleton');
    case 'minorVoid': return yes ? 'a club or diamond void' : 'no club/diamond void';
    case 'aces': return plural(v, 'ace');
    case 'kings': return plural(v, 'king');
    case 'queensJacks': return plural(v, 'queen/jack', 'queens/jacks');
    case 'highMinor': return plural(v, 'high club/diamond', 'high clubs/diamonds') + ' (Q–A)';
    case 'stuckHigh': return plural(v, 'high club/diamond', 'high clubs/diamonds') + ' with no low card beside';
    case 'exits': return plural(v, 'low exit card') + ' (2–5)';
    case 'avgRank': return v >= mean ? 'high cards overall' : 'low cards overall';
    case 'highLoad': return v > mean ? 'a very high hand' : 'no run of very high cards';
    case 'highCards': return plural(v, 'card') + ' J or higher';
    case 'longSuit': return `longest suit ${v}`;
    case 'shortMinorHigh': return plural(v, 'high card') + ' in a short club/diamond suit';
    case 'shortest': return v === 0 ? 'a void' : `shortest suit ${v}`;
    case 'voidable': return yes ? `a side suit you can void (${v === 1 ? '1 card' : v + ' cards'})` : 'no side suit short enough to void';
    case 'has2c': return yes ? 'the 2♣ (a wasted low card)' : 'no 2♣';
    case 'ctrlPot': return v >= mean ? 'strong running cards' : 'few running cards';
    case 'runSuit': return yes ? 'a long suit headed by A-K' : 'no long A-K suit';
    case 'passedQs': return yes ? 'passing the Q♠' : 'keeping the Q♠';
    case 'passedAk': return yes ? `passing ${plural(v, 'top spade')}` : 'no top spades passed';
    case 'passedHighHearts': return yes ? `passing ${plural(v, 'high heart')}` : 'no high hearts passed';
    case 'passedLow': return yes ? `passing ${plural(v, 'low card')}` : 'no low cards passed';
    case 'passVoid': return yes ? 'a void made by the pass' : 'no void made by the pass';
    case 'passProtect': return yes ? 'a protecting low card in the pass' : 'no protecting low card';
    default: return FEATURES[f].label;
  }
}

const BINARY = new Set(['qs', 'qsBare', 'qsShort', 'as', 'ks', 'minorVoid', 'has2c', 'runSuit', 'passedQs', 'passVoid', 'passProtect', 'dirLeft', 'dirRight', 'dirAcross', 'dirHold']);

/** The formula as readable lines, for display. */
export function formulaLines(sm: StageModel): string[] {
  const lines = [`  start at ${sm.formula.beta[0].toFixed(2)}`];
  sm.formula.feats.map((f, j) => ({ f, w: sm.formula.beta[j + 1] }))
    .sort((a, b) => Math.abs(b.w) - Math.abs(a.w))
    .forEach(({ f, w }) => lines.push(`  ${w >= 0 ? '+' : '−'}${Math.abs(w).toFixed(2).padStart(5)}  ${BINARY.has(FEATURES[f].name) ? 'if' : 'per'} ${FEATURES[f].label}`));
  return lines;
}
