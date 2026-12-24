import { Bot, SeatKnowledge } from '../bots/types.js';
import { GameState } from '../engine/state.js';
import { PassDirection, Rules, passSource, passTarget } from '../engine/rules.js';
import { Rng, deal } from '../engine/cards.js';
import { applyPasses } from '../engine/pass.js';

export interface SeatResult {
  dealt: number[];
  passed: number[];
  received: number[];
  points: number;       // raw points taken
  score: number;        // after control rule
  hearts: number;
  tookQS: boolean;
}

export interface HandResult {
  direction: PassDirection;
  seats: SeatResult[];
  controlTaker: number; // -1 if none
}

export interface PlayOptions {
  /** Fixed dealt hands (else random). */
  hands?: number[][];
  /** Fixed passes per seat (null entries = bot decides). */
  passes?: (number[] | null)[];
  /** Called on each card, for display. */
  onPlay?: (seat: number, c: number, g: GameState) => void;
}

export function playHand(bots: Bot[], rules: Rules, dir: PassDirection, rng: Rng, opts: PlayOptions = {}): HandResult {
  const dealt = opts.hands ?? deal(rng);
  const passes: number[][] = [[], [], [], []];
  if (dir !== 'hold') {
    for (let p = 0; p < 4; p++) {
      const fixed = opts.passes?.[p];
      passes[p] = fixed ?? bots[p].choosePass({ seat: p, hand: [...dealt[p]], direction: dir, rules, rng });
      validatePass(dealt[p], passes[p], rules.passCount);
    }
  }
  const hands = applyPasses(dealt, passes, dir);
  const knowledge: SeatKnowledge[] = [0, 1, 2, 3].map(p => ({
    seat: p, direction: dir,
    passedTo: passTarget(p, dir), passedCards: passes[p],
    receivedFrom: passSource(p, dir), receivedCards: dir === 'hold' ? [] : passes[passSource(p, dir)],
  }));
  const g = GameState.fromHands(rules, hands);
  while (!g.isTerminal) {
    const p = g.turn;
    const c = bots[p].chooseCard(g, knowledge[p], rng);
    if (!g.isLegal(c)) throw new Error(`Bot ${bots[p].name} (seat ${p}) made illegal play ${c}`);
    g.play(c);
    opts.onPlay?.(p, c, g);
  }
  const scores = g.finalScores();
  return {
    direction: dir,
    controlTaker: g.controlTaker(),
    seats: [0, 1, 2, 3].map(p => ({
      dealt: dealt[p], passed: passes[p], received: knowledge[p].receivedCards,
      points: g.points[p], score: scores[p], hearts: g.hearts[p], tookQS: g.qsTaker === p,
    })),
  };
}

function validatePass(hand: number[], pass: number[], n: number): void {
  if (pass.length !== n || new Set(pass).size !== n || pass.some(c => !hand.includes(c)))
    throw new Error(`Invalid pass ${pass} from hand ${hand}`);
}
