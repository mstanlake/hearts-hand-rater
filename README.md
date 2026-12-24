# Hearts hand difficulty rater: engine, bots, simulation and scoring

The plan in `requirements.md`: the rules engine, the bots, the simulations and the fast model, behind a command-line rater and a web app that runs entirely in the browser (one static file). Vision comes later. The engine, bots and scoring have no Node dependencies, so the CLI and the web app run the same code.

## Use the app

Open it in your browser at **https://mstanlake.github.io/hearts-hand-rater/**, or download `hearts-hand-rater.html` from the [latest release](https://github.com/mstanlake/hearts-hand-rater/releases/latest) and open it in any modern browser. It is a single self-contained file: everything runs on your device, nothing is sent anywhere, and it works offline. The same file is kept in the repo at `web/dist/index.html`; pushing a new build of it to `main` redeploys the site (`.github/workflows/pages.yml`).

## Quick start

```sh
npm install
npm run build
npm run hearts                       # deal random hands and rate them interactively
npm run hearts -- rate --dir left --hand "QS KS 4S AH JH 9H 3H KC 8C 2C QD 7D 4D"
npm run hearts -- rate --quick       # quick bots: ~40x faster, less accurate
npm run hearts -- rate --fast        # model only, instant
npm run hearts -- rate --deep        # full-strength search bot in every seat (slow)
npm run hearts -- batch --hands 20   # one line per hand (model)
npm run hearts -- formula            # print the readable formulas
```

Each hand gets three ratings: **as dealt** (if you make the safest pass), **after your pass**, and **after receiving**. On hold rounds they collapse into one. **The headline numbers come from a live simulation of that exact hand:** 400 deals of the unseen cards, played out by light search bots (ISMCTS, 100 iterations a move) in every seat, with opponents passing in house style. On this Mac a rating takes about 1 s, and a whole hand with pass comparison about 6 s. Every rating shows:
- expected points, with its 95% error bar
- likely range (middle 80%)
- percentile
- Q♠ risk and expected hearts
- control odds and exposure
- "Why": the top terms of the readable formula
- "Model check": the fast model's estimate, flagged "Unusual" if it disagrees with the simulation by more than 1.5 points

**Pass options.** The model screens all 286 possible passes, and the quick bots simulate the shortlist (about 17 passes). Then the rating bots compare the finalists on identical deals. The finalists are:
- the 4 best,
- the best control shot,
- the house-style pass,
- the best void-making pass.

The CLI shows **Safest**, **Best control shot**, **House style**, and **Best void-making** (when it differs from Safest), each with its change in expected points, control odds and exposure. Type any 3 cards to preview their rating before committing. The incoming cards are simulated: the passer is dealt a random hand from the cards you can't see and passes in house style.

## Web app

The same rater in the browser: deal or enter a hand, rate it, compare passes, choose one, then simulate or enter the cards you receive. There's no server, API or login. The whole app is **one file**, `web/dist/index.html` (about 5 MB, 1.3 MB compressed): the model is built into it, and the simulations run in Web Workers on the visitor's device, one per spare processor core. Nothing the user enters leaves their browser.

### Run it locally

```sh
npm run setup      # once: installs the root, web/ and infra/ packages
npm run dev        # hot reload on http://localhost:5173
npm run preview    # builds the single file and serves it on http://localhost:4173
npm run build:web  # just builds web/dist/index.html
```

You can also open `web/dist/index.html` straight from disk.

How the single file is made (`web/vite.config.ts`):
- `virtual:hearts-model` packs `data/model/model.json` into a compact form (`src/scoring/model-pack.ts`, 7.9 MB → 4.6 MB). A test checks that it rates exactly like the original.
- The simulation worker is inlined (`?worker&inline`) and started from a `blob:` URL.
- After the build, the script and styles are inlined into `index.html`. The page gets a Content-Security-Policy that allows only those exact inline blocks (by SHA-256 hash), `blob:` workers and the inline favicon. It allows no network connections at all.

Speed (measured in Chrome): on the 12-core Mac, rating a hand with Live simulation takes about 3 s, later steps about 0.9 s, Quick 0.25 s and Model 0.15 s. With 4 cores, rating a hand takes about 9 s. Phones land in that range depending on their cores. If Live feels slow on a phone, Quick is the fallback, and the mode hint and the "How the ratings work" panel say so.

### Hosting (`infra/`, AWS CDK, us-east-1)

```
Browser → CloudFront (HTTPS, security headers, Brotli/gzip, edge cache) → private S3 bucket (Origin Access Control)
```

- **S3:** blocks all public access, TLS only, encrypted. Only this distribution can read it (Origin Access Control).
- **CloudFront:**
  - HTTP redirects to HTTPS.
  - Security headers: HSTS, `X-Frame-Options: DENY`, nosniff, no referrer, and a permissions policy that turns off camera, microphone, location and so on.
  - A header CSP adds `frame-ancestors` and friends. It never overrides the page's own hash-pinned policy.
  - Compresses the file at the edge and writes access logs, kept 90 days.
- **Deploys:** each deploy uploads the file with `Cache-Control: no-cache`, so browsers check for a new version on every visit (a cheap 304 when unchanged), and it clears the edge cache.
- **Checks:** AWS Solutions checks (cdk-nag) run on every synth. Each accepted finding has its reason in `infra/lib/nag.ts`.

```sh
npm run synth                                   # build + synth with the security checks (no AWS changes)
(cd infra && npx cdk bootstrap aws://ACCOUNT/us-east-1)  # once per account
ALERT_EMAIL=you@example.com npm run deploy      # builds the file, deploys HeartsSite, prints SiteUrl (the link to share)
```

**Cost.** There's no server or function running per visitor, so the only usage charge is downloading the file. That's about 1.3 MB per visit, well inside CloudFront's always-free 1 TB and 10 million requests a month. Expect $0 to a few cents a month, mostly S3 storage and logs. The one way to run up a bill is a leaked link downloaded millions of times: a million visits is about 1.3 TB, roughly $25 beyond the free tier. As a tripwire, the deploy creates a **$5 monthly budget** (`monthlyBudgetUsd`, whole account) that emails you at 50%, 100% and a forecast of 100%. The email is never stored in the repo: pass `ALERT_EMAIL=…` or `-c alertEmail=…`, then click the confirmation link from AWS. Without an email, no budget is created.

## How it works

```
config/rules.json      every rule is a setting (pass count/rotation, hearts broken, Q♠ lead, first trick, control scoring)
src/engine/            cards, rules loader, game state + legal moves, passing
src/bots/              baseline (simple rules), heuristic policy + smart bot, ISMCTS bot (search, simulated passing)
src/sim/               game runner, hidden-hand sampler, live rater, labels, tournaments, worker-thread pool (CLI)
src/service/           rating requests shared by the CLI and the web app (pass options, ratings, input checks)
web/                   React app; web/src/engine runs the service in the browser with a Web Worker pool
src/scoring/           features, fitting maths (ridge OLS, logistic, boosted trees), model file + fast rater, browser packing
src/cli/               commands and display
data/raw/              simulation labels (git-ignored, regenerable)
data/model/model.json  the fitted model and formula
data/eval/             accuracy and strength reports
```

- **Rules engine.** Standard 4-player Hearts with the house rules, all read from `config/rules.json`. Q♠ can only be led after hearts are broken. No hearts or Q♠ on the first trick unless that's all you hold. Taking all 26 gives you 0 and everyone else 26.
- **Baseline bot.** The simple rules most casual players use. It's the benchmark the strong bot must beat.
- **Heuristic policy / smart bot.** Card-sense rules with three modes:
  - normal: duck, dump danger cards, lead short suits to build voids
  - control: run the winners once the bot has taken every point so far and has enough sure tricks
  - defense: when one player has all the points, duck low, keep heart stoppers, take a point yourself, and don't feed them hearts

  It uses only information the player can see, and it plays the fast playouts inside the search.
- **ISMCTS bot.** Single-observer Information Set MCTS. Every iteration samples hidden hands consistent with what the seat knows: cards played, inferred voids, opponents' card counts, and the cards it passed. Utility includes the control rule, so going for control and blocking it both come out of the search. Passing is by simulation: defensive, protective and control candidates are played out over the same sampled deals, and the best few get extra deals.
- **House-style passing** (`groupStylePass`). When a pass would hand over several high cards (two or more of J♥–A♥, or three cards Q or higher), one of them is swapped for a low card you can still beat in the same suit, hearts first. All simulated opponents pass this way. Set `HEARTS_PASS_STYLE=plain` to compare against the plain "three most dangerous cards".
- **The fast model** (`data/model/model.json`). Boosted trees on hand features predict every figure. There's one model per stage, trained in two layers:
  1. **Bulk:** 20,000 random hands rated by the quick-bot simulation (2,000 deals each), so the training targets are averages, not single noisy deals.
  2. **Correction:** 2,400 hands rated by *both* the quick bots and the rating bots (light search). A second model learns the difference.

  The features include per-suit detail (lowest, second-lowest and highest card, high/low counts, cards passed), shortness and voids, and the pass itself (void made, protecting low card). The **readable formula** (14 terms) is fitted to the model's output and powers "Why".

## Commands for the offline pipeline

```sh
npm run hearts -- tournament --a ismcts:1000 --b baseline --deals 5000         # duplicate format: each deal played twice, seats swapped
npm run hearts -- labels --hands 20000 --out data/raw/labels.jsonl             # bulk labels (quick bots), ~16 min
npm run hearts -- labels --hands 2400 --bot ismcts:100 --deals 200 --screen smart --lo smart --out data/raw/labels-hifi.jsonl   # ~40 min
npm run hearts -- fit                                                           # bulk + correction -> data/model/model.json, a few minutes
npm run hearts -- eval --hands 80 --deals 300 --out data/eval/truth-house.json  # truth set: full search bot, ~20 min
npm run hearts -- eval --rescore data/eval/truth-house.json                     # score the current model against it
npm run hearts -- compare-live --configs "ismcts:100/ismcts:100/400;smart/smart/4000"   # live settings vs truth
npm test
```

Long runs need the Mac kept awake, so wrap them in `caffeinate -i`. An idle sleep stalled one run for 15 minutes.

## Results

**Truth** for all accuracy figures is `data/eval/truth-house.json`: 80 fresh random hands rated at every stage (200 cases), each simulated with 300 deals by the full-strength search bot (1,000 iterations a move) in every seat, with house-style passing. The truth has its own noise (SE 0.34), so even a perfect rater would show an average error of about 0.27.

**Live simulation settings** (`data/eval/compare-live.log`):

| Setting | Deals | Avg error | Within ±1 | Within ±2 | Time per rating |
| --- | --- | --- | --- | --- | --- |
| **Light search (100 iterations), all seats (default)** | 400 | **0.49** | **91%** | **100%** | 1.0 s |
| Light search (100 iterations), all seats | 800 | 0.47 | 94% | 100% | 1.9 s |
| Search (200 iterations), all seats | 300 | 0.47 | 89% | 100% | 1.8 s |
| Light search (50 iterations), all seats | 600 | 0.62 | 82% | 100% | 0.9 s |
| Light search (100 iterations) in your seat only | 1,000 | 0.95 | 66% | 90% | 0.6 s |
| Quick bots (`--quick`) | 4,000 | 0.86 | 68% | 94% | 0.02 s |

**Fast model** (`data/eval/model-vs-truth.log`):

| Rater | Avg error | Within ±1 | Speed |
| --- | --- | --- | --- |
| New model (bulk + correction) | 0.88 | 66% | < 1 ms |
| New model without the correction layer | 1.02 | 59% | < 1 ms |
| Readable formula | 1.33 | 48% | < 1 ms |
| Previous model (fitted to single played-out deals) | 1.59 | 39% | < 1 ms |

Against the live simulation it's trained to imitate (held-out labels): average error 0.63 as dealt, 0.59 after the pass, 0.95 after receiving.

**Voids** (`data/eval/voids.log`). For 30 hands where a pass can empty a side suit, the value of the void-making pass over the best non-void pass:

| Simulation | Value of the void |
| --- | --- |
| Full search bot (truth) | −1.00 point |
| Light search (live default) | −0.87 point (87% of the truth) |
| Quick bots | −0.45 point (45%) |

The quick bots undervalue voids by about half, which is one reason they aren't the headline. Pass screening still uses them, so the best void-making pass is always sent to the final round. Teaching the heuristic to lead short suits (to build voids during play) gained 0.30 points a hand in head-to-head play.

**House-style (protective) passing.** In a 40-hand test with the full search bot, the protective version of a high-card pass scored 10.6 points against 7.8 for the plain pass. It cut exposure from 2.1% to 1.5%, but that saves only about 0.15 points. Across all hands, the smart bot passing house style does 1.1 points a hand worse against the baseline than with plain passing (−1.93 vs −3.05). The cost is mostly the third danger card you keep and the low card (exit) you give away. These bots take control in only about 4–5% of hands. If players at your table go for control much more often than that, protection is worth more than this shows. The CLI shows the house-style option with its cost and exposure so you can judge it at the table.

**Bot strength** (`data/eval/tournaments.log`, duplicate format, 95% intervals):

| Match | Points per hand | Difference |
| --- | --- | --- |
| ISMCTS vs baseline, 10,000 hands | 4.96 vs 9.01 | −4.05 ± 0.14 |
| ISMCTS vs smart (house-style passing), 4,000 hands | 5.05 vs 8.61 | −3.56 ± 0.23 |
| Smart (plain passing) vs baseline, 20,000 hands | 5.26 vs 8.31 | −3.05 ± 0.10 |
| Smart (house-style passing) vs baseline, 20,000 hands | 5.81 vs 7.74 | −1.93 ± 0.10 |
| ISMCTS self-play, 2,000 hands | 7.17 vs 7.16 | 0.01 ± 0.33 |

## Decisions and fixes along the way

- **Headline = live simulation** (light search bots), as decided after phase 1. The model handles screening, "Why", the model check, and `--fast`.
- **"As dealt" means after the safest pass.** It's re-rated on fresh deals, so picking the best of several noisy estimates doesn't bias it low.
- **Expected points, Q♠ risk and expected hearts exclude control outcomes**, per the spec. Control shows up only in control odds and exposure.
- **The reckless-control fix (phase 1).** The pass search was choosing control passes far too often, because the playouts' defense was too weak. Defenders now duck low against a control threat and keep their heart stoppers.
- **The model file is checked against the code's feature list** and refused if they differ. Re-run `fit` after changing features.

## Open items

1. **Browser speed on real phones.** The 4-core estimate above is from Chrome on the Mac. Try Live on a couple of friends' phones; if it's too slow, make Quick the default on small screens.
2. **The model** is packed to 4.6 MB for the browser. Pruning trees could shrink it further if load time on mobile data matters.
3. **Hold rounds read about 0.6 points high** in every rater against the truth. That's only 20 cases, so it could be noise, but it's worth a bigger check.
4. **How often does your table go for control?** If you track it, the bots' control aggressiveness can be tuned to match. That decides whether house-style protection pays.
