# Hearts Hand Difficulty Rater — Requirements

Dec 14, 2026 · @Mark

## Overview

A mobile web page that rates how hard a Hearts hand is: photograph your 13 cards and see the points you should expect to take, before and after the pass.

- **Users:** Mark and the friends he plays Hearts with, at the table, on their phones
- **Core question:** "On average, what can I expect from this hand?"
- **Success:** a photo becomes a rated hand in under 10 seconds, and the expected-points number lands within about ±1 point of a full simulation on typical hands
- **Out of scope for v1:** playing a full game against the bots, multiplayer sync, native apps

## Game rules

The engine plays standard 4-player Hearts with one house rule and the group's own name for shooting the moon.

- **Deck and scoring:** 52 cards, 13 each. Each heart = 1 point, Q♠ = 13, 26 points per hand. Lowest score wins.
- **Passing:** 3 cards, rotating left, right, across, hold.
- **Lead:** the 2♣ leads the first trick. Hearts can't be led until a heart has been played (hearts broken).
- **House rule (no points on the first trick):** no heart or Q♠ may be played on the first trick unless the player holds nothing else.
- **Taking control:** a player who takes all 26 points scores 0, and each other player takes 26.
- **Rules engine:** every rule above is a setting in one config file, so it can change later without touching the bots.

## User flow

Each hand gets three ratings: as dealt, after your pass, and after the cards you receive.

1. **Set the pass direction.** The app moves to the next direction each hand, and you can override it.
2. **Photograph the dealt hand.** Confirm or fix the 13 cards it read.
3. **See the "before" rating.** You get expected points for the dealt hand, plus two recommended passes: safest and best control shot.
4. **Choose your pass.** Tap a recommendation or pick any 3 cards. The rating updates live as you choose.
5. **Enter what you received.** Photograph the new hand, or tap in the 3 incoming cards.
6. **See the "after" rating** for the hand you'll actually play.
7. **Review the summary:** dealt → after your pass → after receiving, with the change at each step.
8. **Save to the session log** (see Hand tracking).

On hold rounds, steps 3–7 collapse into a single rating.

## Photo input

Cards are read by an AI vision model, called through a small backend so the API key never reaches the browser.

- **Capture:** the phone's camera opens from the page (standard file input with camera capture). No app install.
- **Preprocessing:** resize the image on the phone to about 1,500 px wide before upload, to keep it fast.
- **Recognition:** the backend sends the image to a vision model, which returns a structured list of cards (rank and suit).
- **Validation:** reject the result unless there are exactly 13 distinct cards. Show any card it was unsure of highlighted.
- **Correction:** the hand appears sorted by suit, and tapping a card opens a picker to fix it. Nothing is scored until you confirm.
- **Fallback:** manual entry with a 52-card tap grid if the photo fails.
- **Privacy:** images are not stored after recognition.
- **Target:** at least 95% of hands read perfectly from a reasonable fanned photo, in under 5 seconds.

## Bots and simulation

The ratings are only as honest as the bots, so they need to play like strong humans: tracking cards, passing with a plan, and going for control when the hand supports it.

**Bot requirements**

- **Search-based play:** Information Set Monte Carlo Tree Search (ISMCTS). It samples plausible hidden hands that are consistent with everything seen so far, then searches for the best card.
- **Card tracking:** remembers played cards and infers voids (a player who didn't follow suit has none of it).
- **Passing:** chooses passes by simulation, not fixed rules, with both a defensive mode and a control mode.
- **Taking control:** recognizes when a control run is realistic, commits to it, and abandons it when it fails.
- **Defense:** spots an opponent's control attempt and deliberately keeps one point card to stop it.
- **Respects all rules,** including no points on the first trick.

**Validation**

- Benchmark against a rule-based baseline bot in head-to-head matches, and against a published open-source Hearts AI if one fits.
- Mark plays test hands against the bots, as a sanity check that they "feel" strong.
- Target: the strong bot clearly beats the baseline over 10,000+ hands, with control attempts succeeding at a realistic rate rather than never or recklessly.

**Simulation runs (offline)**

- Generate training data: large numbers of random deals played out fully, logging each player's hand, pass, received cards and final points.
- Runs on the Mac mini or on AWS spot compute. Search-based bots are slow, so the deal count is set by the compute budget.
- Output: a dataset of hands to features to outcomes, which feeds the Scoring section.

## Scoring: formula and model

Two scorers, both fit from the simulation data and run in the browser: a readable formula as the headline, and a learned model as the cross-check.

**Hand features (shared by both)**

- Spades: holding the Q♠, A♠ or K♠, and how many low spades guard them
- Length and shortness in each suit: voids, singletons, doubletons
- Hearts: count, how many are low (2–6) vs. high, and whether you hold the top hearts
- High cards overall, and "exits" (low cards that let you duck a trick)
- Pass direction and seat context (for example, who leads after the 2♣)

**Formula (the headline number)**

- A points-style score, like "+3.5 for an unguarded A♠", with weights fit by regression on the simulation data
- Few enough terms to read on one screen and argue about at the table

**Model (the cross-check)**

- A gradient-boosted tree model on the same features, exported to run in the browser
- If the formula and model disagree by more than a set margin, flag it as an "unusual hand" and offer a deeper check (see Architecture)

**Accuracy targets**

- Both are tested on held-out deals, never on the data they were fit on
- Formula within about ±1 expected point of the full simulation on typical hands, and the model tighter than that
- Percentiles come from the distribution of all simulated hands

## Taking control analysis

Control is rated separately from expected points, and every pass option shows how it moves your control odds.

- **Control odds:** the chance a strong player takes control with this hand
- **Exposure:** the chance an opponent takes control against you, leaving you with 26
- **Expected points exclude control outcomes,** so the headline number reflects normal play; control appears only in these two figures
- **Pass impact:** for each candidate pass, show the change in expected points, control odds and exposure. Passing high hearts or the Q♠ usually lowers your control odds; keeping them raises them.
- **Two recommended passes:** "safest" (fewest expected points) and "best control shot" (highest control odds), side by side
- **Direction matters:** cards passed to a known seat change that player's control chances too, so exposure is recalculated after the pass
- **Training data:** control features (top hearts held, long running suits, Q♠ with cover) are learned from the bots' real control attempts in simulation

## Outputs

Every rating screen shows the same set of figures, so before and after can be compared line by line.

| Output | Example | Notes |
| --- | --- | --- |
| Expected points | 7.4 | Headline number, from the formula |
| Likely range | 3–13 | Middle 80% of simulated outcomes |
| Percentile | Harder than 87% of hands | Against all simulated hands |
| Q♠ risk | 31% | Chance you take the Q♠ |
| Expected hearts | 3.2 | Excludes the Q♠ |
| Control odds | 4% | See Taking control |
| Exposure | 2% | Chance an opponent takes control on you |
| Why | "A♠ K♠ with only 2 low spades" | Top 2–3 formula terms |
| Model check | Agrees / Unusual hand | Formula vs. model |

Example values are placeholders for layout, not real results.

## Hand tracking

Every rated hand is saved to a game-night log, and entering the points you actually took turns it into a luck vs. play scorecard.

- **Saved per hand:** date, game session, pass direction, dealt hand, cards passed, cards received, all three ratings, and control odds
- **Actual result:** after the hand, tap in the points you took (0–26, or "took control")
- **Expected vs. actual:** a running total across the night. Taking fewer points than expected suggests good play or luck; more suggests the reverse.
- **Session view:** a list of the night's hands, with the hardest and easiest dealt hands called out
- **History:** a trend across game nights, such as average dealt difficulty and average expected-minus-actual
- **Storage:** saved to the backend so the log survives clearing the browser and works across devices
- **Identity (v1):** a simple player name plus a private link. No passwords.
- **Export:** download the log as CSV

## Architecture

A static site on S3 behind CloudFront, plus a small serverless API for the three things a static site can't do safely: calling the vision model, storing the hand log, and deep checks.

*Diagram: The phone does the scoring; AWS reads photos and keeps the log (architecture · static site, small API, offline training)*

- **Static site:** HTML, JS and the trained model files in S3, served through CloudFront. All normal scoring runs in the browser, so ratings are instant and work on weak signal.
- **API (/api/\* on the same CloudFront domain):** Lambda functions behind API Gateway or a Lambda function URL. Three endpoints: recognize cards, read and write the hand log, and run a deep check.
- **Card recognition:** a vision model on Amazon Bedrock (for example, Claude). The key stays server-side, and photos are discarded after reading.
- **Hand log:** DynamoDB, keyed by player and session.
- **Deep check:** for "unusual hand" flags, a Lambda runs a few thousand fast simulations of that exact hand, with a lighter bot, and returns in a few seconds.
- **Offline training:** the simulator and fitting run on the Mac mini or AWS spot instances. New model files are uploaded to S3 with a version number shown in the app.
- **Cost guardrails:** rate limit the API, and set an AWS budget alert. Expected cost at friend-group scale is a few dollars a month.

## Phasing and open questions

Build the bots first: everything else depends on how honest their play is.

1. **Phase 1, engine:** rules engine, baseline bot, then the ISMCTS bot with control play. Validate by tournament and by Mark playing against it.
2. **Phase 2, data and scoring:** run simulations, build features, fit the formula and model, check accuracy on held-out deals.
3. **Phase 3, web app:** manual card entry, before/after ratings, pass recommendations, control odds. Deploy to S3 and CloudFront.
4. **Phase 4, photo and tracking:** Bedrock card recognition, the hand log in DynamoDB, the session view and CSV export.
5. **Phase 5, polish:** deep-check endpoint, history trends, sharing a result with the table.

**Open questions**

- [ ] Confirm the standard rule that hearts can't be led until broken (it's assumed above).
- [ ] Is the Q♠ also allowed to be led anytime, or only after hearts are broken?
- [ ] Should friends each get their own log, or is it one shared log per game night?
- [ ] Language for the engine: Python for fast iteration, or TypeScript so the same code runs in the browser?
- [ ] Compute budget for the offline simulations, which sets how many deals we can play.
