/** Plain-language explanation of what each rating mode actually does. Numbers match src/sim/live.ts, src/service/core.ts and data/model. */
import { forwardRef } from 'react';

export const HowItWorks = forwardRef<HTMLDetailsElement>(function HowItWorks(_, ref) {
  return (
    <details className="panel explainer" ref={ref} id="how-it-works">
      <summary><h3>How the ratings work</h3><span className="muted small">What each mode does, and how far to trust it</span></summary>

      <p className="lede">
        Every rating answers one question: <em>if you played this hand many times against sensible opponents, how many points would you
        take on average?</em> Nobody can know where the other 39 cards are, so the app either plays the hand out many times with the
        unknown cards dealt at random (the two simulation modes) or predicts what those play-outs would show (model only).
      </p>

      <section>
        <h4>What the numbers mean</h4>
        <dl className="terms">
          <dt>Expected points</dt>
          <dd>Your average penalty points over all the simulated deals: 1 for each heart you take, 13 for the Q♠. Lower is easier.
            Deals where one player takes all 26 points are left out of this average, because a 26-point swing would drown out
            everything else. They're counted separately as control odds and exposure.</dd>
          <dt>Control odds</dt>
          <dd>How often <em>you</em> took all 26 points, so you scored 0 and everyone else 26.</dd>
          <dt>Exposure</dt>
          <dd>How often an <em>opponent</em> took all 26 points, leaving you with 26.</dd>
          <dt>Likely range</dt>
          <dd>The middle 80% of outcomes: in one deal in ten you take fewer points, and in one in ten you take more.</dd>
          <dt>Harder than N% of hands</dt>
          <dd>Where these expected points rank among the 20,000 random hands the model was trained on, each rated as dealt.</dd>
          <dt>Q♠ risk and expected hearts</dt>
          <dd>How often you end up with the Q♠, and how many hearts you take on average.</dd>
          <dt>The ± figure</dt>
          <dd>The simulation's own margin of error from using a limited number of deals. If the same rating were run again with new
            random deals, it would land within this distance 95 times out of 100. It says nothing about whether the simulated players
            are good enough; that's what the accuracy figures below are for.</dd>
        </dl>
      </section>

      <section>
        <h4>Live simulation <span className="tag">default · seconds</span></h4>
        <ol>
          <li><strong>Deal the unknown cards.</strong> You hold 13 cards. The other 39 are shuffled and dealt to the three
            opponents, 400 times over. If you've entered the cards you received, those stay fixed in the passer's hand.</li>
          <li><strong>Pass.</strong> You pass the cards you chose. Each opponent passes in house style: their three most dangerous
            cards, except that a pass of several high cards swaps one of them for a low card they can still beat, as protection
            against someone taking all 26.</li>
          <li><strong>Play.</strong> All four seats, yours included, are played by a <em>search player</em>. Before each card, it runs about
            100 trial play-outs. Each trial deals a random layout of the cards it can't see, consistent with everything it has
            observed: cards played, who has run out of which suit, how many cards each player holds, and what it passed. It then tries
            one of its possible cards and finishes the hand with quick rule-of-thumb play. Trials are steered toward the cards doing
            best so far, while still testing the others, and it plays the card that came out best. It plays to win, under the scoring
            you use, so it will go for all 26 when its cards allow and will try to stop an opponent who is going for it. The technical
            name is <em>information-set Monte Carlo tree search</em>: "Monte Carlo" means decisions made by random sampling, and
            "information set" means it only samples layouts consistent with what it can see.</li>
          <li><strong>Average.</strong> The figures are averages over all 400 played-out deals.</li>
        </ol>
        <p><strong>Choosing pass options</strong> takes two rounds:</p>
        <ul>
          <li>The app first gathers about 15 to 20 sensible candidate passes:
            <ul>
              <li>the 10 the model rates safest</li>
              <li>the 3 it rates best for taking all 26</li>
              <li>the house-style pass</li>
              <li>the plain "three most dangerous cards" pass</li>
              <li>the strongest defensive passes by rule of thumb</li>
              <li>up to 3 passes that empty a suit</li>
            </ul>
          </li>
          <li>In round one, the quick players play out every candidate 1,500 times.</li>
          <li>In round two, the finalists are played 200 times each by the search players, all on <em>the same</em> 200 deals, so the
            differences come from the pass and not from luck of the deal. The finalists are:
            <ul>
              <li>the 4 lowest-scoring candidates</li>
              <li>the best shot at taking all 26</li>
              <li>the house-style pass</li>
              <li>the best suit-emptying pass, always included because the quick players undervalue empty suits</li>
            </ul>
          </li>
          <li>"Before the pass" is the safest finalist, rated again on 400 fresh deals.</li>
        </ul>
        <p className="accuracy"><strong>Accuracy.</strong> The app compared live ratings with ratings from the same search player
          at full strength (1,000 sampled layouts per decision, 300 deals) on 200 test hands. On average the two differed by 0.49
          points, 91% were within 1 point, and every one was within 2 points.</p>
      </section>

      <section>
        <h4>Quick simulation <span className="tag">under a second</span></h4>
        <p>
          The same deal, pass and average steps, but all four seats are played by the <em>quick player</em>, which doesn't search
          at all. It follows card-sense rules, using only what that player can see, and switches between three modes:
        </p>
        <ul>
          <li><strong>Normal:</strong> play under the winning card, get rid of dangerous cards, and lead short suits to empty them.</li>
          <li><strong>Going for all 26:</strong> once it has taken every point so far and holds enough sure winners, it keeps
            winning tricks.</li>
          <li><strong>Defense:</strong> when another player is on track to take all 26, make sure someone else takes a point.</li>
        </ul>
        <p>
          Because it's so fast, each rating uses 4,000 deals, ten times as many as live mode. Each pass candidate gets 1,500, all
          compared on the same deals. That leaves almost no random noise, but the players are weaker, so the answer is less faithful to real
          play.
        </p>
        <p className="accuracy"><strong>Accuracy.</strong> Against the same full-strength reference, quick ratings differed by 0.86
          points on average. 68% were within 1 point and 94% within 2. The quick players also tend to undervalue emptying a suit.</p>
      </section>

      <section>
        <h4>Model only <span className="tag">instant</span></h4>
        <p>
          A statistical model predicts what the simulation would say without playing any cards. There's a separate model for each
          stage (as dealt, after your pass, after receiving), and each one predicts every figure on the card.
        </p>
        <ul>
          <li><strong>What it looks at:</strong> 71 measurements of the hand. Examples are the length of each suit; its lowest,
            second-lowest and highest card; counts of high and low cards; empty and short suits; how well the Q♠ is guarded; which
            cards you passed; and whether your pass emptied a suit or kept a low card for protection.</li>
          <li><strong>How it predicts:</strong> <em>boosted decision trees</em>. It adds together hundreds of small trees of yes-or-no
            questions, such as "three or more spades below the queen?" Each tree is trained to correct the mistakes of the ones
            before it.</li>
          <li><strong>What it learned from:</strong> it was trained in two layers.
            <ul>
              <li>20,000 random hands, each rated at every stage by the quick simulation (2,000 deals each).</li>
              <li>2,400 hands rated by <em>both</em> the quick and the search simulation. A second layer learned the difference
                between them, so the model aims at the live simulation's answer, not the quick one.</li>
            </ul>
          </li>
          <li><strong>Pass options</strong> are picked from the same candidate list as live mode, each rated by the model.</li>
        </ul>
        <p className="accuracy"><strong>Accuracy.</strong> On hands it never saw in training, the model's expected points differed
          from the search simulation by about 0.6 points before and after your pass (80% within 1 point). After receiving it
          differed by about 0.95 points (64% within 1). Part of that difference is the simulation's own random noise, which is roughly
          0.45 points on those test ratings, so the model is somewhat better than these figures suggest.</p>
      </section>

      <section>
        <h4>Also shown with every rating</h4>
        <dl className="terms">
          <dt>Why</dt>
          <dd>A short readable formula of 14 terms, fitted to the model's predictions. Each chip, such as "4 low hearts", shows how
            many points that feature adds to or removes from an average hand. It explains the rating but doesn't produce it.</dd>
          <dt>Model check</dt>
          <dd>The model's prediction, shown next to a simulation result. If they differ by more than 1.5 points, the hand is flagged as
            unusual. Trust the simulation in that case, because the model has seen few hands like it.</dd>
          <dt>Simulated incoming pass</dt>
          <dd>When you let the app pick the cards you receive, it deals the passer a random hand from the cards you can't see. That
            player then passes in house style.</dd>
        </dl>
      </section>

      <section>
        <h4>Where it runs</h4>
        <p>
          Everything happens in your browser. The model is built into the page, and the simulations run in the background on
          your device's processor cores, several hands at once. Nothing you enter is sent anywhere, and the page keeps working
          offline once it has loaded. That's also why Live simulation is quicker on a laptop than on an older phone: if it feels
          slow, Quick simulation gives a usable answer in under a second.
        </p>
      </section>
    </details>
  );
});
