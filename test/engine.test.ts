import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../src/engine/state.js';
import { DEFAULT_RULES, rulesFromJson, passTarget, passSource, Rules } from '../src/engine/rules.js';
import { parseCards, parseCard, Rng, deal, QUEEN_SPADES, suitOf, HEARTS } from '../src/engine/cards.js';
import { applyPasses, combinations } from '../src/engine/pass.js';
import { playHand } from '../src/sim/game.js';
import { BaselineBot } from '../src/bots/baseline.js';
import { SmartBot } from '../src/bots/smart.js';
import { IsmctsBot } from '../src/bots/ismcts.js';
import { Determinizer } from '../src/sim/determinize.js';

const R: Rules = { ...DEFAULT_RULES };
const H = (s: string) => parseCards(s);

// A fixed deal: seat 0 has the 2♣.
function fixedDeal(): number[][] {
  return [
    H('2C 3C 4C 5C 2D 3D 4D 5D 2S 3S 4S 5S 2H'),
    H('6C 7C 8C 9C 6D 7D 8D 9D 6S 7S 8S 9S 3H'),
    H('TC JC QC KC TD JD QD KD TS JS QS KS 4H'),
    H('AC AD AS 5H 6H 7H 8H 9H TH JH QH KH AH'),
  ];
}

test('2♣ holder leads, and must lead the 2♣', () => {
  const g = GameState.fromHands(R, fixedDeal());
  assert.equal(g.turn, 0);
  assert.deepEqual(g.legalMoves(), [parseCard('2C')]);
});

test('must follow suit', () => {
  const g = GameState.fromHands(R, fixedDeal());
  g.play(parseCard('2C'));
  assert.deepEqual(g.legalMoves().map(c => suitOf(c)), [0, 0, 0, 0]);
});

test('no points on the first trick unless only points are held', () => {
  const g = GameState.fromHands(R, fixedDeal());
  g.play(parseCard('2C')); g.play(parseCard('6C')); g.play(parseCard('TC'));
  // Seat 3 has A♣, so must follow.
  assert.deepEqual(g.legalMoves(), [parseCard('AC')]);
  // Now a seat void in clubs with hearts and Q♠ but also other cards.
  const hands = [
    H('2C 3C 4C 5C 2D 3D 4D 5D 2S 3S 4S 5S 6C'),
    H('7C 8C 9C TC 6D 7D 8D 9D 6S 7S 8S 9S JC'),
    H('QS 2H 3H 4H 5H 6H 7H 8H 9H TH JH QH TD'),
    H('QC KC AC AD KD QD JD AS KS JS TS KH AH'),
  ];
  const g2 = GameState.fromHands(R, hands);
  g2.play(parseCard('2C')); g2.play(parseCard('7C'));
  assert.deepEqual(g2.legalMoves(), [parseCard('TD')]);
  // Only point cards left: anything goes.
  const hands3 = [
    H('2C 3C 4C 5C 2D 3D 4D 5D 2S 3S 4S 5S 6C'),
    H('7C 8C 9C TC 6D 7D 8D 9D 6S 7S 8S 9S JC'),
    H('QS 2H 3H 4H 5H 6H 7H 8H 9H TH JH QH KH'),
    H('QC KC AC AD KD QD JD AS KS JS TS TD AH'),
  ];
  const g3 = GameState.fromHands(R, hands3);
  g3.play(parseCard('2C')); g3.play(parseCard('7C'));
  assert.equal(g3.legalMoves().length, 13);
});

test('hearts and Q♠ cannot be led until hearts are broken', () => {
  const hands = [
    H('2C 3C 4C 5C 2D 3D 4D 5D 2S 3S 4S 5S 6C'),
    H('7C 8C 9C TC 6D 7D 8D 9D 6S 7S 8S 9S JC'),
    H('QS 2H 3H 4H 5H 6H 7H 8H 9H TH JH QH TD'),
    H('QC KC AC AD KD QD JD AS KS JS TS KH AH'),
  ];
  const g = GameState.fromHands(R, hands);
  for (const c of ['2C', '7C', 'TD', 'AC']) g.play(parseCard(c)); // seat 3 wins with A♣
  assert.equal(g.turn, 3);
  // Seat 3 holds K♥ A♥ but hearts aren't broken.
  assert.ok(!g.legalMoves().some(c => suitOf(c) === HEARTS));
  // Seat 2 holds Q♠ — check the Q♠ rule by putting seat 2 on lead.
  const g2 = GameState.fromHands(R, hands);
  for (const c of ['2C', '7C', 'TD', 'AC']) g2.play(parseCard(c));
  g2.play(parseCard('AD')); g2.play(parseCard('2D')); g2.play(parseCard('6D'));
  // seat 2 is void in diamonds now (played TD): may not discard? it's not the first trick, so it may play Q♠ as a discard.
  assert.ok(g2.legalMoves().includes(QUEEN_SPADES));
});

test('Q♠ lead requires hearts broken when configured, and is free when not', () => {
  const g = new GameState(R);
  g.hands.set([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, (1 << 10) | 1, 0, 0, 0, 0, 0]); // seat 2: Q♠ and 2♠
  g.trickNum = 3; g.turn = g.leader = 2;
  assert.deepEqual(g.legalMoves(), [parseCard('2S')]);
  const free = rulesFromJson({ queenOfSpadesLeadRequiresBroken: false });
  const g2 = g.clone(); (g2 as any).rules = free;
  assert.equal(g2.legalMoves().length, 2);
});

test('taking control gives 0 to the taker and 26 to everyone else', () => {
  const g = GameState.fromHands(R, fixedDeal());
  g.points.set([26, 0, 0, 0]);
  g.trickNum = 13;
  assert.deepEqual(g.finalScores(), [0, 26, 26, 26]);
});

test('pass directions', () => {
  assert.equal(passTarget(0, 'left'), 1); assert.equal(passSource(0, 'left'), 3);
  assert.equal(passTarget(0, 'right'), 3); assert.equal(passTarget(0, 'across'), 2);
  const d = fixedDeal();
  const out = applyPasses(d, d.map(h => h.slice(0, 3)), 'left');
  assert.ok(out[1].includes(d[0][0]) && out[0].includes(d[3][0]));
  assert.equal(combinations(d[0], 3).length, 286);
});

test('every bot plays 300 random hands legally, and points always total 26', () => {
  const rng = new Rng(42);
  const bots = [new BaselineBot(), new SmartBot(), new BaselineBot(), new SmartBot()];
  for (let i = 0; i < 300; i++) {
    const r = playHand(bots, R, (['left', 'right', 'across', 'hold'] as const)[i % 4], rng);
    assert.equal(r.seats.reduce((s, x) => s + x.points, 0), 26);
  }
});

test('ISMCTS plays legally', () => {
  const rng = new Rng(3);
  const I = new IsmctsBot({ iterations: 100, passWorlds: 10 });
  for (let i = 0; i < 6; i++) {
    const r = playHand([I, new SmartBot(), I, new SmartBot()], R, 'left', rng);
    assert.equal(r.seats.reduce((s, x) => s + x.points, 0), 26);
  }
});

test('sampled hidden hands respect counts, voids and known passed cards', () => {
  const rng = new Rng(9);
  const hands = deal(rng);
  const g = GameState.fromHands(R, hands);
  g.voids[2] = 1 << HEARTS;
  const passed = hands[1].slice(0, 3);
  const det = new Determinizer(g, 0, { seat: 0, direction: 'left', passedTo: 1, passedCards: passed, receivedFrom: 3, receivedCards: [] });
  const w = new GameState(R);
  for (let i = 0; i < 200; i++) {
    det.sample(rng, w);
    for (let p = 1; p < 4; p++) assert.equal(w.handSize(p), 13);
    assert.equal(w.hands[2 * 4 + HEARTS], 0);
    for (const c of passed) assert.ok((w.hands[4 + suitOf(c)] >> (c % 13)) & 1);
    assert.deepEqual(Array.from(w.hands.slice(0, 4)), Array.from(g.hands.slice(0, 4)));
  }
});
