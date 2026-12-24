/**
 * The rating requests the web app makes, independent of where the simulations run (in the browser, the app hands
 * this a pool of Web Workers). Same request/response shapes as the old HTTP API, so the screens didn't change.
 *
 *   deal           { direction? }                                   -> a random hand
 *   rate/hand      { hand, direction, mode }                        -> as-dealt rating + pass options (or the hold rating)
 *   rate/pass      { hand, direction, pass, mode }                  -> rating after your pass
 *   rate/received  { hand, direction, pass, received?, mode }       -> rating after receiving (simulated if received is omitted)
 *
 * Cards are strings like "QS", "TH" / "10H", "A♠". Every input is checked here.
 */
import { Rng, deal, parseCard, cardToString, sortForDisplay } from '../engine/cards.js';
import { loadRules, PassDirection, Rules } from '../engine/rules.js';
import { ModelFile, rateFast } from '../scoring/model.js';
import { dealtContext, simulateIncoming } from '../scoring/rater.js';
import { LiveRater, LIVE_DEFAULT, LIVE_QUICK, TaskPool } from '../sim/live.js';
import { RateCtx, rateStage, passOptions, makesVoid, PassChoice } from './core.js';
import { Shown, fromModel } from './shown.js';

export type Mode = 'live' | 'quick' | 'fast';
export interface ApiResult { status: number; body: unknown }
export class BadRequest extends Error {}

const DIRECTIONS: PassDirection[] = ['left', 'right', 'across', 'hold'];
const MODES: Mode[] = ['live', 'quick', 'fast'];

interface Service { rules: Rules; model: ModelFile; raters: Record<'live' | 'quick', LiveRater> }

export type Request = 'deal' | 'rate/hand' | 'rate/pass' | 'rate/received';
export type Handler = (request: Request, body: unknown) => Promise<ApiResult>;

/** Set up the raters on a pool of parallel workers. The returned handler answers the app's requests. */
export function createApi(model: ModelFile, pool: TaskPool): Handler {
  const svc: Service = { rules: loadRules(), model, raters: { live: new LiveRater(pool, LIVE_DEFAULT), quick: new LiveRater(pool, LIVE_QUICK) } };
  return (request, body) => handle(svc, request, body);
}

// ---------- input checks ----------

function obj(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequest('Expected a JSON object');
  return body as Record<string, unknown>;
}
function cards(v: unknown, n: number, what: string): number[] {
  if (!Array.isArray(v) || v.length !== n || v.some(x => typeof x !== 'string' || x.length > 4)) throw new BadRequest(`${what} must be a list of ${n} cards`);
  let out: number[];
  try { out = v.map(x => parseCard(x as string)); } catch (e: any) { throw new BadRequest(`${what}: ${e.message}`); }
  if (new Set(out).size !== n) throw new BadRequest(`${what} has a repeated card`);
  return out;
}
function direction(v: unknown): PassDirection {
  if (!DIRECTIONS.includes(v as PassDirection)) throw new BadRequest(`direction must be one of ${DIRECTIONS.join(', ')}`);
  return v as PassDirection;
}
function mode(v: unknown): Mode {
  if (v === undefined) return 'live';
  if (!MODES.includes(v as Mode)) throw new BadRequest(`mode must be one of ${MODES.join(', ')}`);
  return v as Mode;
}
function passOf(b: Record<string, unknown>, hand: number[], rules: Rules): number[] {
  const p = cards(b.pass, rules.passCount, 'pass');
  if (p.some(c => !hand.includes(c))) throw new BadRequest('pass must be cards from your hand');
  return p;
}

// ---------- output ----------

const cardJson = (cs: number[]) => sortForDisplay(cs).map(c => cardToString(c, false));
const r1 = (v: number) => Math.round(v * 10) / 10, r3 = (v: number) => Math.round(v * 1000) / 1000;
function ratingJson(s: Shown) {
  return {
    source: s.source, expectedPoints: r1(s.expectedPoints), ci: s.ci === undefined ? null : r1(s.ci), deals: s.deals ?? null,
    range: s.range, percentile: Math.round(s.percentile), qsRisk: r3(s.qsRisk), expectedHearts: r1(s.expectedHearts),
    controlOdds: r3(s.controlOdds), exposure: r3(s.exposure),
    why: s.why.map(w => ({ label: w.label, points: r1(w.points) })),
    check: s.check ? { modelPoints: r1(s.check.modelPoints), agrees: s.check.agrees } : null,
  };
}
const choiceJson = (p: PassChoice, dealt: number[]) => ({ cards: cardJson(p.cards), makesVoid: makesVoid(dealt, p.cards), rating: ratingJson(p.r) });

// ---------- routes ----------

function ctxFor(svc: Service, m: Mode): RateCtx {
  return { rules: svc.rules, model: svc.model, rng: new Rng(), live: m === 'fast' ? null : svc.raters[m] };
}

async function handle(svc: Service, path: Request, rawBody: unknown): Promise<ApiResult> {
  const t0 = Date.now();
  const done = (body: Record<string, unknown>): ApiResult => ({ status: 200, body: { ...body, ms: Date.now() - t0 } });
  try {
    const b = obj(rawBody ?? {});
    switch (path) {
      case 'deal': {
        const dir = b.direction === undefined ? DIRECTIONS[Math.floor(Math.random() * 4)] : direction(b.direction);
        return done({ hand: cardJson(deal(new Rng())[0]), direction: dir });
      }
      case 'rate/hand': {
        const hand = cards(b.hand, 13, 'hand'), dir = direction(b.direction), m = mode(b.mode), x = ctxFor(svc, m);
        if (dir === 'hold') return done({ direction: dir, mode: m, hold: ratingJson(await rateStage(x, hand, 'hold', [], null)) });
        const recs = await passOptions(x, hand, dir);
        const asDealt = x.live ? await rateStage(x, hand, dir, recs.safest.cards, null) : fromModel(rateFast(x.model, dealtContext(hand, dir)));
        const voidPass = recs.all.filter(p => makesVoid(hand, p.cards)).sort((a, c) => a.r.expectedPoints - c.r.expectedPoints)[0];
        return done({
          direction: dir, mode: m, asDealt: ratingJson(asDealt), compared: recs.all.length,
          options: { safest: choiceJson(recs.safest, hand), control: choiceJson(recs.control, hand), house: choiceJson(recs.house, hand),
            void: voidPass ? choiceJson(voidPass, hand) : null },
        });
      }
      case 'rate/pass': {
        const hand = cards(b.hand, 13, 'hand'), dir = direction(b.direction), m = mode(b.mode);
        if (dir === 'hold') throw new BadRequest('No pass on a hold round');
        const pass = passOf(b, hand, svc.rules);
        return done({ rating: ratingJson(await rateStage(ctxFor(svc, m), hand, dir, pass, null)), makesVoid: makesVoid(hand, pass) });
      }
      case 'rate/received': {
        const hand = cards(b.hand, 13, 'hand'), dir = direction(b.direction), m = mode(b.mode), x = ctxFor(svc, m);
        if (dir === 'hold') throw new BadRequest('No pass on a hold round');
        const pass = passOf(b, hand, svc.rules);
        let received: number[];
        let simulated = false;
        if (b.received === undefined || b.received === null) { received = simulateIncoming(hand, dir, svc.rules, x.rng, 'quick').cards; simulated = true; }
        else {
          received = cards(b.received, svc.rules.passCount, 'received');
          if (received.some(c => hand.includes(c))) throw new BadRequest('received cards can\'t be cards you were dealt');
        }
        return done({ received: cardJson(received), simulated, rating: ratingJson(await rateStage(x, hand, dir, pass, received)) });
      }
      default:
        return { status: 404, body: { error: 'Not found' } };
    }
  } catch (e: any) {
    if (e instanceof BadRequest) return { status: 400, body: { error: e.message } };
    console.error('Rating failed', path, e);
    return { status: 500, body: { error: `Something went wrong while rating: ${e?.message ?? e}` } };
  }
}
