/** Small, dependency-free fitting tools: ridge OLS, forward selection, logistic regression, gradient-boosted trees. */

export function solveSPD(A: number[][], b: number[]): number[] {
  // Cholesky decomposition of a symmetric positive-definite matrix.
  const n = b.length;
  const L = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) L[i][i] = Math.sqrt(Math.max(s, 1e-12));
      else L[i][j] = s / L[j][j];
    }
  }
  const y = new Array(n).fill(0);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}

/** Gram matrix of [1, X] and the cross product with y, for fast subset regressions. */
export function gram(X: number[][], y: number[], w?: number[]) {
  const p = X[0].length + 1;
  const G = Array.from({ length: p }, () => new Array(p).fill(0));
  const c = new Array(p).fill(0);
  let yy = 0, n = 0;
  const row = new Array(p);
  for (let i = 0; i < X.length; i++) {
    const wi = w ? w[i] : 1;
    row[0] = 1;
    for (let j = 1; j < p; j++) row[j] = X[i][j - 1];
    for (let a = 0; a < p; a++) {
      const ra = row[a] * wi;
      if (ra === 0) continue;
      c[a] += ra * y[i];
      for (let b = a; b < p; b++) G[a][b] += ra * row[b];
    }
    yy += wi * y[i] * y[i]; n += wi;
  }
  for (let a = 0; a < p; a++) for (let b = 0; b < a; b++) G[a][b] = G[b][a];
  return { G, c, yy, n };
}

/** Ridge OLS on a subset of features using a precomputed Gram matrix. Returns [intercept, ...weights] and SSE. */
export function olsSubset(gr: ReturnType<typeof gram>, feats: number[], ridge = 1e-3) {
  const idx = [0, ...feats.map(f => f + 1)];
  const A = idx.map((a, i) => idx.map((b, j) => gr.G[a][b] + (i === j && i > 0 ? ridge * gr.n : 0)));
  const bb = idx.map(a => gr.c[a]);
  const beta = solveSPD(A, bb);
  // SSE = yy - 2 beta'c + beta' G beta
  let sse = gr.yy;
  for (let i = 0; i < idx.length; i++) {
    sse -= 2 * beta[i] * bb[i];
    for (let j = 0; j < idx.length; j++) sse += beta[i] * beta[j] * gr.G[idx[i]][idx[j]];
  }
  return { beta, sse };
}

/** Greedy forward selection of up to k features, minimising SSE. */
export function forwardSelect(gr: ReturnType<typeof gram>, candidates: number[], k: number, minGain = 0): number[] {
  const chosen: number[] = [];
  let curSse = olsSubset(gr, []).sse;
  while (chosen.length < k) {
    let best = -1, bestSse = curSse;
    for (const f of candidates) {
      if (chosen.includes(f)) continue;
      const { sse } = olsSubset(gr, [...chosen, f]);
      if (sse < bestSse) { bestSse = sse; best = f; }
    }
    if (best < 0 || (curSse - bestSse) / gr.n < minGain) break;
    chosen.push(best);
    curSse = bestSse;
  }
  return chosen;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** L2-regularised logistic regression by Newton's method. Returns [intercept, ...weights]. */
export function logistic(X: number[][], y: number[], feats: number[], ridge = 1e-4, iters = 25): number[] {
  const p = feats.length + 1;
  let beta = new Array(p).fill(0);
  const mean = y.reduce((s, v) => s + v, 0) / y.length;
  beta[0] = Math.log(Math.max(mean, 1e-6) / Math.max(1 - mean, 1e-6));
  const row = new Array(p);
  for (let it = 0; it < iters; it++) {
    const H = Array.from({ length: p }, () => new Array(p).fill(0));
    const g = new Array(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      row[0] = 1;
      for (let j = 0; j < feats.length; j++) row[j + 1] = X[i][feats[j]];
      let z = 0;
      for (let j = 0; j < p; j++) z += beta[j] * row[j];
      const mu = sigmoid(z);
      const wgt = Math.max(mu * (1 - mu), 1e-9);
      for (let a = 0; a < p; a++) {
        if (row[a] === 0) continue;
        g[a] += (y[i] - mu) * row[a];
        for (let b = a; b < p; b++) H[a][b] += wgt * row[a] * row[b];
      }
    }
    for (let a = 0; a < p; a++) { for (let b = 0; b < a; b++) H[a][b] = H[b][a]; if (a > 0) { H[a][a] += ridge * X.length; g[a] -= ridge * X.length * beta[a]; } }
    const step = solveSPD(H, g);
    // Step-halving line search on the penalised log-likelihood (plain Newton can overshoot on rare outcomes).
    const ll = (b: number[]) => {
      let s = 0;
      for (let i = 0; i < X.length; i++) {
        let z = b[0];
        for (let j = 0; j < feats.length; j++) z += b[j + 1] * X[i][feats[j]];
        s += y[i] ? -Math.log1p(Math.exp(-z)) : -Math.log1p(Math.exp(z));
      }
      for (let j = 1; j < p; j++) s -= 0.5 * ridge * X.length * b[j] * b[j];
      return s;
    };
    const cur = ll(beta);
    let t = 1, next = beta;
    for (let h = 0; h < 30; h++, t /= 2) {
      next = beta.map((b, j) => b + t * step[j]);
      if (ll(next) >= cur - 1e-9) break;
    }
    let maxStep = 0;
    for (let j = 0; j < p; j++) maxStep = Math.max(maxStep, Math.abs(next[j] - beta[j]));
    beta = next;
    if (maxStep < 1e-7) break;
  }
  return beta;
}

export function logisticPredict(beta: number[], feats: number[], x: number[]): number {
  let z = beta[0];
  for (let j = 0; j < feats.length; j++) z += beta[j + 1] * x[feats[j]];
  return sigmoid(z);
}

export function linearPredict(beta: number[], feats: number[], x: number[]): number {
  let z = beta[0];
  for (let j = 0; j < feats.length; j++) z += beta[j + 1] * x[feats[j]];
  return z;
}

// ---------------- Gradient-boosted regression trees ----------------

/** A tree node: leaf if f < 0. Stored flat for compact JSON. */
export interface Tree { f: number[]; t: number[]; l: number[]; r: number[]; v: number[] }
export interface Gbt { base: number; lr: number; trees: Tree[] }

export interface GbtOptions { trees: number; depth: number; lr: number; minLeaf: number; subsample: number; bins: number; seed: number }

/** Quantile bin edges per feature (features here are mostly small integers, so few distinct values). */
function makeBins(X: number[][], maxBins: number): number[][] {
  const p = X[0].length;
  const edges: number[][] = [];
  for (let j = 0; j < p; j++) {
    const vals = Array.from(new Set(X.map(r => r[j]))).sort((a, b) => a - b);
    if (vals.length <= maxBins) { edges.push(vals.slice(0, -1).map((v, i) => (v + vals[i + 1]) / 2)); continue; }
    const sorted = X.map(r => r[j]).sort((a, b) => a - b);
    const e: number[] = [];
    for (let b = 1; b < maxBins; b++) { const v = sorted[Math.floor((b * sorted.length) / maxBins)]; if (!e.length || v > e[e.length - 1]) e.push(v); }
    edges.push(e);
  }
  return edges;
}

export function trainGbt(X: number[][], y: number[], o: GbtOptions, log?: (s: string) => void): Gbt {
  const n = X.length, p = X[0].length;
  const edges = makeBins(X, o.bins);
  // Binned matrix: B[j][i] = bin index of row i, feature j.
  const B = edges.map((e, j) => { const col = new Uint8Array(n); for (let i = 0; i < n; i++) { let b = 0; const v = X[i][j]; while (b < e.length && v > e[b]) b++; col[i] = b; } return col; });
  const base = y.reduce((s, v) => s + v, 0) / n;
  const pred = new Float64Array(n).fill(base);
  const res = new Float64Array(n);
  let seed = o.seed >>> 0;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const trees: Tree[] = [];
  for (let t = 0; t < o.trees; t++) {
    for (let i = 0; i < n; i++) res[i] = y[i] - pred[i];
    const rows: number[] = [];
    for (let i = 0; i < n; i++) if (rand() < o.subsample) rows.push(i);
    const tree: Tree = { f: [], t: [], l: [], r: [], v: [] };
    const build = (idx: number[], depth: number): number => {
      const id = tree.f.length;
      tree.f.push(-1); tree.t.push(0); tree.l.push(-1); tree.r.push(-1);
      let sum = 0; for (const i of idx) sum += res[i];
      tree.v.push(idx.length ? sum / idx.length : 0);
      if (depth >= o.depth || idx.length < 2 * o.minLeaf) return id;
      let bestGain = 0, bestF = -1, bestB = -1;
      const total = sum, cnt = idx.length;
      for (let j = 0; j < p; j++) {
        const nb = edges[j].length + 1;
        if (nb < 2) continue;
        const hs = new Float64Array(nb), hc = new Float64Array(nb);
        const col = B[j];
        for (const i of idx) { hs[col[i]] += res[i]; hc[col[i]]++; }
        let ls = 0, lc = 0;
        for (let b = 0; b < nb - 1; b++) {
          ls += hs[b]; lc += hc[b];
          const rc = cnt - lc;
          if (lc < o.minLeaf || rc < o.minLeaf) continue;
          const rs = total - ls;
          const gain = (ls * ls) / lc + (rs * rs) / rc - (total * total) / cnt;
          if (gain > bestGain) { bestGain = gain; bestF = j; bestB = b; }
        }
      }
      if (bestF < 0) return id;
      const thr = edges[bestF][bestB];
      const L: number[] = [], R: number[] = [];
      for (const i of idx) (B[bestF][i] <= bestB ? L : R).push(i);
      tree.f[id] = bestF; tree.t[id] = thr;
      tree.l[id] = build(L, depth + 1);
      tree.r[id] = build(R, depth + 1);
      return id;
    };
    build(rows, 0);
    // Leaf values over all rows (not just the subsample) would cost another pass; subsample means are fine.
    for (let i = 0; i < n; i++) pred[i] += o.lr * treeValue(tree, X[i]);
    trees.push(tree);
    if (log && (t + 1) % 50 === 0) {
      let mse = 0; for (let i = 0; i < n; i++) mse += (y[i] - pred[i]) ** 2;
      log(`    tree ${t + 1}/${o.trees}  train RMSE ${Math.sqrt(mse / n).toFixed(3)}`);
    }
  }
  return { base, lr: o.lr, trees: trees.map(roundTree) };
}

function roundTree(t: Tree): Tree { return { ...t, t: t.t.map(x => +x.toFixed(4)), v: t.v.map(x => +x.toFixed(4)) }; }

function treeValue(t: Tree, x: number[]): number {
  let n = 0;
  while (t.f[n] >= 0) n = x[t.f[n]] <= t.t[n] ? t.l[n] : t.r[n];
  return t.v[n];
}

export function gbtPredict(m: Gbt, x: number[]): number {
  let s = m.base;
  for (const t of m.trees) s += m.lr * treeValue(t, x);
  return s;
}
