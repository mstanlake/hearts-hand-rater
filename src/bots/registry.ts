import { Bot } from './types.js';
import { BaselineBot } from './baseline.js';
import { SmartBot } from './smart.js';
import { IsmctsBot } from './ismcts.js';

/** Build a bot from a spec: "baseline", "smart", "smart:leadShort=0.5,discardVoid=5" (tuning overrides), "ismcts" or "ismcts:2000". */
export function makeBot(spec: string): Bot {
  const [kind, arg] = spec.split(':');
  switch (kind) {
    case 'baseline': return new BaselineBot();
    case 'smart': return new SmartBot(arg ? Object.fromEntries(arg.split(',').map(kv => { const [k, v] = kv.split('='); return [k, +v]; })) : null);
    case 'ismcts': return new IsmctsBot(arg ? { iterations: +arg } : {});
    default: throw new Error(`Unknown bot "${spec}"`);
  }
}
