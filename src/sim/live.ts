/**
 * Live simulation: the headline rating. Each rating deals the unseen cards at random thousands of times,
 * runs the pass (opponents pass in house style) and plays the hand out, in parallel across a persistent pool.
 */
import { Outcome, RatingChunk } from './rate-sim.js';
import { summarize, SimRating } from './summary.js';
import { PassDirection } from '../engine/rules.js';

/** Anything that runs rating tasks in parallel: Node worker threads (sim/pool.ts) or browser Web Workers (web/src/engine). */
export interface TaskPool {
  readonly size: number;
  run<T>(tasks: RatingChunk[], onResult?: (r: T, done: number) => void): Promise<T[]>;
}

export interface LiveConfig {
  playBot: string;      // bot for the other three seats
  heroBot: string;      // bot for your seat
  oppPassBot: string;   // how opponents pass ("smart" = house style)
  deals: number;        // deals per rating
  passDeals: number;    // deals per finalist when comparing passes
  screen?: { bot: string; deals: number; finalists: number }; // quick first round over all candidate passes
}

/** Quick screening bots: fast, and used to shortlist passes. */
export const LIVE_QUICK: LiveConfig = { playBot: 'smart', heroBot: 'smart', oppPassBot: 'smart', deals: 4000, passDeals: 1500 };
/** Default: light search bots in every seat (see data/eval/compare-live.log for the accuracy/speed tradeoff). */
export const LIVE_DEFAULT: LiveConfig = { playBot: 'ismcts:100', heroBot: 'ismcts:100', oppPassBot: 'smart', deals: 400, passDeals: 200,
  screen: { bot: 'smart', deals: 1500, finalists: 4 } };
/** Deep check: the full-strength search bot. */
export const LIVE_DEEP: LiveConfig = { playBot: 'ismcts:1000', heroBot: 'ismcts:1000', oppPassBot: 'smart', deals: 400, passDeals: 150,
  screen: { bot: 'smart', deals: 1500, finalists: 4 } };

export class LiveRater {
  constructor(readonly pool: TaskPool, readonly cfg: LiveConfig = LIVE_DEFAULT) {}

  private chunks(deals: number): number[] {
    const n = Math.min(this.pool.size * 2, Math.max(1, Math.ceil(deals / 50)));
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(Math.floor(((i + 1) * deals) / n) - Math.floor((i * deals) / n));
    return out.filter(x => x > 0);
  }

  private task(dealt: number[], direction: PassDirection, myPass: number[], received: number[] | null, deals: number, seed: number,
               bots: { playBot: string; heroBot: string } = this.cfg): RatingChunk {
    return { kind: 'rate', dealt, direction, myPass, received, deals, seed,
      playBot: bots.playBot, heroBot: bots.heroBot, oppPassBot: this.cfg.oppPassBot };
  }

  async rate(dealt: number[], direction: PassDirection, myPass: number[], received: number[] | null, seed: number, deals = this.cfg.deals): Promise<SimRating> {
    const tasks = this.chunks(deals).map((d, i) => this.task(dealt, direction, myPass, received, d, seed * 1009 + i));
    return summarize((await this.pool.run<Outcome[]>(tasks)).flat());
  }

  /**
   * Rate several passes on the same sampled deals (same seeds), so differences between passes are not
   * swamped by luck of the deal.
   */
  async ratePasses(dealt: number[], direction: PassDirection, passes: number[][], seed: number, deals = this.cfg.passDeals,
                   bots: { playBot: string; heroBot: string } = this.cfg): Promise<SimRating[]> {
    const sizes = this.chunks(deals);
    const tasks: RatingChunk[] = [];
    passes.forEach(p => sizes.forEach((d, i) => tasks.push(this.task(dealt, direction, p, null, d, seed * 1009 + i, bots))));
    const res = await this.pool.run<Outcome[]>(tasks);
    return passes.map((_, k) => summarize(res.slice(k * sizes.length, (k + 1) * sizes.length).flat()));
  }

  /** Quick first round over many passes (screening bots), if this config has one. */
  async screenPasses(dealt: number[], direction: PassDirection, passes: number[][], seed: number): Promise<SimRating[] | null> {
    const sc = this.cfg.screen;
    if (!sc) return null;
    return this.ratePasses(dealt, direction, passes, seed, sc.deals, { playBot: sc.bot, heroBot: sc.bot });
  }
}
