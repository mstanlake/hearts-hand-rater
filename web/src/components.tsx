import { useEffect, useState } from 'react';
import { Rating, Choice } from './api';
import { ALL_CARDS, SUITS, SYMBOL, SUIT_NAME, isRed, rankLabel, sortCards, suitOf, label } from './cards';

// ---------- cards ----------

export function CardTile(p: { card: string; selected?: boolean; highlight?: boolean; faded?: boolean; small?: boolean; onClick?: () => void; title?: string }) {
  const cls = ['card', isRed(p.card) ? 'red' : 'black', p.selected && 'selected', p.highlight && 'highlight', p.faded && 'faded', p.small && 'small', p.onClick && 'clickable']
    .filter(Boolean).join(' ');
  const body = (<><span className="rank">{rankLabel(p.card)}</span><span className="pip">{SYMBOL[suitOf(p.card)]}</span></>);
  return p.onClick
    ? <button type="button" className={cls} onClick={p.onClick} aria-pressed={p.selected} aria-label={label(p.card)} title={p.title}>{body}</button>
    : <span className={cls} aria-label={label(p.card)}>{body}</span>;
}

export function Hand(p: { cards: string[]; selected?: string[]; highlight?: string[]; faded?: string[]; onCard?: (c: string) => void; placeholders?: number }) {
  const sorted = sortCards(p.cards);
  return (
    <div className="hand">
      {SUITS.map(s => {
        const cs = sorted.filter(c => suitOf(c) === s);
        return (
          <div className="suit-group" key={s}>
            {cs.length === 0 && <span className="void-tag" title={`No ${SUIT_NAME[s]}`}>{SYMBOL[s]} void</span>}
            {cs.map(c => (
              <CardTile key={c} card={c} selected={p.selected?.includes(c)} highlight={p.highlight?.includes(c)} faded={p.faded?.includes(c)}
                onClick={p.onCard ? () => p.onCard!(c) : undefined} />
            ))}
          </div>
        );
      })}
      {Array.from({ length: p.placeholders ?? 0 }, (_, i) => <span key={i} className="card placeholder">?</span>)}
    </div>
  );
}

export function MiniCards({ cards }: { cards: string[] }) {
  return <span className="mini-cards">{sortCards(cards).map(c => <CardTile key={c} card={c} small />)}</span>;
}

/** Choose exactly `count` cards from the deck, minus `exclude`. */
export function CardPicker(p: { title: string; count: number; exclude?: string[]; initial?: string[]; onDone: (cards: string[]) => void; onCancel: () => void }) {
  const [sel, setSel] = useState<string[]>(p.initial ?? []);
  const toggle = (c: string) => setSel(s => (s.includes(c) ? s.filter(x => x !== c) : s.length < p.count ? [...s, c] : s));
  return (
    <div className="picker">
      <div className="picker-head">
        <strong>{p.title}</strong>
        <span className={sel.length === p.count ? 'count done' : 'count'}>{sel.length} / {p.count} chosen</span>
      </div>
      {SUITS.map(s => (
        <div className="picker-row" key={s}>
          {ALL_CARDS.filter(c => suitOf(c) === s).map(c => {
            const excluded = p.exclude?.includes(c);
            return excluded ? <CardTile key={c} card={c} small faded /> : <CardTile key={c} card={c} small selected={sel.includes(c)} onClick={() => toggle(c)} />;
          })}
        </div>
      ))}
      <div className="row gap">
        <button className="primary" disabled={sel.length !== p.count} onClick={() => p.onDone(sel)}>Use these cards</button>
        <button onClick={() => setSel([])}>Clear</button>
        <button className="link" onClick={p.onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// ---------- ratings ----------

const pct = (v: number) => `${(v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0)}%`;
const signed = (v: number, digits = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`;
const signedPct = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0)}`;

export function difficulty(percentile: number): { word: string; cls: string } {
  if (percentile >= 90) return { word: 'Very hard', cls: 'd5' };
  if (percentile >= 70) return { word: 'Hard', cls: 'd4' };
  if (percentile >= 30) return { word: 'Average', cls: 'd3' };
  if (percentile >= 10) return { word: 'Easy', cls: 'd2' };
  return { word: 'Very easy', cls: 'd1' };
}

/** Lower is better for every figure except control odds. */
function Delta({ v, kind, good = 'down' }: { v: number; kind: 'pts' | 'pct'; good?: 'down' | 'up' }) {
  if (Math.abs(v) < (kind === 'pts' ? 0.05 : 0.0005)) return <span className="delta">±0</span>;
  const better = good === 'down' ? v < 0 : v > 0;
  return <span className={`delta ${better ? 'better' : 'worse'}`}>{kind === 'pts' ? signed(v) : `${signedPct(v)}%`}</span>;
}

function RangeBar({ r }: { r: Rating }) {
  const x = (v: number) => `${(Math.min(26, Math.max(0, v)) / 26) * 100}%`;
  return (
    <div className="rangebar" aria-label={`Likely range ${r.range[0]} to ${r.range[1]} points`}>
      <div className="track" />
      <div className="span" ref={el => { if (el) { el.style.left = x(r.range[0]); el.style.width = `calc(${x(r.range[1])} - ${x(r.range[0])})`; } }} />
      <div className="marker" ref={el => { if (el) el.style.left = x(r.expectedPoints); }} />
      <div className="ticks"><span>0</span><span>13</span><span>26</span></div>
    </div>
  );
}

export function RatingCard({ title, subtitle, r, base }: { title: string; subtitle?: string; r: Rating; base?: Rating }) {
  const d = difficulty(r.percentile);
  return (
    <section className="panel rating">
      <header>
        <h3>{title}</h3>
        {subtitle && <p className="muted">{subtitle}</p>}
      </header>
      <div className="headline">
        <div className="big">
          <span className="ep">{r.expectedPoints.toFixed(1)}</span>
          <span className="ep-label">expected points{base && <> <Delta v={r.expectedPoints - base.expectedPoints} kind="pts" /></>}</span>
        </div>
        <div className="verdict">
          <span className={`pill ${d.cls}`}>{d.word}</span>
          <span className="muted">harder than {r.percentile}% of hands</span>
          <span className="muted small">
            {r.source === 'simulation' ? `±${r.ci?.toFixed(1)} · live simulation of ${r.deals?.toLocaleString()} deals` : 'fast model estimate'}
          </span>
        </div>
      </div>
      <div className="range-wrap">
        <span className="muted small">Likely range <strong>{r.range[0]}–{r.range[1]}</strong> points (middle 80% of outcomes)</span>
        <RangeBar r={r} />
      </div>
      <dl className="stats">
        <div><dt>Q♠ risk</dt><dd>{pct(r.qsRisk)} {base && <Delta v={r.qsRisk - base.qsRisk} kind="pct" />}</dd></div>
        <div><dt>Expected hearts</dt><dd>{r.expectedHearts.toFixed(1)} {base && <Delta v={r.expectedHearts - base.expectedHearts} kind="pts" />}</dd></div>
        <div><dt>Control odds</dt><dd>{pct(r.controlOdds)} {base && <Delta v={r.controlOdds - base.controlOdds} kind="pct" good="up" />}</dd></div>
        <div><dt>Exposure</dt><dd title="Chance an opponent takes all 26">{pct(r.exposure)} {base && <Delta v={r.exposure - base.exposure} kind="pct" />}</dd></div>
      </dl>
      {r.why.length > 0 && (
        <div className="why">
          <span className="muted small">Why</span>
          {r.why.map(w => <span key={w.label} className={`chip ${w.points > 0 ? 'up' : 'down'}`}>{signed(w.points)} {w.label}</span>)}
        </div>
      )}
      {r.check && (
        <p className={`check ${r.check.agrees ? 'ok' : 'warn'}`}>
          {r.check.agrees ? `Model check: agrees (model ${r.check.modelPoints.toFixed(1)})` : `Unusual hand: the fast model says ${r.check.modelPoints.toFixed(1)}. The simulation is the better guide.`}
        </p>
      )}
    </section>
  );
}

export function OptionCard(p: { name: string; blurb: string; c: Choice; base: Rating; note?: string; onUse: () => void; disabled?: boolean; chosen?: boolean }) {
  const r = p.c.rating;
  return (
    <div className={`option ${p.chosen ? 'chosen' : ''}`}>
      <div className="option-head">
        <strong>{p.name}</strong>
        {p.c.makesVoid && <span className="badge">makes a void</span>}
      </div>
      <p className="muted small blurb">{p.blurb}</p>
      <MiniCards cards={p.c.cards} />
      <dl className="option-stats">
        <div><dt>Exp. points</dt><dd>{r.expectedPoints.toFixed(1)} <Delta v={r.expectedPoints - p.base.expectedPoints} kind="pts" /></dd></div>
        <div><dt>Control</dt><dd>{pct(r.controlOdds)}</dd></div>
        <div><dt>Exposure</dt><dd>{pct(r.exposure)}</dd></div>
      </dl>
      {p.note && <p className="muted small">{p.note}</p>}
      <button className={p.chosen ? 'primary' : ''} disabled={p.disabled} onClick={p.onUse}>{p.chosen ? 'Chosen' : 'Pass these'}</button>
    </div>
  );
}

export function SummaryTable({ cols }: { cols: { name: string; r: Rating }[] }) {
  const rows: [string, (r: Rating) => string][] = [
    ['Expected points', r => r.expectedPoints.toFixed(1)], ['Likely range', r => `${r.range[0]}–${r.range[1]}`],
    ['Harder than', r => `${r.percentile}%`], ['Q♠ risk', r => pct(r.qsRisk)], ['Expected hearts', r => r.expectedHearts.toFixed(1)],
    ['Control odds', r => pct(r.controlOdds)], ['Exposure', r => pct(r.exposure)],
  ];
  return (
    <section className="panel">
      <h3>Summary</h3>
      <div className="table-scroll">
      <table className="summary">
        <thead><tr><th />{cols.map(c => <th key={c.name}>{c.name}</th>)}</tr></thead>
        <tbody>{rows.map(([n, f]) => <tr key={n}><th>{n}</th>{cols.map(c => <td key={c.name}>{f(c.r)}</td>)}</tr>)}</tbody>
      </table>
      </div>
    </section>
  );
}

export function Busy({ label: text }: { label: string }) {
  const [t, setT] = useState(0);
  useEffect(() => { const s = Date.now(); const i = setInterval(() => setT((Date.now() - s) / 1000), 100); return () => clearInterval(i); }, []);
  return <div className="busy" role="status"><span className="spinner" aria-hidden />{text} <span className="muted">{t.toFixed(1)} s</span></div>;
}
