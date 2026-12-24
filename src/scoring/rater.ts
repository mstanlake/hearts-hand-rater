/**
 * Rating service: the three ratings for a hand (as dealt, after your pass, after receiving),
 * pass recommendations, and the simulated incoming pass.
 */
import { ModelFile, FastRating, rateFast } from './model.js';
import { HandContext } from './features.js';
import { combinations } from '../engine/pass.js';
import { PassDirection, Rules, passSource } from '../engine/rules.js';
import { Rng, newDeck } from '../engine/cards.js';
import { simulatePass } from '../bots/ismcts.js';
import { heuristicPass } from '../bots/heuristic.js';

export const dealtContext = (dealt: number[], direction: PassDirection): HandContext =>
  ({ stage: 'dealt', cards: dealt, passed: [], direction });
export const passedContext = (dealt: number[], pass: number[], direction: PassDirection): HandContext =>
  ({ stage: 'passed', cards: dealt.filter(c => !pass.includes(c)), passed: pass, direction });
export const receivedContext = (dealt: number[], pass: number[], received: number[], direction: PassDirection): HandContext =>
  ({ stage: 'received', cards: [...dealt.filter(c => !pass.includes(c)), ...received], passed: pass, direction });

export interface PassOption { cards: number[]; rating: FastRating }

/** Rate every possible pass with the fast scorer. Sorted safest first. */
export function rateAllPasses(model: ModelFile, dealt: number[], direction: PassDirection, k = 3): PassOption[] {
  return combinations(dealt, k)
    .map(cards => ({ cards, rating: rateFast(model, passedContext(dealt, cards, direction)) }))
    .sort((a, b) => a.rating.expectedPoints - b.rating.expectedPoints);
}

export interface Recommendations { safest: PassOption; control: PassOption; all: PassOption[] }

export function recommendPasses(model: ModelFile, dealt: number[], direction: PassDirection, rules: Rules): Recommendations {
  const all = rateAllPasses(model, dealt, direction, rules.passCount);
  const control = [...all].sort((a, b) => b.rating.controlOdds - a.rating.controlOdds || a.rating.expectedPoints - b.rating.expectedPoints)[0];
  return { safest: all[0], control, all };
}

/**
 * Simulate the cards you receive: deal the passer a random hand from the cards you can't see,
 * and let the bot choose its pass ("strong" = simulation pass, "quick" = heuristic pass).
 */
export function simulateIncoming(dealt: number[], direction: PassDirection, rules: Rules, rng: Rng, strength: 'strong' | 'quick' = 'strong'): { from: number; cards: number[] } {
  const pool = rng.shuffle(newDeck().filter(c => !dealt.includes(c)));
  const passerHand = pool.slice(0, 13);
  const from = passSource(0, direction);
  const cards = strength === 'strong' ? simulatePass(passerHand, from, direction, rules, rng).best : heuristicPass(passerHand, rules.passCount);
  return { from, cards };
}
