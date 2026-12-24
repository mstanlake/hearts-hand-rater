/**
 * Information Set Monte Carlo Tree Search (single-observer ISMCTS, Cowling et al. 2012).
 * Each iteration samples a hidden deal consistent with what this seat knows, walks the shared
 * tree with UCB (counting how often each move was available), expands one move, finishes the
 * hand with the heuristic policy, and backs up each player's utility.
 *
 * Utility is 1 - score/26 with the control rule applied, so going for control, and stopping
 * an opponent's control attempt, both come out of the search itself.
 */
import { Bot, PassRequest, SeatKnowledge } from './types.js';
import { GameState } from '../engine/state.js';
import { Rng, card, popcount, lowBit, newDeck } from '../engine/cards.js';
import { Rules, totalPoints, PassDirection } from '../engine/rules.js';
import { heuristicMove, heuristicPass, rankPassCandidates } from './heuristic.js';
import { Determinizer } from '../sim/determinize.js';
import { applyPasses } from '../engine/pass.js';

class Node {
  children: Node[] = [];
  visits = 0;
  avail = 0;
  reward = 0;
  constructor(public move: number, public player: number, public parent: Node | null) {}
}

export interface IsmctsOptions {
  iterations: number;     // per decision
  exploration: number;    // UCB constant
  passWorlds: number;     // playouts per pass candidate (first round)
  passCandidates: number; // defensive candidates considered
  passControlCandidates: number;
}

export const DEFAULT_ISMCTS: IsmctsOptions = {
  iterations: 300,
  exploration: 0.7,
  passWorlds: 40,
  passCandidates: 12,
  passControlCandidates: 4,
};

export function utility(scores: number[], p: number, rules: Rules): number {
  const tot = totalPoints(rules);
  if (rules.control.scoring === 'subtract26') return (tot - scores[p]) / (2 * tot);
  return 1 - scores[p] / tot;
}

export class IsmctsBot implements Bot {
  readonly name: string;
  readonly opts: IsmctsOptions;
  private legal = new Int32Array(4);
  private world: GameState | null = null;

  constructor(opts: Partial<IsmctsOptions> = {}) {
    this.opts = { ...DEFAULT_ISMCTS, ...opts };
    this.name = `ismcts${this.opts.iterations}`;
  }

  chooseCard(g: GameState, k: SeatKnowledge, rng: Rng): number {
    g.legalMasks(this.legal);
    let n = 0;
    for (let s = 0; s < 4; s++) n += popcount(this.legal[s]);
    if (n === 1) { for (let s = 0; s < 4; s++) if (this.legal[s]) return card(s, lowBit(this.legal[s])); }
    return this.search(g, k, rng);
  }

  private search(rootState: GameState, k: SeatKnowledge, rng: Rng): number {
    const me = rootState.turn;
    const det = new Determinizer(rootState, me, k);
    const root = new Node(-1, -1, null);
    const w = this.world ?? (this.world = new GameState(rootState.rules));
    const legal = this.legal;
    const rules = rootState.rules;
    const c = this.opts.exploration;
    const untried: number[] = [];
    for (let it = 0; it < this.opts.iterations; it++) {
      det.sample(rng, w);
      let node = root;
      // Selection
      while (!w.isTerminal) {
        w.legalMasks(legal);
        untried.length = 0;
        let best: Node | null = null, bestU = -Infinity;
        for (let s = 0; s < 4; s++) {
          let m = legal[s];
          while (m) {
            const r = lowBit(m); m &= m - 1;
            const mv = s * 13 + r;
            let child: Node | null = null;
            for (const ch of node.children) if (ch.move === mv) { child = ch; break; }
            if (!child) { untried.push(mv); continue; }
            child.avail++;
            const u = child.reward / child.visits + c * Math.sqrt(Math.log(child.avail) / child.visits);
            if (u > bestU) { bestU = u; best = child; }
          }
        }
        if (untried.length) break;
        w.play(best!.move);
        node = best!;
      }
      // Expansion
      if (!w.isTerminal && untried.length) {
        const mv = untried[rng.int(untried.length)];
        const child = new Node(mv, w.turn, node);
        child.avail = 1;
        node.children.push(child);
        w.play(mv);
        node = child;
      }
      // Playout
      while (!w.isTerminal) { w.legalMasks(legal); w.play(heuristicMove(w, legal, rng)); }
      const scores = w.finalScores();
      // Backpropagation
      for (let n: Node | null = node; n && n !== root; n = n.parent) { n.visits++; n.reward += utility(scores, n.player, rules); }
      root.visits++;
    }
    let best = root.children[0];
    for (const ch of root.children) if (ch.visits > best.visits) best = ch;
    return best.move;
  }

  choosePass(req: PassRequest): number[] {
    return simulatePass(req.hand, req.seat, req.direction, req.rules, req.rng, this.opts).best;
  }
}

export interface PassEvaluation {
  cards: number[];
  meanScore: number;     // mean score including control outcomes
  worlds: number;
}

/**
 * Choose a pass by simulation: candidates come from the heuristic ranking (defensive and control sets);
 * each is played out over the same sampled deals (common random numbers), then the best few get more deals.
 */
export function simulatePass(hand: number[], seat: number, dir: PassDirection, rules: Rules, rng: Rng,
                             opts: IsmctsOptions = DEFAULT_ISMCTS): { best: number[]; evals: PassEvaluation[] } {
  if (dir === 'hold') return { best: [], evals: [] };
  const cands = rankPassCandidates(hand, rules.passCount, opts.passCandidates, opts.passControlCandidates);
  const evals: PassEvaluation[] = cands.map(cards => ({ cards, meanScore: 0, worlds: 0 }));
  const others = newDeck().filter(c => !hand.includes(c));
  const legal = new Int32Array(4);
  const runWorlds = (subset: PassEvaluation[], n: number) => {
    for (let i = 0; i < n; i++) {
      const sh = rng.shuffle(others.slice());
      const dealt: number[][] = [[], [], [], []];
      let k = 0;
      for (let p = 0; p < 4; p++) dealt[p] = p === seat ? hand : sh.slice(k * 13, (k++) * 13 + 13);
      const oppPasses = dealt.map((h, p) => (p === seat ? [] : heuristicPass(h, rules.passCount)));
      const seed = (rng.next() * 2 ** 32) >>> 0;
      for (const e of subset) {
        oppPasses[seat] = e.cards;
        const g = GameState.fromHands(rules, applyPasses(dealt, oppPasses, dir));
        const prng = new Rng(seed);
        while (!g.isTerminal) { g.legalMasks(legal); g.play(heuristicMove(g, legal, prng)); }
        const sc = g.finalScores()[seat];
        e.meanScore = (e.meanScore * e.worlds + sc) / (e.worlds + 1);
        e.worlds++;
      }
    }
  };
  runWorlds(evals, opts.passWorlds);
  evals.sort((a, b) => a.meanScore - b.meanScore);
  const top = evals.slice(0, Math.min(5, evals.length));
  runWorlds(top, opts.passWorlds * 2);
  top.sort((a, b) => a.meanScore - b.meanScore);
  return { best: top[0].cards, evals: [...top, ...evals.slice(top.length)] };
}
