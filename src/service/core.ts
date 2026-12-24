/** Rating logic shared by the CLI and the web API. */
import { Rng, suitOf } from '../engine/cards.js';
import { PassDirection, Rules } from '../engine/rules.js';
import { ModelFile, rateFast, percentileOf } from '../scoring/model.js';
import { passedContext, receivedContext, rateAllPasses } from '../scoring/rater.js';
import { groupStylePass, plainPass, rankPassCandidates } from '../bots/heuristic.js';
import { LiveRater } from '../sim/live.js';
import { Shown, fromSim, fromModel } from './shown.js';

export interface RateCtx { rules: Rules; model: ModelFile; rng: Rng; live: LiveRater | null }

/** Rate one stage: live simulation as the headline (unless --fast), model and formula alongside. */
export async function rateStage(x: RateCtx, dealt: number[], direction: PassDirection, pass: number[], received: number[] | null): Promise<Shown> {
  const ctx = direction === 'hold' ? receivedContext(dealt, [], [], 'hold')
    : received ? receivedContext(dealt, pass, received, direction) : passedContext(dealt, pass, direction);
  const fast = rateFast(x.model, ctx);
  if (!x.live) return fromModel(fast);
  const s = await x.live.rate(dealt, direction, pass, received, x.rng.int(1e9));
  return fromSim(s, fast, percentileOf(x.model.percentiles, s.expectedPoints), x.model.unusualMargin);
}

export interface PassChoice { name: string; cards: number[]; r: Shown }

/** Does this pass empty a club, diamond or spade suit? */
export function makesVoid(dealt: number[], pass: number[]): boolean {
  return [0, 1, 2].some(s => { const n = dealt.filter(c => suitOf(c) === s).length; return n > 0 && pass.filter(c => suitOf(c) === s).length === n; });
}

/** Shortlist passes with the model, then compare them by live simulation on the same deals. */
export async function passOptions(x: RateCtx, dealt: number[], direction: PassDirection): Promise<{ safest: PassChoice; control: PassChoice; house: PassChoice; all: PassChoice[] }> {
  const byModel = rateAllPasses(x.model, dealt, direction, x.rules.passCount);
  const list: number[][] = [];
  const key = (p: number[]) => [...p].sort((a, b) => a - b).join();
  const add = (p: number[]) => { if (!list.some(q => key(q) === key(p))) list.push(p); };
  byModel.slice(0, 10).forEach(p => add(p.cards));
  [...byModel].sort((a, b) => b.rating.controlOdds - a.rating.controlOdds).slice(0, 3).forEach(p => add(p.cards));
  add(groupStylePass(dealt)); add(plainPass(dealt));
  rankPassCandidates(dealt, x.rules.passCount, 0, 0, 3).forEach(add);
  byModel.filter(p => makesVoid(dealt, p.cards)).slice(0, 3).forEach(p => add(p.cards));
  let opts: PassChoice[];
  const house = groupStylePass(dealt);
  if (x.live) {
    // Round 1: quick bots over every candidate. Round 2: the rating bots on the finalists, same deals for each.
    let finalists = list;
    const screen = await x.live.screenPasses(dealt, direction, list, x.rng.int(1e9));
    if (screen) {
      const idx = list.map((_, i) => i);
      const byEp = [...idx].sort((a, b) => screen[a].expectedPoints - screen[b].expectedPoints);
      const byCtrl = [...idx].sort((a, b) => screen[b].controlOdds - screen[a].controlOdds || screen[a].expectedPoints - screen[b].expectedPoints);
      finalists = [];
      const addF = (p: number[]) => { if (!finalists.some(q => key(q) === key(p))) finalists.push(p); };
      byEp.slice(0, x.live.cfg.screen!.finalists).forEach(i => addF(list[i]));
      addF(list[byCtrl[0]]);
      addF(house);
      // The quick bots undervalue voids (data/eval/voids.log), so the best void-making pass always gets a full rating.
      const voidIdx = byEp.find(i => makesVoid(dealt, list[i]));
      if (voidIdx !== undefined) addF(list[voidIdx]);
    }
    const sims = await x.live.ratePasses(dealt, direction, finalists, x.rng.int(1e9));
    opts = finalists.map((cards, i) => {
      const fast = rateFast(x.model, passedContext(dealt, cards, direction));
      return { name: '', cards, r: fromSim(sims[i], fast, percentileOf(x.model.percentiles, sims[i].expectedPoints), x.model.unusualMargin) };
    });
  } else {
    opts = list.map(cards => ({ name: '', cards, r: fromModel(rateFast(x.model, passedContext(dealt, cards, direction))) }));
  }
  const safest = [...opts].sort((a, b) => a.r.expectedPoints - b.r.expectedPoints)[0];
  const control = [...opts].sort((a, b) => b.r.controlOdds - a.r.controlOdds || a.r.expectedPoints - b.r.expectedPoints)[0];
  return { safest, control, house: opts.find(p => key(p.cards) === key(house))!, all: opts };
}

