#!/usr/bin/env node
import { parseArgs, num, str } from './args.js';
import { datagenCommand } from './datagen.js';
import { fitFromLabels } from '../scoring/fit-labels.js';
import { labelsCommand } from './labels.js';
import { rateCommand } from './rate.js';
import { evalCommand, rescoreCommand } from './eval.js';
import { compareLiveCommand } from './compare-live.js';
import { tournamentCommand, formulaCommand, batchCommand } from './misc.js';
import { PassDirection } from '../engine/rules.js';

const HELP = `Hearts hand difficulty rater

Usage: npm run hearts -- <command> [options]

  rate        Deal random hands and rate them: as dealt, after your pass, after receiving (default)
                --dir left|right|across|hold   --hand "AS KS 10H ..."   --seed N   --hands N
                --auto      take the safest pass without asking
                --quick     live simulation with the quick bots (about 40x faster, less accurate)
                --fast      model only (instant), no live simulation
                --deep      live simulation with the search bot in every seat (slow; --deals N)
  batch       Rate N random hands, one line each (--hands N)
  formula     Show the fitted formulas
  tournament  Head-to-head match between two bots (--a ismcts:1000 --b baseline --deals N)
  datagen     Play random deals with the strong bot and log them (--deals N --out file)
  labels      Rate random hands by live simulation, as training labels (--hands N --out file)
  fit         Fit the formula and model from labels (--in file --out file)
  eval        Check formula and model against full simulations of fresh hands (--hands N --deals N)
`;

async function main() {
  const argv = process.argv.slice(2);
  const { cmd, flags } = parseArgs(argv.length === 0 || argv[0].startsWith('--') ? ['rate', ...argv] : argv);
  switch (cmd) {
    case 'rate':
      return rateCommand({
        hands: num(flags.hands, flags.auto ? 1 : 1000), dir: flags.dir as PassDirection | undefined,
        hand: typeof flags.hand === 'string' ? flags.hand : undefined, seed: flags.seed ? num(flags.seed, 1) : undefined,
        auto: !!flags.auto, mode: flags.deep ? 'deep' : flags.fast ? 'fast' : flags.quick ? 'quick' : 'live',
        deals: flags.deals ? num(flags.deals, 400) : undefined, modelPath: typeof flags.model === 'string' ? flags.model : undefined,
      });
    case 'datagen':
      return datagenCommand({
        deals: num(flags.deals, 1000), out: str(flags.out, 'data/raw/deals.jsonl'),
        playBot: str(flags.bot, 'ismcts:1000'), passBot: str(flags['pass-bot'], 'ismcts:1000'),
        explore: num(flags.explore, 0.15), seed: num(flags.seed, 1), chunk: num(flags.chunk, 50),
        threads: flags.threads ? num(flags.threads, 1) : undefined,
      });
    case 'fit':
      fitFromLabels({ input: str(flags.in, 'data/raw/labels.jsonl'), hifi: flags.hifi === false || flags['no-hifi'] ? undefined : str(flags.hifi, 'data/raw/labels-hifi.jsonl'), out: str(flags.out, 'data/model/model.json'),
        terms: num(flags.terms, 14), trees: num(flags.trees, 500), live: str(flags.live, 'light search bots (ismcts:100), house-style passing'), log: console.log });
      return;
    case 'labels':
      return labelsCommand({ hands: num(flags.hands, 20000), out: str(flags.out, 'data/raw/labels.jsonl'), deals: num(flags.deals, 2000),
        candDeals: num(flags['cand-deals'], 500), seed: num(flags.seed, 1), playBot: str(flags.bot, 'smart'), heroBot: str(flags.hero, str(flags.bot, 'smart')),
        screenBot: typeof flags.screen === 'string' ? flags.screen : undefined,
        lo: typeof flags.lo === 'string' ? { bot: flags.lo, deals: num(flags['lo-deals'], 2000) } : undefined });
    case 'eval':
      if (typeof flags.rescore === 'string') return rescoreCommand(flags.rescore, typeof flags.model === 'string' ? flags.model : undefined);
      return evalCommand({ hands: num(flags.hands, 60), deals: num(flags.deals, 200), quickDeals: num(flags['quick-deals'], 3000),
        seed: num(flags.seed, 99991), bot: str(flags.bot, 'ismcts:1000'), out: str(flags.out, 'data/eval/eval.json'),
        modelPath: typeof flags.model === 'string' ? flags.model : undefined });
    case 'tournament':
      return tournamentCommand({ a: str(flags.a, 'ismcts:1000'), b: str(flags.b, 'baseline'), deals: num(flags.deals, 1000), seed: num(flags.seed, 1) });
    case 'formula':
      return formulaCommand(typeof flags.model === 'string' ? flags.model : undefined);
    case 'batch':
      return batchCommand({ hands: num(flags.hands, 20), seed: num(flags.seed, Date.now() % 1e9), modelPath: typeof flags.model === 'string' ? flags.model : undefined });
    case 'compare-live': {
      // --configs "smart/smart/4000;ismcts:100/smart/1000"  (hero/others/deals)
      const specs = str(flags.configs, 'smart/smart/4000').split(';');
      return compareLiveCommand(str(flags.truth, 'data/eval/truth-house.json'), specs.map(sp => {
        const [heroBot, playBot, deals] = sp.split('/');
        return { heroBot, playBot, oppPassBot: 'smart', deals: +deals, passDeals: 1000 };
      }));
    }
    case 'help': case '--help': case '-h':
      console.log(HELP); return;
    default:
      console.log(HELP); process.exitCode = 1;
  }
}
main().catch(e => { console.error(e); process.exit(1); });
