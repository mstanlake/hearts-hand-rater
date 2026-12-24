import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { parseCards, Rng, deal } from '../src/engine/cards.js';
import { packModel, unpackModel } from '../src/scoring/model-pack.js';
import { extractFeatures, FEATURES } from '../src/scoring/features.js';
import { loadModel, defaultModelPath } from '../src/scoring/model-file.js';
import { dealtContext, passedContext, recommendPasses } from '../src/scoring/rater.js';
import { rateFast } from '../src/scoring/model.js';
import { DEFAULT_RULES } from '../src/engine/rules.js';
import { logistic, solveSPD } from '../src/scoring/fitmath.js';

test('feature vector matches definitions', () => {
  const x = extractFeatures({ stage: 'dealt', cards: parseCards('QS 2S AH KH QH 2C 3C 4C 5D 6D 7D 8D 9D'), passed: [], direction: 'left' });
  assert.equal(x.length, FEATURES.length);
  const f = (n: string) => x[FEATURES.findIndex(d => d.name === n)];
  assert.equal(f('qs'), 1); assert.equal(f('qsBare'), 1); assert.equal(f('topHearts'), 3); assert.equal(f('dirLeft'), 1);
});

test('house-style pass adds a protecting low card to a high-heart pass', async () => {
  const { groupStylePass, plainPass } = await import('../src/bots/heuristic.js');
  const hand = parseCards('AH KH QH 7H 3H KC 8C 2C QD 7D 4D 9S 3S');
  assert.deepEqual([...plainPass(hand)].sort(), parseCards('AH KH QH').sort());
  assert.deepEqual([...groupStylePass(hand)].sort(), parseCards('AH KH 3H').sort());
});

test('linear solver and logistic regression recover known values', () => {
  assert.deepEqual(solveSPD([[2, 0], [0, 4]], [2, 8]).map(v => +v.toFixed(6)), [1, 2]);
  let s = 1; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const X: number[][] = [], y: number[] = [];
  for (let i = 0; i < 20000; i++) { const v = r() * 10; X.push([v]); y.push(r() < 1 / (1 + Math.exp(-(-4 + 0.6 * v))) ? 1 : 0); }
  const b = logistic(X, y, [0]);
  assert.ok(Math.abs(b[0] + 4) < 0.3 && Math.abs(b[1] - 0.6) < 0.05, `got ${b}`);
});

function tryModel() { try { return existsSync(defaultModelPath()) ? loadModel() : null; } catch { return null; } }
const fitted = tryModel();

test('fitted model rates hands sensibly', { skip: !fitted && 'no up-to-date model fitted yet' }, () => {
  const m = fitted!;
  const easy = rateFast(m, dealtContext(parseCards('2C 3C 4C 2D 3D 4D 5D 2S 3S 4S 2H 3H 4H'), 'left'));
  const hard = rateFast(m, dealtContext(parseCards('AC KC QC AD KD QD AS KS QS AH KH QH JH'), 'left'));
  assert.ok(easy.expectedPoints < hard.expectedPoints);
  for (const r of [easy, hard]) {
    assert.ok(r.qsRisk >= 0 && r.qsRisk <= 1 && r.controlOdds >= 0 && r.controlOdds <= 1);
    assert.ok(r.range[0] <= r.range[1]);
  }
  const hand = parseCards('QS 4S AH JH 9H 3H KC 8C 2C QD 7D 4D AS');
  const recs = recommendPasses(m, hand, 'left', DEFAULT_RULES);
  assert.equal(recs.all.length, 286);
  assert.ok(recs.safest.rating.expectedPoints <= recs.all[100].rating.expectedPoints);
  const passQ = rateFast(m, passedContext(hand, parseCards('QS AS AH'), 'left'));
  const keepQ = rateFast(m, passedContext(hand, parseCards('2C 4D 3H'), 'left'));
  assert.ok(passQ.qsRisk < keepQ.qsRisk, 'passing the Q♠ should lower Q♠ risk');
});

test('packed model (browser build) rates exactly like model.json', () => {
  const m = tryModel();
  if (!m) return;
  const packed = JSON.parse(JSON.stringify(packModel(m)));
  const u = unpackModel(packed);
  const rng = new Rng(7);
  for (let i = 0; i < 300; i++) {
    const hand = deal(rng)[0];
    const pass = hand.slice(0, 3);
    for (const ctx of [dealtContext(hand, 'left'), passedContext(hand, pass, 'across')]) {
      assert.deepEqual(rateFast(u, ctx), rateFast(m, ctx));
    }
  }
});
