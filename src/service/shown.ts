/** The figures every rating shows, whatever produced them (live simulation or the fast model). */
import { FastRating } from '../scoring/model.js';
import { SimRating } from '../sim/summary.js';

/** The figures every rating screen shows, whatever produced them. */
export interface Shown {
  source: 'simulation' | 'model';
  expectedPoints: number;
  ci?: number;              // 95% half-width for a simulation
  deals?: number;
  range: [number, number];
  percentile: number;
  qsRisk: number;
  expectedHearts: number;
  controlOdds: number;
  exposure: number;
  why: FastRating['why'];
  check: { modelPoints: number; agrees: boolean } | null;
}

export function fromSim(s: SimRating, fast: FastRating, percentile: number, margin: number): Shown {
  return {
    source: 'simulation', expectedPoints: s.expectedPoints, ci: 1.96 * s.stdErr, deals: s.deals, range: s.range, percentile,
    qsRisk: s.qsRisk, expectedHearts: s.expectedHearts, controlOdds: s.controlOdds, exposure: s.exposure, why: fast.why,
    check: { modelPoints: fast.expectedPoints, agrees: Math.abs(fast.expectedPoints - s.expectedPoints) <= margin },
  };
}
export function fromModel(f: FastRating): Shown {
  return { source: 'model', expectedPoints: f.expectedPoints, range: f.range, percentile: f.percentile, qsRisk: f.qsRisk,
    expectedHearts: f.expectedHearts, controlOdds: f.controlOdds, exposure: f.exposure, why: f.why, check: null };
}

