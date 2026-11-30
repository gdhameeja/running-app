# Show the next step, not every number

The Stats tab is accurate but hard to read for progress. It answers many careful questions, such as pace as if flat and cool, metres per heartbeat, and effort against pace. It does not answer the one a runner brings to it: *am I getting better, and what's next?*

The research points to a small set of changes:

- **Lead with progress towards your own goal.** Right now that's a first comfortable 5K, after running 3K. Show it as a ladder of steps with the ones already done filled in.
- **Show plain trend arrows that say "about the same" when the change is within noise.**
- **Mark real firsts once, as recognition, not as points.**
- **Put all-time and this-year bests side by side.**
- **Move the expert charts into a section that starts collapsed.**
- **Replace the daily streaks with the weekly streak the app already uses elsewhere.** Today the Stats tab celebrates "most days in a row" and "N days in a row right now", which contradicts the app's own adherence research.

Points, XP, leagues and loss framing are left out. The evidence is mixed at best, and expected rewards can lower interest in an activity people already enjoy.

Almost none of the evidence comes from one recreational runner looking at their own stats page. Nearly all of it comes from other settings: step-count trials, coffee loyalty cards, word puzzles and diaries kept at work. Every recommendation below is design judgement built on that evidence, not a tested feature.

Throughout, **Published** means a finding from a study, **Vendor** a company feature or statement, and **Design** judgement made for this app. Most sources were read as abstracts or summaries. The notes are in `research_notes/Stats page ideas/`.

## What the page does now

The tab has headline cards for a chosen period (4 weeks, 3 months, a year) with a change against the period before, then three sections.

- **Running:** pace as run and as if flat and cool; metres per heartbeat on steady runs; how hard your running was (easy share against about 80%); an effort-against-pace scatter; weekly volume; PBs at 1, 3, 5 and 10K, shown as pace; race predictions now and then; route progress; Fun Run bursts; shoes.
- **Strength:** steps climbed on each ladder, sets by movement, calf tests.
- **You:** a year calendar, records, patterns (shown only with 5+ runs each side), fitness age by month, all-time totals, weekly reports and courses.

It already does several things well, and these should stay:

- Patterns are hidden until there's enough data.
- Strength ladders show progress as steps.
- Every chart has a "See the numbers" table.
- Changes under 2% are called "about level".

**Design.** Four gaps:

1. **No single answer to "am I improving?"** The Running section has about 11 blocks, and several need explaining before they mean anything: metres per heartbeat, "flat and cool", and a scatter whose pace axis runs backwards.
2. **Progress is measured against dates, not against your goal.** The goal right now is moving from 3K to a comfortable 5K, and nothing on the page mentions it.
3. **Daily streaks are celebrated.** `Stats.records` lists "Most days in a row", and the calendar says "N days in a row right now". The Today card uses a weekly streak with freezes, based on the adherence research in `reports/Running app enhancement ideas.md`.
4. **PBs are all-time only, and shown as pace.** A best set during a fitter spell stops being reachable and becomes discouraging.

## The evidence

### Gamification helps a little, and competition did the work

**Published.**

- **The pooled effect is modest.** A meta-analysis of 16 randomized trials (2,407 people) found a small to medium effect of gamification on physical activity, g = 0.42, about 1,600 more steps a day. The effect on moderate-to-vigorous activity was not significant ([Mazeas 2022](https://jmir.org/2022/1/e26779)).
- **Competition was the strongest version.** In STEP UP (602 adults, 24 weeks), points and levels raised activity in all three versions: support, collaboration and competition. Only competition stayed ahead of control after the game ended, by about 570 steps a day ([Patel 2019](https://pubmed.ncbi.nlm.nih.gov/31498375/)).
- **Rewards on their own didn't help.** A later trial in veterans found that gamification without financial incentives did not change activity ([PMC8271358](https://pmc.ncbi.nlm.nih.gov/articles/PMC8271358)).
- **Badges can work, with a weak design behind the result.** A two-year field study on a trading site found badges raised every activity measured. It compared one year before badges with one year after, rather than running groups side by side ([Hamari 2017](https://research.utu.fi/converis/portal/detail/Publication/27336812?lang=en_US)).
- **Long-term retention is the known weak spot.** A preregistered experiment found that a competition-based gamified app shifted users towards outside motivation. A self-exploration design avoided this ([PMC10807424](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10807424/)).

**Design.** This app has no other people in it, so the version of competition that fits is racing your past self. It already does that through ghosts and PBs. Gamification here should make that self-race visible, not add a points economy.

### Recognition helps; expected rewards can hurt

**Published.**

- **Positive feedback raised motivation, and expected rewards lowered it.** A meta-analysis of 128 experiments found positive feedback raised later free-choice activity (d = 0.33) and interest (d = 0.31). Expected, tangible, performance-contingent rewards lowered free-choice motivation (d = -0.28 to -0.40) ([Deci, Koestner & Ryan 1999](https://pubmed.ncbi.nlm.nih.gov/10589297/)).
- **A later review was milder.** It found harm mainly for tasks people already enjoy, when the rewards are tangible, expected and loosely tied to performance ([Cameron et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC2731358)).

**Design.** The user already enjoys running, which is the case where undermining is most likely. Milestones should tell you something true about what you did ("first 5K without stopping"), arrive without being promised in advance, and carry no points.

### Small wins on a goal you care about

**Published.** In about 12,000 daily work diaries from 238 professionals, progress on meaningful work was the most powerful positive event of the day, and most of it came as small wins ([Amabile & Kramer](https://www.library.hbs.edu/working-knowledge/how-small-wins-unleash-creativity)). This is observational and about work, not exercise.

**Published.** The goal-gradient effect: effort rises as a goal gets closer. A café card that needed 10 stamps but came with 2 "bonus" stamps already on a 12-stamp card was finished faster than a plain 10-stamp card, a median of about 10 days against 15. Rival explanations such as sunk cost didn't account for it ([Kivetz, Urminsky & Zheng 2006](https://business.columbia.edu/sites/default/files-efs/pubfiles/1200/goalgradient.pdf)).

**Design.** Show the next milestone and how close you are to it. Count the steps already done, so the bar starts partly full. This is honest here, because the earlier steps were really done.

### Compare with yourself, and be honest about noise

**Published.** On a word-puzzle task, feedback against your own earlier results led to higher expectations of future success, and failure was more often put down to effort, than with feedback against other people ([McColskey & Leary 1985](https://scholars.duke.edu/publication/676853)). I found no study comparing the two for exercise.

**Published.** Smoothed trend lines made viewers more likely to read a rise or fall into case data that was flat ([Stein & Jacobson](https://arxiv.org/pdf/2309.08018)). How much a line wiggles also biases estimates of its average ([Moritz et al. 2023](https://visualcognition.psych.northwestern.edu/publications/Moritz_etal_BiasLineGraphEstimates_2023.pdf)). Summarised charts supported trend recognition at least as well as raw line charts ([Proma et al.](https://arxiv.org/html/2510.11912)).

**Published.** The weekly report research (`reports/Weekly running performance report.md`) found that one week of about three runs can't show a real fitness change. Comparisons need about 4-week blocks.

**Published.** Some of 141 lapsed Fitbit users said they got no value from the data or couldn't connect it to what they did. Newer users preferred views of when they were active, while longer-term users preferred views of how long their record was ([Epstein et al. 2016](https://homes.cs.washington.edu/~jfogarty/publications/ubicomp2016.pdf)).

**Vendor.** Apple's Fitness Trends shows one arrow per measure, comparing the last 90 days with the last 365. A down arrow comes with a concrete suggestion, and a measure without enough data is listed as needing more ([Apple](https://apple.co/36ggRsf)). Strava added yearly best efforts beside all-time ones, and one write-up notes that an old PB from peak fitness can become irrelevant or demotivating ([T3](https://www.t3.com/active/strava-annual-best-efforts-rollout-0426)).

**Design.** Trend arrows must be able to say "about the same". The page's existing 2% rule and 4-week minimum are the right guards. Each arrow should come with something to do.

### Daily streaks: already settled in this repo

**Published** (from `research_notes/Running app enhancement ideas/adherence_features_evidence.md`): daily run streaks carry injury and stress risk, broken streaks reduce effort, and weekly goals with slack or a freeze do better. The Today card follows this. The Stats tab doesn't yet.

## Recommendations

The effort figures are my estimates for this codebase.

| # | Change | What it looks like | Effort | Why |
|---|---|---|---|---|
| 1 | **Weekly streak instead of daily** | Take "Most days in a row" out of `Stats.records` and the calendar line. Show `TrainingPlan.streak` (weeks kept, freezes) instead. Without a plan, show weeks with at least one session. | Hours | Removes a contradiction with the app's own adherence rules |
| 2 | **Road to 5K ladder** | Steps: 3K comfortable → 3.5K → 4K → 4.5K → first 5K → 5K without stopping → 5K under a target. It uses the strength ladder's step graphic, with steps already done filled in. The next step respects the plan's 10% long-run rule ("Next: 3.5 km; your long runs get you there in about 2 weeks"). "Without stopping" uses the stop detection in `analysis.js`. Later ladders: 10K, then half. | 1-2 days | Goal gradient, small wins, self-comparison; aims at where the runner is now |
| 3 | **"Am I getting better?" arrows at the top** | Three or four plain lines comparing the last 4 weeks with the 3 months before: easy runs quicker (flat and cool), longest run, time moving each week, strength steps climbed. Each is ▲, ▼ or "about the same" (under 2%, or too few runs), and a ▼ comes with one suggestion. | 1 day | Apple-style trend reading, with the noise guard the weekly report research asks for |
| 4 | **Bests as times, all-time and this year** | A 1, 3 and 5K table: all-time, this year, latest. A gap line: "12 s off your 3K best; your last 3K was 20 s off". | Hours to 1 day | Yearly bests stay reachable; the gap gives a near goal |
| 5 | **Collapsible "Dig deeper" section** | The Running section opens with the arrows, the ladder and bests. Metres per heartbeat, the effort scatter, how hard your running was, flat and cool, and the volume chart move into a section that starts collapsed. Headings become questions ("Are your easy runs getting quicker?"). | Hours | Lapsed-user study: data that can't be tied to action loses people |
| 6 | **Milestones for real firsts** | Each fires once, as a line on the run or workout summary, and is listed under You as a dated timeline. Examples: first 4K; first run without walking; a new ladder rung; 25 calf raises a leg; 8 weeks kept. No points. Nothing for opening the app or for volume alone. | 1-2 days | Recognition that tells you something true, not expected rewards |
| 7 | **One strength level** | A single figure across all ladders ("Step 14 of 60"), and the nearest step-up ("3 more reps to diamond push-ups"). | Hours | The same goal gradient for strength |
| Skip | Points or XP, leagues, losing points for misses, daily streaks, badges for logging in or for volume alone, a generated "AI insight" text | n/a | n/a | Expected rewards can undermine; daily streaks are already ruled out; past research rejected opaque insight text |

Suggested order: 1, 2, 3, 4, 5, 6, 7.

Items 1 and 5 are cheap clean-ups. Items 2 and 3 are the substance. Items 4, 6 and 7 build on them.

## Open questions

- **The ladder steps are guesses.** Half-kilometre steps suit someone moving from 3K to 5K, but they should be tuned once the user's own long-run growth under the 10% rule is visible.
- **"5K under a target" needs a target.** It could come from the plan's predicted 5K, or the runner could type one in.
- **The milestone list should stay short.** If milestones arrive too often they stop meaning anything. There's no evidence on the right rate, so it's a judgement call.
- **The fair test is the app's own data.** Look at sessions per week and longest runs over the next two 8-10 week blocks, against the blocks before the change.

## Conclusion

The app already measures nearly everything that matters. What's missing is a frame: a goal at the top, a next step close enough to reach, and honest arrows in place of charts the user has to interpret. Most of the gamification the research supports is that frame. It means racing your past self, being recognised for real firsts, and seeing progress towards a goal you chose. The parts it warns against are points, expected rewards and daily streaks, and the app can do without them.
