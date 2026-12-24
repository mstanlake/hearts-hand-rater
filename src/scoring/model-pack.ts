/**
 * A smaller encoding of the model file for the browser (about half the size of model.json).
 * Each tree is stored as one flat list of [feature, value, right child] per node, in the same pre-order as the
 * fitted tree: a split node keeps its threshold (left child is always the next node), a leaf (feature -1) keeps its
 * value. Unpacking rebuilds exactly the same trees, so predictions are identical.
 */
import type { Gbt, Tree } from './fitmath.js';
import type { ModelFile } from './model.js';

interface PackedGbt { base: number; lr: number; trees: number[][] }

function packTree(t: Tree): number[] {
  const out: number[] = [];
  t.f.forEach((f, i) => out.push(f, f >= 0 ? t.t[i] : t.v[i], f >= 0 ? t.r[i] : 0));
  return out;
}

function unpackTree(p: number[]): Tree {
  const n = p.length / 3;
  const t: Tree = { f: new Array(n), t: new Array(n), l: new Array(n), r: new Array(n), v: new Array(n) };
  for (let i = 0; i < n; i++) {
    const f = p[3 * i], x = p[3 * i + 1];
    t.f[i] = f;
    if (f >= 0) { t.t[i] = x; t.l[i] = i + 1; t.r[i] = p[3 * i + 2]; t.v[i] = 0; }
    else { t.t[i] = 0; t.l[i] = -1; t.r[i] = -1; t.v[i] = x; }
  }
  return t;
}

const mapGbts = <A, B>(m: any, f: (g: A) => B): any => ({
  ...m,
  stages: Object.fromEntries(Object.entries(m.stages).map(([k, st]: [string, any]) => [k, {
    ...st,
    models: Object.fromEntries(Object.entries(st.models).map(([n, g]) => [n, f(g as A)])),
    correction: st.correction && Object.fromEntries(Object.entries(st.correction).map(([n, g]) => [n, f(g as A)])),
  }])),
});

export function packModel(m: ModelFile): unknown {
  for (const st of Object.values(m.stages))
    for (const g of [...Object.values(st.models), ...Object.values(st.correction ?? {})])
      for (const t of g.trees) t.f.forEach((f, i) => { if (f >= 0 && t.l[i] !== i + 1) throw new Error('Tree is not in pre-order; cannot pack'); });
  return mapGbts<Gbt, PackedGbt>(m, g => ({ base: g.base, lr: g.lr, trees: g.trees.map(packTree) }));
}

export function unpackModel(p: any): ModelFile {
  return mapGbts<PackedGbt, Gbt>(p, g => ({ base: g.base, lr: g.lr, trees: g.trees.map(unpackTree) }));
}
