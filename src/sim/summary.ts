/** Summing up simulated outcomes into a rating (no Node dependencies, so the browser can use it too). */
import { Outcome } from './rate-sim.js';

export interface SimRating {
  deals: number;
  expectedPoints: number;    // mean points, control outcomes excluded
  stdErr: number;
  range: [number, number];   // middle 80%, control excluded
  qsRisk: number;
  expectedHearts: number;
  controlOdds: number;
  exposure: number;
  meanScore: number;         // mean score including control outcomes
}

export function summarize(o: Outcome[]): SimRating {
  const nc = o.filter(x => x.ctrl === 0);
  const pts = nc.map(x => x.points).sort((a, b) => a - b);
  const mean = pts.reduce((s, v) => s + v, 0) / Math.max(1, pts.length);
  const sd = Math.sqrt(pts.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, pts.length - 1));
  const qs = nc.filter(x => x.qs).length / Math.max(1, nc.length);
  return {
    deals: o.length,
    expectedPoints: mean,
    stdErr: sd / Math.sqrt(Math.max(1, pts.length)),
    range: [pts[Math.floor(pts.length * 0.1)] ?? 0, pts[Math.floor(pts.length * 0.9)] ?? 0],
    qsRisk: qs,
    expectedHearts: nc.reduce((s, x) => s + x.hearts, 0) / Math.max(1, nc.length),
    controlOdds: o.filter(x => x.ctrl === 1).length / o.length,
    exposure: o.filter(x => x.ctrl === -1).length / o.length,
    meanScore: o.reduce((s, x) => s + x.score, 0) / o.length,
  };
}
