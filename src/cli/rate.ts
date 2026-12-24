import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import { Rng, deal, parseCards } from '../engine/cards.js';
import { loadRules, PassDirection } from '../engine/rules.js';
import { directionForHand } from '../engine/pass.js';
import { rateFast } from '../scoring/model.js';
import { loadModel } from '../scoring/model-file.js';
import { dealtContext, simulateIncoming } from '../scoring/rater.js';
import { WorkerPool } from '../sim/pool.js';
import { LiveRater, LIVE_DEFAULT, LIVE_DEEP, LIVE_QUICK, LiveConfig } from '../sim/live.js';
import { RateCtx, rateStage, passOptions, makesVoid, PassChoice as Option } from '../service/core.js';
import { c, cardsStr, handStr, ratingBlock, summaryTable, pct, signed, signedPct, fromModel, padV } from './display.js';

export interface RateOptions {
  hands: number;
  dir?: PassDirection;
  hand?: string;
  seed?: number;
  auto: boolean;            // no prompts: take the safest pass
  mode: 'live' | 'quick' | 'deep' | 'fast';
  deals?: number;
  modelPath?: string;
}

class EndOfInput extends Error {}

const DIR_WORDS: Record<PassDirection, string> = { left: 'pass LEFT', right: 'pass RIGHT', across: 'pass ACROSS', hold: 'HOLD (no pass)' };
const FROM_WORDS: Record<PassDirection, string> = { left: 'from your right', right: 'from your left', across: 'from across', hold: '' };

interface Ctx extends RateCtx { ask: (q: string) => Promise<string>; o: RateOptions }

export async function rateCommand(o: RateOptions) {
  const rules = loadRules();
  const model = loadModel(o.modelPath);
  const rng = new Rng(o.seed ?? (Math.random() * 2 ** 32) >>> 0);
  const rl = o.auto ? null : createInterface({ input: stdin, terminal: stdin.isTTY });
  const lines: string[] = [];
  const waiters: ((l: string | null) => void)[] = [];
  let closed = false;
  rl?.on('line', l => { const w = waiters.shift(); if (w) w(l); else lines.push(l); });
  rl?.on('close', () => { closed = true; while (waiters.length) waiters.shift()!(null); });
  const ask = async (q: string): Promise<string> => {
    if (!rl) return '';
    stdout.write(q);
    const l = lines.length ? lines.shift()! : closed ? null : await new Promise<string | null>(r => waiters.push(r));
    if (l === null) throw new EndOfInput();
    if (!stdin.isTTY) stdout.write(l + '\n');
    return l.trim();
  };
  const cfg: LiveConfig = { ...(o.mode === 'deep' ? LIVE_DEEP : o.mode === 'quick' ? LIVE_QUICK : LIVE_DEFAULT), ...(o.deals ? { deals: o.deals } : {}) };
  const pool = o.mode === 'fast' ? null : new WorkerPool();
  const live = pool ? new LiveRater(pool, cfg) : null;
  const how = o.mode === 'fast' ? 'fast model only' : `live simulation, ${cfg.deals.toLocaleString()} deals per rating (${cfg.playBot === 'smart' ? 'quick bots' : `search bots, ${cfg.playBot.split(':')[1]} iterations`}; opponents pass house style)`;
  console.log(c.dim(`Ratings: ${how}. Model ${model.version} for "Why" and the model check.`));
  const ctx: Ctx = { rules, model, rng, live, ask, o };
  try {
    for (let h = 0; h < o.hands; h++) {
      const direction = h === 0 && o.dir ? o.dir : directionForHand(h + (o.dir ? rules.passRotation.indexOf(o.dir) : 0), rules.passRotation);
      const dealt = h === 0 && o.hand ? parseCards(o.hand) : deal(rng)[0];
      if (dealt.length !== 13 || new Set(dealt).size !== 13) throw new Error('A hand needs 13 distinct cards');
      await rateOneHand(ctx, h, direction, dealt);
      if (h < o.hands - 1 && rl) {
        const a = await ask(c.dim('\nEnter for the next hand, q to quit: '));
        if (a.toLowerCase().startsWith('q')) break;
      }
    }
  } catch (e) {
    if (!(e instanceof EndOfInput)) throw e;
    console.log('');
  } finally { rl?.close(); await pool?.close(); }
}

async function rateOneHand(x: Ctx, h: number, direction: PassDirection, dealt: number[]) {
  const line = '━'.repeat(78);
  console.log(`\n${c.cyan(line)}\n${c.bold(` Hand ${h + 1} · ${DIR_WORDS[direction]}`)}\n${c.cyan(line)}`);
  console.log(`  ${handStr(dealt)}\n`);
  const t0 = Date.now();

  if (direction === 'hold') {
    ratingBlock('RATING (hold round: you play the hand as dealt)', await rateStage(x, dealt, 'hold', [], null)).forEach(l => console.log(l));
    console.log(c.dim(`  rated in ${((Date.now() - t0) / 1000).toFixed(1)} s`));
    return;
  }

  // 1. Pass options, then "as dealt" = after the safest pass, re-rated on fresh deals.
  const recs = await passOptions(x, dealt, direction);
  const before = x.live ? await rateStage(x, dealt, direction, recs.safest.cards, null)
    : fromModel(rateFast(x.model, dealtContext(dealt, direction)));
  ratingBlock('BEFORE THE PASS (as dealt, if you make the safest pass)', before).forEach(l => console.log(l));
  console.log(c.dim(`  ${recs.all.length} finalist passes compared${x.live ? ' by simulation' : ''}; rated in ${((Date.now() - t0) / 1000).toFixed(1)} s`));

  // 2. Recommendations.
  console.log(`\n${c.bold('PASS OPTIONS')}  ${c.dim('(change vs. the as-dealt rating)')}`);
  const recLine = (n: string, name: string, p: Option, note = '') =>
    `  ${n}  ${name.padEnd(20)} ${padV(cardsStr(p.cards), 14)} exp pts ${p.r.expectedPoints.toFixed(1).padStart(4)} (${signed(p.r.expectedPoints - before.expectedPoints)})` +
    `   control ${pct(p.r.controlOdds).padStart(4)} (${signedPct(p.r.controlOdds - before.controlOdds)})   exposure ${pct(p.r.exposure).padStart(4)} (${signedPct(p.r.exposure - before.exposure)})${note}`;
  const same = (a: Option, b: Option) => a.cards.join() === b.cards.join();
  console.log(recLine('1', 'Safest', recs.safest));
  console.log(recLine('2', 'Best control shot', recs.control, same(recs.control, recs.safest) ? c.dim('  (same as safest)') : ''));
  console.log(recLine('3', 'House style', recs.house, same(recs.house, recs.safest) ? c.dim('  (same as safest)') : ''));
  const v = recs.all.filter(p => makesVoid(dealt, p.cards)).sort((a, b) => a.r.expectedPoints - b.r.expectedPoints)[0];
  if (v && !same(v, recs.safest)) console.log(c.dim(recLine(' ', 'Best void-making', v)));
  else if (v) console.log(c.dim('     (the safest pass also makes a void)'));

  // 3. Choose.
  let pass = recs.safest.cards;
  if (!x.o.auto) {
    for (;;) {
      const ans = await x.ask(`\nChoose your pass: ${c.bold('1')}, ${c.bold('2')}, ${c.bold('3')}, or any 3 cards (e.g. "QS AH 10d") [1]: `);
      if (ans === '' || ans === '1') { pass = recs.safest.cards; break; }
      if (ans === '2') { pass = recs.control.cards; break; }
      if (ans === '3') { pass = recs.house.cards; break; }
      try {
        const cards = parseCards(ans);
        if (cards.length !== x.rules.passCount || new Set(cards).size !== cards.length || cards.some(v => !dealt.includes(v)))
          throw new Error(`Pick ${x.rules.passCount} different cards from your hand`);
        const r = await rateStage(x, dealt, direction, cards, null);
        console.log(`  ${cardsStr(cards)}: exp pts ${r.expectedPoints.toFixed(1)} (${signed(r.expectedPoints - before.expectedPoints)}), control ${pct(r.controlOdds)}, exposure ${pct(r.exposure)}.`);
        const ok = await x.ask('  Use this pass? [Y/n] ');
        if (!ok.toLowerCase().startsWith('n')) { pass = cards; break; }
      } catch (e: any) {
        if (e instanceof EndOfInput) throw e;
        console.log(c.yellow(`  ${e.message}`));
      }
    }
  }

  // 4. After your pass.
  const afterPass = await rateStage(x, dealt, direction, pass, null);
  console.log(`\n  You pass ${cardsStr(pass)} ${direction}.`);
  console.log(`  ${handStr(dealt.filter(v => !pass.includes(v)))}    ${c.dim('+ 3 cards to come')}\n`);
  ratingBlock('AFTER YOUR PASS (3 incoming cards still unknown)', afterPass).forEach(l => console.log(l));

  // 5. Receive: the passer is dealt a random hand from the cards you can't see and passes in house style.
  const incoming = simulateIncoming(dealt, direction, x.rules, x.rng, 'quick');
  const finalHand = [...dealt.filter(v => !pass.includes(v)), ...incoming.cards];
  console.log(`\n  You receive ${cardsStr(incoming.cards)} ${FROM_WORDS[direction]}.`);
  console.log(`  ${handStr(finalHand, incoming.cards)}\n`);
  const afterRecv = await rateStage(x, dealt, direction, pass, incoming.cards);
  ratingBlock('AFTER RECEIVING (the hand you will play)', afterRecv).forEach(l => console.log(l));
  console.log(c.dim(`  whole hand rated in ${((Date.now() - t0) / 1000).toFixed(1)} s`));

  // 6. Summary.
  console.log(`\n${c.bold('SUMMARY')}`);
  summaryTable([{ name: 'Dealt', r: before }, { name: 'After your pass', r: afterPass }, { name: 'After receiving', r: afterRecv }]).forEach(l => console.log(l));
}
