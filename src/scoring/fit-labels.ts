/**
 * Fit the fast model from live-simulation labels (see sim/labels.ts). Each label is a hand's averaged
 * simulation result, so targets carry far less noise than single played-out deals.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { LabelRow } from '../sim/labels.js';
import { FEATURES, FEATURE_INDEX, HandContext, Stage, extractFeatures } from './features.js';
import { forwardSelect, gram, olsSubset, linearPredict, trainGbt, gbtPredict, Gbt } from './fitmath.js';
import { ModelFile, StageModel } from './model.js';

export function contextOf(r: LabelRow): HandContext {
  const kept = r.dealt.filter(c => !r.pass.includes(c));
  if (r.dir === 'hold') return { stage: 'received', cards: r.dealt, passed: [], direction: 'hold' };
  if (r.stage === 'dealt') return { stage: 'dealt', cards: r.dealt, passed: [], direction: r.dir };
  if (r.stage === 'passed') return { stage: 'passed', cards: kept, passed: r.pass, direction: r.dir };
  return { stage: 'received', cards: [...kept, ...(r.received ?? [])], passed: r.pass, direction: r.dir };
}

export function loadLabels(file: string): LabelRow[] {
  return readFileSync(file, 'utf8').split('\n').filter(l => l.trim()).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
}

export function fitFromLabels(o: { input: string; hifi?: string; out: string; terms: number; trees: number; live: string; log: (s: string) => void }): ModelFile {
  const rows = loadLabels(o.input);
  const hifi = o.hifi && existsSync(o.hifi) ? loadLabels(o.hifi).filter(r => r.lo) : [];
  if (hifi.length) o.log(`Correction layer: ${hifi.length} paired labels from ${o.hifi}`);
  const hands = new Set(rows.map(r => r.dealt.join())).size;
  o.log(`Loaded ${rows.length} labels for ${hands} hands from ${o.input}`);
  const stages: Record<string, StageModel> = {};
  const dealtEps: number[] = [];
  for (const stage of ['dealt', 'passed', 'received'] as Stage[]) {
    const ex = rows.filter(r => (r.dir === 'hold' ? 'received' : r.stage) === stage).map((r, i) => ({ r, x: extractFeatures(contextOf(r)), test: i % 10 === 0 }));
    const tr = ex.filter(e => !e.test), te = ex.filter(e => e.test);
    o.log(`\n[${stage}] ${tr.length} train / ${te.length} test hands`);
    const X = tr.map(e => e.x);
    const dirFeats = ['dirLeft', 'dirRight', 'dirAcross', 'dirHold'].map(n => FEATURE_INDEX[n]);
    const passFeats = ['passedQs', 'passedAk', 'passedHighHearts', 'passedLow', 'passVoid', 'passProtect'].map(n => FEATURE_INDEX[n]);
    let cands = FEATURES.map((_, i) => i).filter(i => i !== FEATURE_INDEX.ctrlPot && !FEATURES[i].detail && !dirFeats.includes(i));
    if (stage === 'dealt') cands = cands.filter(i => !passFeats.includes(i));
    cands.push(...(stage === 'received' ? dirFeats : dirFeats.filter(f => f !== FEATURE_INDEX.dirHold)));
    // Models for every figure, from the bulk (quick-bot) labels.
    const opts = { trees: o.trees, depth: 5, lr: 0.05, minLeaf: 30, subsample: 0.7, bins: 32, seed: 11 };
    const fit = (name: string, f: (r: LabelRow) => number): Gbt => { o.log(`  model: ${name}`); return trainGbt(X, tr.map(e => f(e.r)), opts); };
    const models = { ep: fit('expected points', r => r.ep), qs: fit('Q♠ risk', r => r.qs), ctrl: fit('control odds', r => r.ctrl),
      exp: fit('exposure', r => r.exp), p10: fit('range low', r => r.p10), p90: fit('range high', r => r.p90) };
    const keys = ['ep', 'qs', 'ctrl', 'exp', 'p10', 'p90'] as const;
    // Correction layer from paired labels: target = (rating bots) − (quick bots) on the same hand and stage.
    const hx = hifi.filter(r => (r.dir === 'hold' ? 'received' : r.stage) === stage).map((r, i) => ({ r, x: extractFeatures(contextOf(r)), test: i % 8 === 0 }));
    let correction: StageModel['correction'];
    if (hx.length >= 100) {
      const htr = hx.filter(e => !e.test);
      const copts = { trees: 150, depth: 3, lr: 0.05, minLeaf: 25, subsample: 0.8, bins: 24, seed: 13 };
      const loOf = (r: LabelRow, k: typeof keys[number]) => (r.lo as any)[k] as number;
      const hiOf = (r: LabelRow, k: typeof keys[number]) => (r as any)[k] as number;
      correction = Object.fromEntries(keys.map(k => [k, trainGbt(htr.map(e => e.x), htr.map(e => hiOf(e.r, k) - loOf(e.r, k)), copts)])) as any;
      o.log(`  correction layer trained on ${htr.length} paired hands`);
    }
    const predict = (k: typeof keys[number], x: number[]) => gbtPredict(models[k], x) + (correction ? gbtPredict(correction[k], x) : 0);
    // Formula (readable; used for "Why"), fitted to the final model's view of each bulk hand.
    const y = tr.map(e => predict('ep', e.x));
    const gr = gram(X, y);
    const sel = forwardSelect(gr, cands, o.terms);
    const { beta } = olsSubset(gr, sel, 1e-4);
    o.log(`  formula terms: ${sel.map(f => FEATURES[f].name).join(', ')}`);
    // Held-out accuracy: against bulk labels, and against the rating-bot labels where we have them.
    const mae = (e: number[]) => e.reduce((s, v) => s + Math.abs(v), 0) / e.length;
    const within = (e: number[]) => e.filter(v => Math.abs(v) <= 1).length / e.length;
    const base = (x: number[]) => gbtPredict(models.ep, x);
    const mErr = te.map(e => base(e.x) - e.r.ep);
    const hte = hx.filter(e => e.test);
    const test: Record<string, number> = {
      quickModelMAE: mae(mErr), quickModelWithin1: within(mErr),
      labelSE: Math.sqrt(te.reduce((s, e) => s + e.r.se ** 2, 0) / te.length),
      ctrlMAE: te.reduce((s, e) => s + Math.abs(gbtPredict(models.ctrl, e.x) - e.r.ctrl), 0) / te.length,
    };
    o.log(`  vs quick-bot labels (held out): avg error ${test.quickModelMAE.toFixed(2)} (${(test.quickModelWithin1 * 100).toFixed(0)}% within ±1), label noise SE ${test.labelSE.toFixed(2)}`);
    if (hte.length) {
      const e0 = hte.map(e => base(e.x) - e.r.ep), e1 = hte.map(e => predict('ep', e.x) - e.r.ep), ef = hte.map(e => linearPredict(beta, sel, e.x) - e.r.ep);
      Object.assign(test, { searchN: hte.length, searchSE: Math.sqrt(hte.reduce((s, e) => s + e.r.se ** 2, 0) / hte.length),
        noCorrectionMAE: mae(e0), modelMAE: mae(e1), modelWithin1: within(e1), formulaMAE: mae(ef), formulaWithin1: within(ef) });
      o.log(`  vs search-bot labels (${hte.length} held out, label SE ${test.searchSE.toFixed(2)}): model ${test.modelMAE.toFixed(2)} (${(test.modelWithin1 * 100).toFixed(0)}% within ±1), without correction ${test.noCorrectionMAE.toFixed(2)}, formula ${test.formulaMAE.toFixed(2)}`);
    }
    stages[stage] = {
      formula: { feats: sel, beta: beta.map(b => +b.toFixed(4)) }, models, correction,
      means: FEATURES.map((_, j) => +(X.reduce((s, x) => s + x[j], 0) / X.length).toFixed(4)),
      test: Object.fromEntries(Object.entries(test).map(([k, v]) => [k, +v.toFixed(4)])),
    };
    for (const e of ex) if (stage === 'dealt' || e.r.dir === 'hold') dealtEps.push(predict('ep', e.x));
  }
  dealtEps.sort((a, b) => a - b);
  const model: ModelFile = {
    kind: 'distilled',
    version: new Date().toISOString().slice(0, 10) + '-L' + hands,
    createdAt: new Date().toISOString(),
    source: { file: o.input, hands, rows: rows.length, live: o.live,
      ...(hifi.length ? { correction: { file: o.hifi!, hands: new Set(hifi.map(r => r.dealt.join())).size, bot: 'ismcts:100' } } : {}) },
    featureNames: FEATURES.map(f => f.name),
    stages: stages as Record<Stage, StageModel>,
    percentiles: Array.from({ length: 101 }, (_, i) => +dealtEps[Math.min(dealtEps.length - 1, Math.floor((i / 100) * dealtEps.length))].toFixed(3)),
    unusualMargin: 1.5,
  };
  mkdirSync(dirname(o.out), { recursive: true });
  writeFileSync(o.out, JSON.stringify(model));
  o.log(`\nWrote ${o.out}`);
  return model;
}
