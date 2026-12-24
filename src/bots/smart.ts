/** Smart heuristic bot: the heuristic policy (with control and defense modes) as a stand-alone player. Fast. */
import { Bot, PassRequest, SeatKnowledge } from './types.js';
import { GameState } from '../engine/state.js';
import { Rng } from '../engine/cards.js';
import { heuristicMove, heuristicPass, PLAY_TUNING, PlayTuning } from './heuristic.js';

export class SmartBot implements Bot {
  readonly name: string;
  private legal = new Int32Array(4);
  private tuning: PlayTuning | null;
  /** tuning: optional overrides of PLAY_TUNING for this bot only (for experiments). */
  constructor(tuning: Partial<PlayTuning> | null = null) {
    this.tuning = tuning ? { ...PLAY_TUNING, ...tuning } : null;
    this.name = tuning ? `smart${JSON.stringify(tuning)}` : 'smart';
  }
  choosePass(req: PassRequest): number[] { return heuristicPass(req.hand, req.rules.passCount); }
  chooseCard(g: GameState, _k: SeatKnowledge, rng: Rng): number {
    g.legalMasks(this.legal);
    if (!this.tuning) return heuristicMove(g, this.legal, rng);
    const saved = { ...PLAY_TUNING };
    Object.assign(PLAY_TUNING, this.tuning);
    try { return heuristicMove(g, this.legal, rng); } finally { Object.assign(PLAY_TUNING, saved); }
  }
}
