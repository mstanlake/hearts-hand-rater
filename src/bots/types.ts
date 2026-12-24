import { GameState } from '../engine/state.js';
import { PassDirection, Rules } from '../engine/rules.js';
import { Rng } from '../engine/cards.js';

/** What a seat privately knows beyond public play: the pass it made and the cards it got. */
export interface SeatKnowledge {
  seat: number;
  direction: PassDirection;
  passedTo: number;        // seat (== seat on hold)
  passedCards: number[];
  receivedFrom: number;
  receivedCards: number[];
}

export interface PassRequest {
  seat: number;
  hand: number[];
  direction: PassDirection;
  rules: Rules;
  rng: Rng;
}

export interface Bot {
  readonly name: string;
  choosePass(req: PassRequest): number[];
  /**
   * Choose a card. `state` is the true game state; a bot must only read its own hand
   * (state.hands for seat state.turn) and public fields (played, trick, points, voids, heartsBroken).
   */
  chooseCard(state: GameState, knowledge: SeatKnowledge, rng: Rng): number;
}
