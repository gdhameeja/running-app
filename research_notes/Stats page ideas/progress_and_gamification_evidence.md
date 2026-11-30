# Evidence on progress display and gamification, for the Stats tab

Scope: how to show progress so it's easy to understand, and which gamified elements help or hurt. This is read for a personal app with one user: a recreational runner moving from 3K to 5K, plus bodyweight strength. The app has no social features.

Labels: **[Published]** = peer-reviewed. **[Vendor]** = company feature or documentation. **[Secondary]** = press or summaries.

Caveat: almost everything here was read as an abstract or a summary, not as full text. Figures that only came from summaries are marked.

---

## 1. Does gamification increase activity?

- **[Published] Mazeas et al. 2022, JMIR (16 RCTs, n=2,407):** g = 0.42 (95% CI 0.14-0.69). Steps rose about 1,610 a day (95% CI 372-2,847). For moderate-to-vigorous activity, g = 0.31 (95% CI -0.19 to 0.80), not significant. Figures are from the preprint abstract. — [JMIR](https://jmir.org/2022/1/e26779)
- **[Published] Later reviews in narrower groups:** in cardiovascular disease, about 697 more steps a day, with a prediction interval that includes zero. In children, a significant gain in moderate-to-vigorous activity. — [PubMed 39854099](https://pubmed.ncbi.nlm.nih.gov/39854099/); [PMC12445784](https://pmc.ncbi.nlm.nih.gov/articles/PMC12445784)
- **[Published] Patel et al. 2019, STEP UP, JAMA Intern Med (n=602, 24 weeks plus 12 weeks of follow-up):** points and levels in support, collaboration and competition versions. All three raised activity during the game. Competition did best, at about 920 more steps a day than control. Only competition stayed ahead in follow-up, by an adjusted 569 steps (95% CI 142-996). — [PubMed](https://pubmed.ncbi.nlm.nih.gov/31498375/); [PMC6735420](https://pmc.ncbi.nlm.nih.gov/articles/PMC6735420)
- **[Published] Veterans trial:** gamification plus social support plus loss-framed money raised activity a little during the 12 weeks, but not afterwards. Gamification without incentives didn't change activity. — [PMC8271358](https://pmc.ncbi.nlm.nih.gov/articles/PMC8271358)
- **[Published] Hamari 2017, Computers in Human Behavior:** badges on a peer-to-peer trading service. A year before badges (n=1,410) was compared with a year after (n=1,579). All four usage measures rose. This is a before-and-after design, not a concurrent randomized one. — [Turku research portal](https://research.utu.fi/converis/portal/detail/Publication/27336812?lang=en_US)
- **[Published] Motivation crowding in gamified fitness apps (2024, mixed methods, preregistered experiment):** a competition-based gamified app led to an overemphasis on outside motivation. A self-exploration-based design reduced this. — [PMC10807424](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10807424/)

**Inference:** the effects are real but modest, they're strongest with competition, and they fade. For a single user, competing against your past self is the substitute.

## 2. Rewards and feedback

- **[Published] Deci, Koestner & Ryan 1999, Psychological Bulletin (128 experiments):**
  - Positive feedback raised free-choice behaviour (d = 0.33) and self-reported interest (d = 0.31).
  - Expected, tangible, performance-contingent rewards lowered free-choice motivation (d = -0.28 to -0.40).
  - [PubMed](https://pubmed.ncbi.nlm.nih.gov/10589297/)
- **[Published] Cameron and colleagues (later meta-analysis):** rewards are generally not harmful. Negative effects appear mainly for tasks people already find interesting, when rewards are tangible, expected and loosely tied to performance. — [PMC2731358](https://pmc.ncbi.nlm.nih.gov/articles/PMC2731358)
- **[Published] McColskey & Leary 1985:** on an anagram task, feedback against your own earlier results gave higher expectations of future success, and failure was put down more to effort, than with feedback against other people. Not an exercise task. — [Duke Scholars](https://scholars.duke.edu/publication/676853)

**Inference:** recognise real achievements, unannounced, as information. Avoid point systems the user would come to expect.

## 3. Progress and goals

- **[Published] Kivetz, Urminsky & Zheng 2006, J Marketing Research 43:39-58:** goal gradient: effort speeds up near the reward. A 12-stamp card with 2 bonus stamps already on it was finished faster than a 10-stamp card, a median of about 10 days against 15. That median comes from a Columbia summary. Sunk cost and other rival accounts didn't explain the effect. — [paper PDF](https://business.columbia.edu/sites/default/files-efs/pubfiles/1200/goalgradient.pdf); [Columbia summary](https://business.columbia.edu/insights/chazen-global-insights/goal-gradient-hypothesis-resurrected-purchase-acceleration)
- **[Published] Amabile & Kramer, The Progress Principle (2011):** about 12,000 daily diary entries from 238 professionals. Progress on meaningful work was the most powerful positive event of the day, and most progress came as small wins. Observational, self-reported, and about work rather than exercise. — [HBS Working Knowledge](https://www.library.hbs.edu/working-knowledge/how-small-wins-unleash-creativity)

**Inference:** show the next milestone and the distance to it. Count the steps already done, so the user starts partway up.

## 4. Reading trend charts

- **[Published] Stein & Jacobson:** in a crowd-sourced experiment on COVID-19 case charts, smoothed trend lines made people more likely to see a rise or fall instead of a flat line. Bars helped people spot recurring patterns. — [arXiv 2309.08018](https://arxiv.org/pdf/2309.08018)
- **[Published] Moritz et al. 2023:** how much a line moves up and down biases viewers' estimates of its average. — [PDF](https://visualcognition.psych.northwestern.edu/publications/Moritz_etal_BiasLineGraphEstimates_2023.pdf)
- **[Published] Proma, Quadri & Rosen (72 participants):** aggregated charts did about as well as standard line charts and supported more accurate trend recognition. Trellis and spiral charts did worse. — [arXiv 2510.11912](https://arxiv.org/html/2510.11912)
- **[Published] Sketching study:** the noisier a line chart, the more people redrew only the broad trend. — [arXiv 2510.11927](https://arxiv.org/html/2510.11927)
- **[Published] Epstein et al. 2016, UbiComp (141 lapsed Fitbit users):** some got no value from the data or couldn't connect it to behaviour change. People who had tracked for under 4 months preferred day-of-week and time-of-day views. Longer-term trackers preferred views showing how long their record was. — [PDF](https://homes.cs.washington.edu/~jfogarty/publications/ubicomp2016.pdf)

**Inference:** summarise into a direction, and keep a "no real change" state for when the movement is within noise. Pair each trend with something to do.

## 5. What other apps do

- **[Vendor] Apple Fitness Trends:** one arrow per measure, comparing the last 90 days with the last 365. A down arrow comes with a concrete suggestion. It needs 180 days of data before it starts, and measures without enough data are listed as needing more. — [Apple support](https://apple.co/36ggRsf); [Macworld](https://www.macworld.com/article/3429077/ios-13-and-apple-watch-activity-trends-give-you-the-big-picture.html)
- **[Vendor] Strava (2026):** yearly best efforts beside all-time ones, and weekly streak stickers. — [T3](https://www.t3.com/active/strava-annual-best-efforts-rollout-0426); [endurance.biz](https://endurance.biz/2026/industry-news/strava-rolls-out-annual-best-efforts-and-expands-global-language-support/)
- **[Secondary]** An old PB from peak fitness "can become irrelevant, or even worse, demotivating". — same T3 article
- **[Vendor] Garmin Connect yearly summary (leaked beta, 2025):** yearly bests such as fastest 5K and longest run. — [the5krunner](https://the5krunner.com/2025/11/06/garmin-connect-rundown-leaked-2025/)

## 6. Streaks (from the earlier research in this repo)

See `research_notes/Running app enhancement ideas/adherence_features_evidence.md`. Daily run streaks carry injury and stress risk, and a broken streak reduces effort. Weekly goals with slack or a freeze are the supported alternative.

## Gaps

- No trial tests a progress page, milestones or PB displays for runners.
- No exercise study compares feedback against your own past with feedback against other people.
- No evidence was found on how often milestones can appear before they lose meaning.
- Badge evidence comes from a trading site, not fitness.
