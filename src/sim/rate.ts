/** Simulation ratings (the "deep check"): play many deals of this exact hand, in parallel. */
import { runTasks, defaultThreads } from './pool.js';
import { Outcome, RatingChunk, runRatingChunk } from './rate-sim.js';
import { summarize, SimRating } from './summary.js';
export { summarize, type SimRating };
import { PassDirection } from '../engine/rules.js';

export interface SimRequest {
  dealt: number[]; direction: PassDirection; myPass: number[]; received: number[] | null;
  deals: number; playBot: string; oppPassBot: string; seed: number; threads?: number; heroBot?: string;
}

export async function rateBySimulation(req: SimRequest): Promise<SimRating> {
  const threads = req.threads ?? defaultThreads();
  const slow = [req.playBot, req.oppPassBot, req.heroBot ?? ''].some(b => b.startsWith('ismcts'));
  const chunk = slow ? Math.max(4, Math.ceil(req.deals / (threads * 4))) : Math.max(100, Math.ceil(req.deals / threads));
  const tasks: RatingChunk[] = [];
  for (let s = 0; s < req.deals; s += chunk) {
    tasks.push({ kind: 'rate', dealt: req.dealt, direction: req.direction, myPass: req.myPass, received: req.received,
      deals: Math.min(chunk, req.deals - s), seed: req.seed * 7919 + s, playBot: req.playBot, oppPassBot: req.oppPassBot, heroBot: req.heroBot });
  }
  const outs = tasks.length === 1 || threads <= 1
    ? tasks.map(runRatingChunk)
    : await runTasks<Outcome[]>(tasks, threads);
  return summarize(outs.flat());
}
