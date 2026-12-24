import { useEffect, useRef, useState } from 'react';
import { api, Direction, Mode, HandResult, Rating } from './api';
import { sameCards } from './cards';
import { HowItWorks } from './HowItWorks';
import { Busy, CardPicker, Hand, MiniCards, OptionCard, RatingCard, SummaryTable } from './components';

const DIRS: { v: Direction; label: string }[] = [
  { v: 'left', label: 'Left' }, { v: 'right', label: 'Right' }, { v: 'across', label: 'Across' }, { v: 'hold', label: 'Hold' },
];
const MODES: { v: Mode; label: string; hint: string }[] = [
  { v: 'live', label: 'Live simulation', hint: 'Most accurate. Search bots play out 400 deals per rating: a few seconds on a laptop, up to about 10 on a phone.' },
  { v: 'quick', label: 'Quick simulation', hint: 'Simple bots, 4,000 deals. Under a second, less accurate.' },
  { v: 'fast', label: 'Model only', hint: 'Instant estimate from the fitted model.' },
];
/** Small "i" button that opens a short explanation of the rating methods. */
function ModeInfo({ onMore }: { onMore: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span className="info" ref={box}>
      <button type="button" className="info-btn" aria-label="About the rating methods" aria-expanded={open} aria-controls="mode-info"
        onClick={() => setOpen(o => !o)}>i</button>
      {open && (
        <div className="info-pop" id="mode-info" role="dialog" aria-label="Rating methods">
          <dl>{MODES.map(m => <div key={m.v}><dt>{m.label}</dt><dd>{m.hint}</dd></div>)}</dl>
          <p>All three rate the same thing: expected points, control odds and exposure. The simulations are more accurate; the model is a fast estimate.</p>
          <button type="button" className="link" onClick={() => { setOpen(false); onMore(); }}>More detail: “How the ratings work” at the bottom of the page ↓</button>
        </div>
      )}
    </span>
  );
}

const FROM: Record<Direction, string> = { left: 'from your right', right: 'from your left', across: 'from across', hold: '' };
/** When `dep` first becomes set, bring the element into view if it landed below the fold (common on phones). */
function useReveal<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!dep || !el) return;
    const top = el.getBoundingClientRect().top;
    if (top > innerHeight * 0.6 || top < 0) {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  }, [dep]);
  return ref;
}

const busyText = (m: Mode, what: string) => (m === 'fast' ? `${what}…` : m === 'live' ? `${what}: simulating deals with search bots…` : `${what}: quick simulation…`);

export function App() {
  const [hand, setHand] = useState<string[] | null>(null);
  const [direction, setDirection] = useState<Direction>('left');
  const [mode, setMode] = useState<Mode>('live');
  const [picking, setPicking] = useState<'hand' | 'received' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<HandResult | null>(null);
  const [own, setOwn] = useState<string[]>([]);            // custom pass being picked
  const [pass, setPass] = useState<string[] | null>(null);
  const [received, setReceived] = useState<{ cards: string[]; simulated: boolean } | null>(null);
  const [afterRecv, setAfterRecv] = useState<Rating | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);       // setup steps reopened after a rating

  const resetFrom = (stage: 'hand' | 'pass') => {
    if (stage === 'hand') { setResult(null); setOwn([]); setChoosing(false); }
    setPass(null); setReceived(null); setAfterRecv(null);
  };
  const run = async <T,>(label: string, f: () => Promise<T>): Promise<T | undefined> => {
    setBusy(label); setError('');
    try { return await f(); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(null); }
  };

  // Getting a hand (dealt or entered) rates it straight away with the chosen mode, and so does
  // changing the direction or mode once there is a hand.
  const rate = (h: string[] | null = hand, dir = direction, m = mode) => h && run(busyText(m, 'Rating the hand'), async () => {
    resetFrom('hand'); setSetupOpen(false);
    setResult(await api.rateHand(h, dir, m));
  });
  const useHand = (h: string[]) => { setHand(h); setPicking(null); rate(h); };
  const dealRandom = () => run('Dealing', () => api.deal(direction)).then(d => d && useHand(d.hand));
  // Choosing a pass is not rated on its own: the hand only changes meaning once the 3 incoming cards are known.
  const choosePass = (cards: string[]) => { resetFrom('pass'); setPass(cards); setPicking(null); };
  const receive = (cards: string[] | null) => hand && pass && run(busyText(mode, 'Rating the hand you will play'), async () => {
    const r = await api.rateReceived(hand, direction, pass, cards, mode);
    setReceived({ cards: r.received, simulated: r.simulated }); setAfterRecv(r.rating); setPicking(null);
  });
  const toggleOwn = (c: string) => setOwn(s => (s.includes(c) ? s.filter(x => x !== c) : s.length < 3 ? [...s, c] : s));

  const asDealt = result?.asDealt;
  const opts = result?.options;
  const passStage = !!(asDealt && opts && choosing && !pass);
  const feltRef = useReveal<HTMLElement>(pass ?? result); // after rating or passing, show the hand and its next button
  const howRef = useRef<HTMLDetailsElement>(null);
  const showHow = () => { const d = howRef.current; if (!d) return; d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const dealtRef = useRef<HTMLDivElement>(null);
  const optsRef = useRef<HTMLElement>(null);
  // Choose pass: put the hand at the top of the screen; the options follow just below it.
  // Choose pass and receiving both keep the hand at the top of the screen; the new results follow just below it.
  useEffect(() => { if (choosing || afterRecv) feltRef.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }, [choosing, afterRecv]);
  const recvRef = useRef<HTMLDivElement>(null);
  const showHand = () => feltRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const holdRef = useReveal<HTMLDivElement>(result?.hold);
  const restart = () => { setSetupOpen(false); setHand(null); resetFrom('hand'); setPicking(null); setError(''); scrollTo({ top: 0, behavior: 'smooth' }); };
  const finalHand = hand && pass && received ? [...hand.filter(c => !pass.includes(c)), ...received.cards] : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="heart">♥</span> Hearts Hand Rater</div>
        <div className="row gap">
          <span className="muted small tagline">Runs on your device</span>
          <button className="restart" onClick={restart} disabled={!!busy || (!hand && picking === null)} title="Clear the hand and start over">
            <span aria-hidden="true">↺</span> Restart
          </button>
        </div>
      </header>


      <main>
        <section className="panel setup-panel">
          {hand && (result || busy) && (
            <div className="setup-summary">
              <span><b>{MODES.find(m => m.v === mode)!.label}</b> · {direction === 'hold' ? 'Hold (no pass)' : `Passing ${direction}`}</span>
              <button className="link" onClick={() => setSetupOpen(o => !o)} aria-expanded={setupOpen} aria-controls="setup" disabled={!!busy}>
                {setupOpen ? 'Hide setup ▴' : 'Change setup ▾'}
              </button>
            </div>
          )}
          {(setupOpen || !hand || (!result && !busy)) && <div className="setup" id="setup">
            <div className="setup-step">
              <span className="setup-title"><span className="setup-num">1</span><span id="mode-title">Choose rating method</span><ModeInfo onMore={showHow} /></span>
              <select aria-labelledby="mode-title" value={mode} onChange={e => { const m = e.target.value as Mode; setMode(m); resetFrom('hand'); rate(hand, direction, m); }} disabled={!!busy}>
                {MODES.map(m => <option key={m.v} value={m.v}>{m.label}</option>)}
              </select>
            </div>
            <fieldset className="setup-step">
              <legend className="setup-title"><span className="setup-num">2</span>Pass direction</legend>
              <div className="segmented">
                {DIRS.map(d => (
                  <button key={d.v} className={direction === d.v ? 'on' : ''} aria-pressed={direction === d.v} disabled={!!busy}
                    onClick={() => { setDirection(d.v); resetFrom('hand'); rate(hand, d.v); }}>{d.label}</button>
                ))}
              </div>
            </fieldset>
            <div className="setup-step" role="group" aria-labelledby="hand-title">
              <span className="setup-title" id="hand-title"><span className="setup-num">3</span>Get your hand</span>
              <div className="row gap hand-buttons">
                <button className="primary" onClick={dealRandom} disabled={!!busy}>Deal random</button>
                <button className="primary" onClick={() => setPicking(picking === 'hand' ? null : 'hand')} disabled={!!busy}>Enter my hand</button>
              </div>
            </div>
          </div>}
        </section>

        <section className="panel felt" ref={feltRef}>
          <div className="hand-area">
            {picking === 'hand' ? (
              <CardPicker title="Pick the 13 cards you were dealt" count={13} initial={hand ?? []}
                onDone={useHand} onCancel={() => setPicking(null)} />
            ) : hand ? (
              <>
                <h2 className="hand-title">Your hand</h2>
                <Hand cards={finalHand ?? hand} selected={passStage ? own : pass ?? []} highlight={received?.cards}
                  faded={!finalHand && pass ? pass : []} onCard={passStage ? toggleOwn : undefined} />
              </>
            ) : (
              <p className="empty">Your hand shows here. It is rated straight away with the method you chose.</p>
            )}

            {passStage && picking !== 'hand' && (
              <div className="own-strip">
                <div className="own-cards">
                  <span>Your own pass</span>
                  {own.length ? <MiniCards cards={own} /> : <span className="hint">Tap 3 cards above</span>}
                </div>
                <div className="row gap">
                  {own.length > 0 && <button className="link" onClick={() => setOwn([])} disabled={!!busy}>Clear</button>}
                  <button className="primary" disabled={own.length !== 3 || !!busy} onClick={() => choosePass(own)}>Pass these ({own.length}/3)</button>
                </div>
              </div>
            )}

            {asDealt && !choosing && picking !== 'hand' && (
              <div className="next-action">
                <button className="primary" onClick={() => setChoosing(true)} disabled={!!busy}>Choose pass</button>
              </div>
            )}
            {pass && picking === 'received' && (
              <div className="next-action receive-pick">
                <CardPicker title={`Pick the 3 cards you received ${FROM[direction]}`} count={3} exclude={hand ?? []}
                  onDone={cs => receive(cs)} onCancel={() => setPicking(null)} />
              </div>
            )}
            {pass && !received && picking === null && (
              <div className="next-action">
                <button className="primary" onClick={() => receive(null)} disabled={!!busy}>Simulate the incoming pass</button>
                <button className="ghost" onClick={() => setPicking('received')} disabled={!!busy}>Enter the cards I received</button>
              </div>
            )}
            {received && (
              <p className="next-action small">You received {received.cards.length} cards {FROM[direction]}{received.simulated ? ' (simulated)' : ''}, highlighted in your hand. This is the hand you will play.</p>
            )}
            {hand && !result && !busy && picking !== 'hand' && (
              <div className="next-action"><button className="primary" onClick={() => rate()}>Rate this hand</button></div>
            )}
          </div>
        </section>

        {busy && <Busy label={busy} />}
        {error && <p className="error banner">{error}</p>}

        {/* Newest step first: each new section arrives just under your hand and pushes the earlier ones down. */}
        {afterRecv && asDealt && (
          <div className="stack" ref={recvRef}>
            <RatingCard title="After receiving" subtitle="The hand you will play." r={afterRecv} base={asDealt} />
            <SummaryTable cols={[{ name: 'Dealt', r: asDealt }, { name: 'After receiving', r: afterRecv }]} />
          </div>
        )}

        {asDealt && opts && choosing && (
          <section className="panel" ref={optsRef}>
            <header>
              <h3>Pass options</h3>
              <p className="muted">{result!.compared} candidate passes compared on the same simulated deals. Changes are against the as-dealt rating.</p>
            </header>
            <div className="options">
              <OptionCard name="Safest" blurb="Lowest expected points." c={opts.safest} base={asDealt} disabled={!!busy}
                chosen={!!pass && sameCards(pass, opts.safest.cards)} onUse={() => choosePass(opts.safest.cards)} />
              <OptionCard name="Best control shot" blurb="Highest odds of taking all 26." c={opts.control} base={asDealt} disabled={!!busy}
                note={sameCards(opts.control.cards, opts.safest.cards) ? 'Same as Safest.' : undefined}
                chosen={!!pass && sameCards(pass, opts.control.cards)} onUse={() => choosePass(opts.control.cards)} />
              <OptionCard name="House style" blurb="High cards plus a low card you can still beat, to guard against control." c={opts.house} base={asDealt} disabled={!!busy}
                note={sameCards(opts.house.cards, opts.safest.cards) ? 'Same as Safest.' : undefined}
                chosen={!!pass && sameCards(pass, opts.house.cards)} onUse={() => choosePass(opts.house.cards)} />
              {opts.void && !sameCards(opts.void.cards, opts.safest.cards) && (
                <OptionCard name="Best void-making" blurb="Empties a suit so you can discard sooner." c={opts.void} base={asDealt} disabled={!!busy}
                  note={sameCards(opts.void.cards, opts.house.cards) ? 'Same as House style.' : undefined}
                  chosen={!!pass && sameCards(pass, opts.void.cards)} onUse={() => choosePass(opts.void!.cards)} />
              )}
            </div>
            {passStage && (
              <div className="own-pass">
                <span>Or make your own pass: choose 3 cards in your hand.</span>
                <button onClick={showHand}>Choose in my hand ↑</button>
              </div>
            )}
          </section>
        )}

        {asDealt && opts && hand && (
          <div className="stack" ref={dealtRef}>
            <RatingCard title="Before the pass" subtitle="As dealt, assuming you make the safest pass." r={asDealt} />
          </div>
        )}

        {result?.hold && <div className="stack" ref={holdRef}><RatingCard title="Hold round" subtitle="No pass: you play the hand as dealt." r={result.hold} /></div>}
        <HowItWorks ref={howRef} />
      </main>
      <footer className="muted small">Expected points exclude control outcomes; control odds and exposure cover them. Lower is easier.</footer>
    </div>
  );
}
