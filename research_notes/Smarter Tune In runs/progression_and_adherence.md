# Progression step size, adaptation and adherence for personalised "Tune-In" runs

Scope: one recreational runner, consumer sensors (cheap watch with nightly resting HR and sleep through Health Connect; HRV missing or poor; noisy wrist HR during runs; pace and GPS; post-run RPE; pre-run feel rating). Research done 2026-12-04. Evidence strength tags: [MA] meta-analysis or systematic review, [RCT], [Cohort] observational, [Theory] modelling or lab theory, [Opinion].

Current app logic, for reference: "Faster" learned step 1-6%, +0.5-1 pt after a hit (pace ratio <=1.01), -1.5 pt after a miss (ratio >1.04, unfinished, or HR >92% max), feel nudges ±. "Further" +~6% distance after a run held without fading, repeat after a fade, -10% after two fades.

---

## 1. Individual response to training: what it means for per-person step sizes

### Takeaway
People really do differ in how they respond to training. But much of the apparent "non-response" in pre/post studies is measurement noise, or a dose that was too low. For a single runner, this argues for learning a per-person rate from many repeated observations, smoothed over time, rather than treating any one run as a verdict, and for a "not yet" (give more time or dose) stance rather than "non-responder".

### Cited Findings
- Mann, Lamberts & Lambert 2014 (Sports Med 44:1113-24) [review]: the group mean hides wide individual variation in response to standardised endurance training. The pre-training phenotype predicts only a small part of the later response. Non-genetic contributors include individual differences in the homeostatic stress of each session and in recovery, linked to training status, **sleep, psychological stress** and habitual activity — [PubMed](https://pubmed.ncbi.nlm.nih.gov/24807838/)
- Re-analysis of HERITAGE (Bouchard's family study) that accounts for random within-subject variation found **no clinically important inter-individual differences in VO2max response**. It argues most studies of individual response have no comparator sample to separate true response from noise — [Sports Med 2017, doi 10.1007/s40279-017-0680-8](https://link.springer.com/10.1007/s40279-017-0680-8) (summarised via search; full text not read)
- Hecksteden & Rosenberger 2015 (statistical perspective): within-subject variation in training efficacy cannot be revealed by comparison with a control group. It needs repeated interventions or tests. A low signal-to-noise ratio in a single case cannot be compensated by a larger sample size — [Heidelberg record](https://heibib.ub.uni-heidelberg.de/search/Record/1556522673)
- Hecksteden et al. 2018 (J Appl Physiol 124:1567-79) [RCT-like repeated-testing trial]: 1-year walking/jogging programme, 36 untrained adults, extra VO2max tests at 3, 6 and 9 months. Individual training responses of relevant size (>0.2 × baseline between-subject SD in VO2max) were shown by several approaches. The authors stress the limits of classifying people as responders or non-responders — [Heidelberg record](https://heibib.ub.uni-heidelberg.de/search/Record/1679446436)
- Montero & Lundby 2017 (J Physiol 595:3377-87) [RCT, n=78 healthy young men]: 6 weeks at 1, 2, 3, 4 or 5 sessions of 60 min per week. Non-responders (change within the typical error of ±3.96% in maximal power output) were 69%, 40%, 29%, 0% and 0% of each group. After a second 6-week block with 2 extra sessions per week, **non-response was eliminated in everyone**. Haemoglobin mass was the main determinant of VO2max (r_partial 0.49) — [PMC5451738](https://pmc.ncbi.nlm.nih.gov/articles/PMC5451738)
- Bonafiglia et al. 2021 (Front Physiol) [SR]: recommends estimating inter-individual differences statistically, accounting for error and a smallest worthwhile change or minimal clinically important difference, and advises against the label "non-responder" — [Frontiers PDF](https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2021.665044/pdf)
- A 2022 review proposes dropping "poor responder", noting that "poor" and "high" responders show similar change in cardiorespiratory fitness once training frequency is raised — [PMC9229615](https://pmc.ncbi.nlm.nih.gov/articles/PMC9229615)

### Inferences
- One run's pace ratio is a very noisy measure of capacity. Wind, heat, terrain, GPS error, sleep and stress all move it by several %. That is the same size as the step itself (1-6%). The app's asymmetric update (+0.5-1 / -1.5) reacts to every run, so it will partly track noise. A smoothed per-person estimate, such as an exponentially weighted or Bayesian estimate of "sustainable main-set pace" with its own uncertainty, matches the Hecksteden logic of repeated measurement better.
- The per-person quantity worth learning is less "how fast does this person adapt" (slow to show, needs weeks) and more "how hard a target this person reliably completes today". That is a difficulty-calibration problem (section 3), and it can be learned within a few weeks of runs.
- Montero & Lundby suggest that stalled progress should first trigger more frequency or volume (dose) or patience, not a conclusion that the runner "can't improve". The app's messages should avoid any "non-responder" framing.

### Gaps
- No study was found that estimates individual *rate of pace improvement per session* in recreational runners, which would let a step size be set directly from physiology.
- The HERITAGE original figures (Bouchard 1999: mean VO2max gain about 19%, range roughly 0 to 1 L/min) were not verified in this session.

---

## 2. Autoregulation and daily readiness: which signals work with only resting HR, sleep and a feel rating?

### Takeaway
HRV-guided endurance training gives small benefits at best. Pooled performance and VO2max effects are small and often non-significant, with fewer low responders. Subjective self-report is more sensitive to training load than common objective markers (Saw 2016). For this app's data (no reliable HRV), a short readiness questionnaire plus deviation of resting HR and sleep from the runner's own baseline is the defensible approach. Readiness should gate or shrink the stimulus, not be trusted as a precise dial.

### Cited Findings
- Saw, Main & Gastin 2016 (BJSM 50:281-91) [SR, 56 studies]: subjective and objective measures generally **did not correlate**. Subjective self-reported measures (mood, perceived stress, recovery, wellness) tracked acute and chronic training load with **greater sensitivity and consistency** than common objective measures (including resting HR and HRV, blood markers). They can be used alone or in a mixed approach — [PMC4789708](https://pmc.ncbi.nlm.nih.gov/articles/PMC4789708); [BJSM](https://bjsm.bmj.com/content/50/5/281.short)
- Vesterinen et al. 2016 (Med Sci Sports Exerc 48:1347-54) [RCT, 40 recreational runners]: the experimental group got moderate or high-intensity sessions only when morning HRV was within an individually set smallest worthwhile change. Otherwise they ran easy. The HRV group improved endurance and neuromuscular performance, while the predefined group did not. Some non-responders remained in both groups — [PubMed 26909534](https://pubmed.ncbi.nlm.nih.gov/26909534/); [JYX thesis](https://jyx.jyu.fi/bitstream/123456789/51870/1/978-951-39-6804-5_vaitos_20161118.pdf)
- Nuuttila et al. 2022 [RCT, recreational runners]: individualised training based on recovery and training status (HRV plus HR and perceived recovery, among other markers) against predefined training. Both groups improved maximal treadmill speed and 10 km time. The individualised group had more high responders (50% vs 29%) and **fewer low responders (0% vs 21%)** — [PubMed 35975912](https://pubmed.ncbi.nlm.nih.gov/35975912/)
- Granero-Gallegos et al. 2020 (IJERPH) [MA]: HRV-based training had a small positive effect on VO2max in endurance athletes (ES 0.402), moderated by level and sex. The between-group difference over control was smaller (ES diff 0.187) — [PMC7663087](https://pmc.ncbi.nlm.nih.gov/articles/PMC7663087)
- Manresa-Rocamora et al. 2021 (IJERPH 18:10299) [MA]: HRV-guided training may beat predefined training at maintaining or raising vagally mediated HRV, with a lower chance of negative responses. VO2max and performance effect sizes were not verified from the full text — [PMC8507742](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8507742/)
- 2021 meta-analysis (J Sci Med Sport, PubMed 34489178) [MA]: HRV-guided training had a **medium positive effect on submaximal physiological parameters** but only a **small, non-significant effect on performance and VO2peak**, with fewer non-responders for performance — [PubMed 34489178](https://pubmed.ncbi.nlm.nih.gov/34489178/)
- Düking et al. [SR]: predefined versus data-guided training. 5 studies, 6 interventions, 166 participants. Whether it pooled the data was unclear from the snippets — [Würzburg PDF](https://opus.bibliothek.uni-wuerzburg.de/opus4-wuerzburg/files/21789/SMS_SMS13802.pdf)
- Mann et al. 2014 name sleep and psychological stress as sources of individual differences in response, which supports using sleep in readiness — [PubMed](https://pubmed.ncbi.nlm.nih.gov/24807838/)

### Inferences
- The best-supported part of HRV-guided training is the **decision rule**, not the HRV signal itself. The rule: a hard session only if a readiness marker is within the person's normal band (smallest worthwhile change around a rolling baseline), otherwise easy. The same rule can be built from resting HR and sleep: rolling 7-day mean versus a 30-60 day baseline, flag when nightly resting HR is above baseline by more than about 1 SD (or about +5 bpm) for two nights. Note that this transfer from HRV to resting HR is an inference. No RCT of resting-HR-guided running was found.
- Given Saw 2016, the **pre-run feel rating should carry at least as much weight as the watch data**. A good design: feel is the primary nudge, and objective flags (elevated resting HR, short sleep) only ever *reduce* the step or downgrade "Faster" to a steady run. They never increase it. Both signals are noisy, and an asymmetric "only protect" rule is safer.
- Post-run RPE adds information that pace alone lacks. A hit at RPE 9-10 is a near-miss, and a hit at RPE 5-6 means there is headroom. It can be used as a graded outcome rather than binary hit/miss (see the algorithm in section 6).
- Wrist HR during runs is noisy. The ">92% HRmax" miss criterion can produce false misses from cadence lock or optical errors. It should require a sustained period (e.g. >60 s) and an artefact filter, or be used only together with high RPE.

### Gaps
- Kiviniemi 2007 (the first HRV-guided RCT, in moderately fit men; it reported larger VO2peak gains in the HRV-guided group) was not retrieved in this session. Its numbers are unverified.
- Javaloyes 2019: the retrieved papers were on trained cyclists, not runners, and no 2019 runner RCT was found. Treat any runner claim as unverified.
- No RCT was found that tests resting-HR-only or sleep-only guidance for recreational runners, or that validates "repetitions in reserve"-style reserve ratings for running.
- The exact pooled numbers in the Düking et al. review were not verified.

---

## 3. Algorithmic personalisation: Bayesian updating, bandits, staircases, target success rate

### Takeaway
The best adaptive-goal evidence in consumer physical activity comes from step-goal trials. Percentile-of-recent-history goals (Adams: 60th percentile of the last 10 days) and model-based goals (Zhou 2018 CalFit) both beat static goals, by about 750-1,130 steps/day (d about 0.74 in the pilot). Psychophysics staircases give a principled way to pick a target hit rate. Asymmetric up/down steps set the equilibrium success rate. The current app's +0.75/-1.5 rule converges to about 67% hits, below the 75-85% "optimal challenge" zone that learning theory suggests.

### Cited Findings
- Adams et al. 2013 adaptive goals pilot [RCT] (Am J Prev Med; PubMed 24349392): adaptive daily goals set at the **60th percentile of steps over the past 10 days**, combined with small financial rewards. Adaptive vs static goals: between-group difference **1,130 steps/day, Cohen's d = 0.74** — [PubMed 24349392](https://pubmed.ncbi.nlm.nih.gov/24349392/); [ASU PDF](https://keep.lib.asu.edu/system/files/c160/Adaptive_Physical_Activity_2013.pdf)
- Adams et al. 2017 (4-month factorial RCT, BMC Public Health protocol and results): the adaptive-goal group improved by **2,762 steps/day** from baseline to intervention, versus 2,016 for static goals. Difference 746 steps/day, p = .009 — [BMC Public Health](https://bmcpublichealth.biomedcentral.com/track/pdf/10.1186/s12889-017-4197-8); [PMC5372290](https://pmc.ncbi.nlm.nih.gov/articles/PMC5372290)
- Zhou et al. 2018 CalFit (JMIR mHealth uHealth 6(1):e28) [RCT, n=64, 10 weeks]:
  - Method: a per-person behavioural model, refit weekly from past steps and goals, including how hitting today's goal affects the chance of later hits. It chooses goals predicted to maximise future steps ("challenging yet attainable").
  - Steps (ITT): intervention steps fell 390/day versus 1,350/day in controls (fixed 10,000 goal). Net **+960 steps/day (95% CI 90-1,830), p = .03**. Per-protocol net +1,500.
  - Goal achievement: fell less with adaptive goals (net 0.15, p = .003).
  - Notably, adaptive participants hit only about 30-40% of goals, and controls about 19-29%. Model-optimised goals were not set at a high hit rate.
  - Caveats: small sample, 83% female, university staff.
  - Source: [PMC5806006](https://pmc.ncbi.nlm.nih.gov/articles/PMC5806006); [JMIR](https://mhealth.jmir.org/2018/1/e28/)
- HeartSteps micro-randomised trial (Klasnja et al. 2019, Ann Behav Med) [MRT, n=44, 42 days]:
  - A contextually tailored suggestion raised the 30-min step count by 14% on average (35 steps, p = .06).
  - The effect started at +66% (167 steps, p < .01) and decayed over time.
  - Walking suggestions gave +24% (p = .02), and anti-sedentary suggestions had no effect.
  - Lesson: **novelty and habituation effects decay**. Just-in-time adaptive interventions need their effects re-checked over time.
  - Source: [PubMed 30192907](https://pubmed.ncbi.nlm.nih.gov/30192907/); [PMC6401341](https://pmc.ncbi.nlm.nih.gov/articles/PMC6401341)
- Psychophysics staircases (Levitt 1971): transformed up-down rules converge on fixed points of the success curve. **1-up/2-down converges to 70.7% success, and 1-up/3-down to 79.4%**. Higher targets need more trials for the same number of reversals and stabilise more slowly — [MIT OCW lab notes reproducing Levitt's table](https://ocw.mit.edu/courses/6-551j-acoustics-of-speech-and-hearing-fall-2004/274879787d96e80fe37b5b0d28d6b872_lab_2.pdf); [Levitt 1971 PDF](https://moodle2.units.it/pluginfile.php/553227/mod_resource/content/0/Levitt_1971_SCALA.pdf); [Springer](https://link.springer.com/content/pdf/10.3758/BF03205497.pdf)
- Kaernbach 1991's weighted up-down method uses unequal step sizes up versus down (cited as a common alternative to Levitt's rules). Its target formula was not directly confirmed in retrieved sources — [Saberi 1995 PDF](https://sites.socsci.uci.edu/~saberi/saberi1995a.pdf)
- Wilson, Shenhav, Straccia & Cohen 2019 (Nat Commun) [Theory]: for gradient-descent learners on binary tasks with Gaussian noise, the optimal training error rate is **15.87% (about 85% accuracy)**, and learning speeds up exponentially at that difficulty. The authors limit the claim to simple binary tasks — it is not proven for complex skill or physical training — [PMC6831579](https://pmc.ncbi.nlm.nih.gov/articles/PMC6831579); [UArizona news](https://news.arizona.edu/news/learning-optimized-when-we-fail-15-time)

### Inferences
- **Equilibrium hit rate of a weighted up-down rule.** With step up U after a hit and step down D after a miss, the step is stable when p·U = (1−p)·D, so p* = D/(U+D). This follows from Kaernbach's weighted up-down logic, derived here rather than quoted.
  - Current app: U = 0.5-1.0, D = 1.5 gives p* = 1.5/2.0-2.5 = **60-75% hits** (about 67% at U = 0.75).
  - To aim for 80%: D = 4U (e.g. +0.25 up, −1.0 down).
  - To aim for 85%: D ≈ 5.7U (e.g. +0.2 up, −1.1 down).
- Which target to pick. Wilson's 85% is theory for learning, not exercise. The step-goal RCTs show benefits even at low hit rates (CalFit about 35%). The goal psychology in section 4 favours "challenging but achievable".
  - For a recreational runner where **adherence matters more than maximal adaptation**, a 75-85% target hit rate is a defensible design choice (Opinion/Inference).
  - Since "Faster" sessions are only part of the week, about 80% is a reasonable default.
- Because each run is a single noisy trial, simple staircases oscillate. Practical upgrades, in increasing complexity:
  - (a) Shrink the step size as reversals accumulate (as in staircases).
  - (b) Use a graded outcome (pace ratio and RPE) rather than binary.
  - (c) Bayesian: keep a per-person estimate of "today's achievable pace" with uncertainty (e.g. a Gaussian over log-pace capacity, updated with each run's observed pace and RPE). Pick the target as the quantile with an 80% chance of being achievable (target = mean capacity − 0.84 SD). Thompson sampling is equivalent in spirit: sample capacity, then set the target. This automatically gives cautious targets when uncertainty is high (new user, after a break) and bolder ones when the estimate is tight.
  - An Elo-like scheme is the same idea, with runner "rating" against session "difficulty" and expected success computed by a logistic function.
- Adams's percentile method maps directly onto running: set the "Further" distance or "Faster" pace at roughly the 60th-70th percentile of the runner's recent comparable sessions. This is transparent, hard to break, and already RCT-tested for steps.
- HeartSteps' decay suggests building in variety (alternating Faster and Further, occasional "benchmark" runs) so targets don't become wallpaper.

### Gaps
- No published RCT was found that applies bandits, Thompson sampling or staircases specifically to running pace prescription. The transfer is by analogy.
- Applying Elo to exercise prescription: no source retrieved.
- The exact Kaernbach target formula was not verified from the primary source (derived above).

---

## 4. Goal-setting, failure, self-efficacy, flexible goals: keeping the runner running

### Takeaway
Goal-setting interventions reliably increase physical activity (multi-component d ≈ 0.55; unique effect of goal setting d ≈ 0.34). Self-efficacy predicts adherence. Missed goals can lower intentions on the following days. High-low **range goals** increase re-engagement versus single-number goals, without reducing the outcome. For the app, this supports presenting a target band (e.g. "5:20-5:30/km") and framing misses neutrally.

### Cited Findings
- McEwan et al. 2016 (Health Psychol Rev 10:67-88) [MA, 45 articles, 52 interventions, n = 5,912]: multi-component goal-setting interventions increased physical activity, **d = 0.55 (95% CI 0.43-0.67)** — [Informa](https://informahealthcare.com/doi/abs/10.1080/17437199.2015.1104258)
- Epton et al. 2017 [MA]: the unique effect of goal setting across behaviours, **d = 0.34 (95% CI 0.28-0.41)** — [PubMed 29189034](https://pubmed.ncbi.nlm.nih.gov/29189034/)
- Garstang et al. 2024: a large effect of goal setting on physical activity in insufficiently active adults (g = 1.11) — reported via [search summary of meta-analysis listings](https://pmc.ncbi.nlm.nih.gov/articles/PMC7928044) (exact source not opened; treat with caution)
- Scott & Nowlis 2013 (J Consumer Research 40:444-59) [experiments]: **high-low range goals** (e.g. "lose 2-4 lb") led to more goal re-engagement than single-number goals. In a weight-loss programme, range-goal participants re-enrolled more often, with no difference in actual weight loss. The mechanism is higher perceived attainability and challenge together, giving a greater sense of accomplishment. The effect replicated for resisting tempting foods, puzzles and a shopping game — [WashU profile](https://profiles.wustl.edu/en/publications/the-effect-of-goal-specificity-on-consumer-goal-reengagement/); [WashU news](https://source.washu.edu/2013/06/why-is-it-easier-to-lose-24-pounds-rather-than-3-pounds/)
- Self-efficacy correlated with exercise adherence at r = 0.31-0.51 in older adults [Cohort] — [search result PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC4489331) (specific study not opened)
- A daily-diary study found that post-exercise evaluations of success or failure influence the next intentions and behaviour, consistent with the Model of Action Phases [Cohort] — [UVic thesis](https://dspace.library.uvic.ca/bitstreams/acd25f66-9a2e-4de9-ac00-53b9fc0c9f8e/download)
- A commentary on a meta-analysis of 89 RCTs of goal setting argues that the problem may lie less with goal difficulty than with the response to a miss (lower motivation, lower self-efficacy, frustration), and suggests open-ended goals as an alternative — [Illinois news](https://news.illinois.edu/want-to-keep-your-exercise-resolutions-new-research-offers-pointers/)
- New Year resolution study (n = 297): goal flexibility and tenacity predicted wellbeing but not exercise adherence. Intrinsic motives sustained both — [search result](https://pmc.ncbi.nlm.nih.gov/articles/PMC6874892) (not opened)
- CalFit and Adams (section 3): adaptive goals beat static goals for steps; this is the direct adaptive-versus-static adherence evidence.

### Inferences
- Present "Faster" targets as a band. Treat the slow edge as "hit" for the user message, and use the centre for the algorithm. This matches Scott & Nowlis: attainability plus challenge. The app's hit/miss thresholds already resemble a band (<=1.01 hit, >1.04 miss, in between neutral). Surface that band to the runner.
- Since misses can lower next-day intentions, the post-run message after a miss should give a reason outside the runner ("hot day / short sleep — the plan eased"), and the next target should drop enough that the next run is very likely a hit. A "recovery hit" after a miss restores self-efficacy (an inference from the self-efficacy evidence).
- Intrinsic motivation, not goal mechanics, predicted long-term adherence in the resolution study. Keep "Tune-In" optional and tied to the runner's feel, and avoid punitive streaks.

### Gaps
- Locke & Latham (2002 American Psychologist; 2019 update) are the canonical sources for "specific, difficult goals beat do-your-best" and for the inverted-U at very high difficulty. They were not retrieved in this session, so no effect sizes are given.
- No reliable source was retrieved on streaks or gamification effects on running adherence (e.g. Strava or Duolingo-style streak studies). "Höchsmann" range-goal work was not found.
- No RCT was found that compares adaptive and static *pace* targets for runners specifically.

---

## 5. Safety: how big can steps be?

### Takeaway
The best recent data (Frandsen 2025, about 5,200 runners, 588k sessions) say injury risk rises when **a single run is more than 10% longer than the longest run in the previous 30 days** (HRR 1.64 for +10-30%). Weekly ratio and ACWR were not linked to higher risk. Nielsen 2014 suggests more than 30% weekly progression over 2 weeks raises distance-related injuries in novices (not significant overall). The app's "Further" +6% step is inside the safe zone per session. The danger is stacking several +6% steps without anchoring to the 30-day longest run. Pace evidence is thin.

### Cited Findings
- Frandsen et al. 2025 (BJSM 59:1203-10) [Cohort, n = 5,205, Garmin data, 588,071 sessions, 1,820 overuse injuries]:
  - Exposure: single-session distance divided by the longest run in the preceding 30 days.
  - Reference: ratio ≤1.10. Hazard rate ratios against the reference:

    | Spike | Ratio | HRR (95% CI) |
    |---|---|---|
    | Small | >1.1-1.3 | **1.64 (1.31-2.05)** |
    | Moderate | >1.3-2.0 | 1.52 (1.16-2.00) |
    | Large | >2.0 | **2.28 (1.50-3.48)** |

  - The ACWR showed a negative dose-response (large spike 0.75). The week-to-week ratio showed no association.
  - Pace and intensity were not analysed separately.
  - Exploratory, self-reported injuries.
  - Source: [PMC12421110](https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110); [BJSM blog](https://blogs.bmj.com/bjsm/?p=11751)
- Nielsen et al. 2014 (JOSPT 44:739-47) [Cohort, n = 874 novice runners with GPS]:
  - No significant overall difference in injury between groups with <10%, 10-30% and >30% two-week progression.
  - Distance-related injuries (e.g. patellofemoral pain, IT band, medial tibial stress) were more common with >30% progression: HR 1.59 (0.96-2.66), p = .07.
  - The authors' advice: novices may be well advised to progress by less than 30% over 2 weeks.
  - Source: [AAU record](https://vbn.aau.dk/da/publications/excessive-progression-in-weekly-running-distance-and-risk-of-runn); [PMC4842282](https://pmc.ncbi.nlm.nih.gov/articles/PMC4842282)
- Run Clever RCT (Ramskov et al., summarised): progression of weekly running volume at hard intensity did not injure more recreational runners than progression of total weekly volume — [search summary](https://vbn.aau.dk/ws/files/284775170/e000333.full.pdf)

### Inferences
- "Further" rule should cap each target at **≤1.10 × the longest run in the last 30 days**, whatever the learned step. Several +6% steps can easily break this if one of them follows a short week or a break, because the reference is the 30-day maximum, not the last run.
- After a gap of more than about 2-4 weeks, the 30-day longest run drops. The cap then automatically forces a gentle restart, which is a good property.
- "Faster": there is no cohort evidence on pace-step injury risk. A 1-6% main-set pace step is modest. The main risk is accumulating intensity across many sessions. Keep Faster sessions to at most 1-2 per week, and never pair a Faster step with a Further step in the same run.
- Damsted et al. 2018 (an RCT of 4-week vs 8-week preparation for a half marathon, "ProjectRun21") was not retrieved in this session. Its findings are not reported here.

### Gaps
- Damsted 2018 findings: not verified.
- No data were found on injury risk of pace or intensity spikes for recreational runners, beyond Run Clever.

---

## 6. Practical recommendation: an algorithm a small app could use

(Synthesis and inference, built from the sources above. Not itself validated in a trial.)

### Takeaway
Use a **weighted up-down staircase with a target hit rate of about 80%**, a graded outcome from pace ratio and RPE, step sizes that shrink as the estimate stabilises, readiness that can only reduce the step, a range-goal presentation, and hard safety caps (Further ≤ 1.10 × the 30-day longest run).

### Cited Findings
- Target hit-rate equilibrium from up-down rules: [Levitt 1971 via MIT OCW](https://ocw.mit.edu/courses/6-551j-acoustics-of-speech-and-hearing-fall-2004/274879787d96e80fe37b5b0d28d6b872_lab_2.pdf); 85% optimum for learning: [Wilson 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6831579)
- Percentile anchoring: [Adams 2013](https://pubmed.ncbi.nlm.nih.gov/24349392/)
- Readiness gating within a smallest worthwhile change band: [Vesterinen 2016](https://pubmed.ncbi.nlm.nih.gov/26909534/); subjective measures are most sensitive: [Saw 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4789708)
- Range goals: [Scott & Nowlis 2013](https://profiles.wustl.edu/en/publications/the-effect-of-goal-specificity-on-consumer-goal-reengagement/)
- Single-session cap: [Frandsen 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110)

### Inferences — concrete algorithm

**"Faster" step s (in % faster than the usual pace), bounded to 1-6%:**

1. **Score each completed Faster run.** Use the main-set pace ratio r = actual/target and RPE (1-10). Outcome:
   - Hit+ (clear headroom): r ≤ 0.99 and RPE ≤ 7.
   - Hit: r ≤ 1.01.
   - Neutral: 1.01 < r ≤ 1.04.
   - Miss: r > 1.04, or not finished, or (HR > 92% max sustained for more than 60 s **and** RPE ≥ 9).
   - Do not use HR alone, because wrist HR is noisy.
2. **Weighted update for an 80% target.** Set up-step U = 0.25·k and down-step D = 1.0·k, so p* = D/(U+D) = 0.8.
   - Hit+ → +1.5U. Hit → +U. Neutral → 0. Miss → −D.
   - k starts at 2 (fast learning: +0.5 / −2.0) and halves after each reversal (direction change) down to k = 1 (+0.25 / −1.0).
   - Reset k = 2 after a break of more than 14 days.
   - (For an 85% target use D = 5.7U. The current +0.75/−1.5 targets about 67%.)
3. **Smooth against noise.** Optionally apply the update to an exponentially weighted estimate (α ≈ 0.3) rather than to s directly. Or track a Bayesian capacity estimate (mean μ, SD σ of achievable % faster) and set s = μ − 0.84σ, which gives about 80% achievable.
4. **Track the hit rate.** Keep a rolling 8-10 Faster-run hit rate. If it drifts below 65%, lower s by 1 point once. If it stays above 90% for 6 or more runs, raise U by 50% for the next 3 runs.
5. **Readiness modulation, protective only.** On the day:
   - Feel "tired" → s × 0.5, or swap to a steady run if s would be below 1%. Feel "fresh" → s + 0.5 (only if the last outcome was not a miss).
   - Objective flag: resting HR 7-day mean more than 1 SD (or about 5 bpm) above the 60-day baseline, **or** two nights of sleep at least 1 h below the personal median → s × 0.5 and show "eased: recovery signals".
   - Do not let objective "good" signals raise s.
   - Do not let readiness-adjusted runs update the learned s with full weight. Use half-weight updates so that bad days don't teach the model the runner is weaker.
6. **Present as a range.** Target band = [target pace, target pace + about 1.5%], labelled "aim for 5:20-5:28/km". Hit = within or faster than the band.
7. **Miss handling (motivation).** After a miss, the next Faster target should be one the runner is very likely to hit (the −D step does this). The message should name possible external reasons, such as heat, sleep or hills. Never show a streak loss.

**"Further" step:**

1. Base step +5-6% over the last Further distance. "Held" = no fade (second-half pace ≤ first-half + 3%) and RPE ≤ 8.
2. **Hard cap:** target ≤ 1.10 × the longest run in the last 30 days (Frandsen). If uncapped growth would exceed it, use the cap. After a break, the cap automatically restarts the runner lower.
3. Fade → repeat the same distance. Two fades in a row → −10%. Three or more Further runs held at RPE ≤ 6 → allow +8% (still under the cap).
4. Readiness "tired" or an objective flag → hold the distance (no increase) rather than add. Never apply both a Further increase and a Faster step in the same week to the same run.
5. Optionally anchor the distance to the 60th-70th percentile of recent run lengths (Adams-style) for runners with irregular histories, so one unusually long run does not inflate targets.

**Evaluation.** Log hit rate, RPE, Tune-In runs per week and dropout (weeks with no runs). In a single-user setting, A/B testing is impossible. Instead, compare 6-week blocks of the old and new rules and check that the hit rate converges to about 80% and run frequency does not fall.

### Gaps
- None of these specific parameter values (80% target, k schedule, readiness multipliers) have been trial-tested for running. They are reasoned defaults to be tuned from the runner's own logs.
