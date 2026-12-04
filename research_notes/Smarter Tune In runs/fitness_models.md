# Fitness and capacity models from everyday training data (recreational runner, consumer sensors)

Scope: which models could replace or improve the app's "usual pace" (recency-weighted mean of last 10 runs, hill- and heat-normalised) and the 5K cap (Riegel, exponent 1.06, from the best recent run), for one runner doing 3-5 runs a week. Research date: Dec 2026. About 20 searches and fetches; several primary papers (PMC, JMIR) blocked automated fetches, so some numbers come from abstracts or search summaries. Those are marked.

Evidence labels used below:
- **[Large obs]**: large observational dataset (thousands of runners)
- **[Small val]**: small validation study (n < 50)
- **[Vendor]**: company whitepaper or claim
- **[Opinion/critique]**: methodological critique or expert opinion
- **[Inference]**: my reasoning, not a sourced finding

---

## 1. Critical speed / D′ and other speed-duration models (CS, 3-parameter, Péronnet-Thibault, Riegel/power law, mean-maximal curves) from training data

### Takeaway
Critical speed (CS) estimated from the best efforts already in training logs is the best-supported way to replace a "best recent run + Riegel" cap. Two studies support it: a large Strava study (marathon predicted with ~7.7% error) and a small foot-pod study (CS from habitual training did not differ from CS from time trials or 3-minute all-out tests). D′ from training data is unreliable (CV ~15% or more, poor agreement between methods), so the app should rely on CS and treat D′ as a soft, clamped prior. Every method fails when the log has no near-maximal efforts in the 3-12 minute range, which is likely for a recreational runner who mostly runs easy.

### Cited Findings
- **Smyth & Muniz-Pumares 2020, MSSE [Large obs].** Strava logs of about 31,190 runners (Dublin, London, NYC marathons) over the 16 weeks before the race. For 400, 800, 1000, 1500, 3000 and 5000 m, they took the fastest rolling window of grade-adjusted pace (data sampled at 100 m) as Tlim. CS is the slope and D′ the intercept of distance against time, fitted on every combination of 3 or more distances (42 models). — [UH repository PDF](https://uhra.herts.ac.uk/id/eprint/8225/1/Calculation_of_Critical_Speed_from_Raw_Training.96275.pdf); [UCD news](https://www.ucd.ie/newsandopinion/news/2020/june/23/fitnesstrackerdatacouldpredictyourmarathonperformancenewucdresearch)
  - The best model (400, 800 and 5000 m) predicted marathon time with R² = 0.695 and 7.67% error. All 42 combinations worked (R² 0.67 ± 0.03, error 8.01 ± 0.51%). The worst (400/800/1000 m, all short) had R² 0.54 and 9.72% error. An error of ~8% is about 18 minutes on a 230-minute marathon. — [same PDF](https://uhra.herts.ac.uk/id/eprint/8225/1/Calculation_of_Critical_Speed_from_Raw_Training.96275.pdf)
  - Mean CS was 3.69 ± 0.57 m/s and mean D′ 136 ± 39 m. The CV% of the estimate was 0.73% for CS and 14.56% for D′. Elsewhere the authors summarise this as "~16% vs ~1%" for D′ against CS, and note that this is typical of the literature. — [same PDF](https://uhra.herts.ac.uk/id/eprint/8225/1/Calculation_of_Critical_Speed_from_Raw_Training.96275.pdf)
  - Runners finished the marathon at 84.8 ± 13.6% of CS: 93.0% of CS for 150-minute finishers and 78.9% for 360-minute finishers. The mean pace from 2 to 16 km was 87.6 ± 6.9% of CS. Runners who ran that early stretch faster than 94% of CS were more likely to slow by more than 25% late in the race; 23% of those starting above CS slowed sharply, against 17% overall. — [same PDF](https://uhra.herts.ac.uk/id/eprint/8225/1/Calculation_of_Critical_Speed_from_Raw_Training.96275.pdf)
  - Main stated limitation: training data cannot confirm that an effort was maximal, and there was no HR or RPE to check. They tried an "adjusted model": if the fastest 1 km sat inside a 5 km run whose other 4 km were not much slower, that 1 km was probably submaximal and its pace was adjusted upward. The adjusted model was complex and gave similar results, so it was left in the supplement. — [same PDF](https://uhra.herts.ac.uk/id/eprint/8225/1/Calculation_of_Critical_Speed_from_Raw_Training.96275.pdf)
- **Hunter, Ledger & Muniz-Pumares 2023, IJSPP 18(12):1449-1456 [Small val, n=23 recreational runners, Stryd foot pod, 8 weeks].** CS and CP came from the best 3-, 7- and 12-minute segments of six weeks of habitual training. These did not differ from CS/CP from time trials or 3-minute all-out tests, and habitual and time-trial CP agreed strongly (r = .916). Agreement for D′/W′ was limited. The 3-minute test was reliable for CS/CP but only moderately reliable for D′/W′. — [PubMed 37888148](https://pubmed.ncbi.nlm.nih.gov/37888148/); [Ledger MSc thesis 2022](https://uhra.herts.ac.uk/id/eprint/15745/)
  - The sources disagree on bias. The earlier conference poster on the same cohort (Muniz-Pumares et al. 2022) reported habitual-training CS 7-9% lower than 3-minute-test CS, partly blamed on self-pacing in the test. The 2023 paper reports no significant difference. — [Physoc abstract](https://www.physoc.org/?p=103384); [PubMed 37888148](https://pubmed.ncbi.nlm.nih.gov/37888148/)
- **Field CS methods, systematic review 2025 (Frontiers in Sports and Active Living).** Time trials and the 3-minute all-out test are the most-used field methods and are highly reliable under controlled conditions. — [PMC11933073](https://pmc.ncbi.nlm.nih.gov/articles/PMC11933073/)
- **Choice of model.** Patoz et al. 2021 (Frontiers in Physiology) found no basis for choosing one mathematical CS model over another and advise picking one and keeping it all season. — [Frontiers 2021 fphys.2021.613066](https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2021.613066/pdf) (via search summary)
- **Power-law and logarithmic (Péronnet-Thibault-type) models extrapolate better to long durations than asymptotic CS models.** In elite runners (Vandewalle 2018), predictions of 30-minute, 60-minute and marathon speeds from the logarithmic and power-law models were more accurate than those from asymptotic (hyperbolic/CS) models. — [PMC6192093](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6192093/)
- A 2022 study on 1-hour track running (Sport Sciences for Health) found the power law gave the most realistic 1-hour predictions among the power-law, 2-parameter hyperbolic and linear models. — [Springer s11332-022-00945-w](https://link.springer.com/article/10.1007/s11332-022-00945-w) (via search summary)
- In female runners (Int J Sports Med 2022), a nomogram was most accurate, then the power law; the linear distance-time (CS) model was least accurate. — [Thieme 10.1055/a-1821-6179](https://www.thieme-connect.com/products/ejournals/html/10.1055/a-1821-6179) (via search summary)
- **Riegel in recreational runners [Large obs, self-report].** Vickers & Vertosick 2016 (BMC Sports Sci Med Rehabil; ~2,300 runners) found Riegel reasonably calibrated up to the half-marathon. At the marathon it was at least 10 minutes too fast for half of runners. Weekly mileage plus a previous race time improved prediction modestly. — [BMC s13102-016-0052-y](https://link.springer.com/article/10.1186/s13102-016-0052-y); [FiveThirtyEight write-up](https://fivethirtyeight.com/features/tell-us-two-things-and-well-tell-you-how-fast-youd-run-a-marathon)

### Inferences
- [Inference] The app's current 5K cap (Riegel from the single best recent run) is a one-point power law. It inherits every problem of "was that run maximal?", and with a fixed exponent of 1.06 it cannot learn whether this runner is speed-biased or endurance-biased. A mean-maximal-speed (MMS) curve fitted to many points is strictly more informative.
- [Inference] Recommended implementation, cheap in JS/Kotlin:
  1. For each run, compute the best rolling grade-adjusted (and heat-adjusted) speed for durations of roughly 2, 3, 5, 7, 10, 12, 20, 30 and 45 minutes. Use durations, as Hunter 2023 did, rather than distances, because phone GPS is noisy over short spans. Store these per run.
  2. Keep a rolling MMS envelope (for example the last 6-8 weeks) of the best value at each duration.
  3. Fit CS and D′ by linear regression of distance on time over points between 3 and 15 minutes. Also fit a power law, log(speed) = a + b·log(t), over 3-60 minutes and use it for durations past ~20 minutes, since the power law extrapolates better (Vandewalle 2018).
  4. Reject points that fail a "maximality" check, along the lines of the Smyth adjusted model: the best segment must be clearly faster than the rest of that run, and post-run RPE should be at least about 7 or HR should be at least about 88% of HRmax.
- [Inference] Failure mode: if every run is easy, the MMS envelope sits at easy pace and CS collapses towards "usual pace", underestimating capacity by perhaps 10-20%. Mitigations:
  - (a) Show a confidence flag based on the age of the last hard effort.
  - (b) Use HR-based extrapolation (section 2) to estimate where the speed-HR line would reach about 90% of HRmax.
  - (c) Treat Tune-In runs themselves as calibration efforts.
  - (d) Never let a fit with fewer than 3 near-maximal points in 3-15 minutes override the existing cap.
- [Inference] Practical numbers for the Tune-In logic:
  - Sustainable time at pace v is about D′ / (v − CS) above CS.
  - Below CS, use the power law: t = (v/a)^(1/b).
  - For "how far at pace P", combine with a recreational-runner fraction of CS: ~85-88% CS sustainable for 2-4 hours per Smyth, ~93% for faster runners. This gives an upper bound on distance.
  - Clamp D′ to a plausible range (about 80-300 m) because of its poor reliability.

### Gaps
- No found study gives the minimum number of runs or weeks needed for a stable CS from training data in one person. Hunter 2023 used 6 weeks of training with foot-pod speed, which is more accurate than phone GPS.
- No accuracy figures for CS from phone GPS specifically. Smyth used Strava data, mostly from watches and phones, at 100 m resolution.
- No head-to-head of Péronnet-Thibault, CS and power law in recreational runners on training data. The Péronnet-Thibault model is mainly used for world-record curves.
- The Smyth supplementary "adjusted model" criteria were not retrieved.

---

## 2. HR-pace efficiency indices (EF, speed per beat, Polar Running Index, Firstbeat VO2max) and aerobic decoupling

### Takeaway
The HR-to-speed relationship during steady submaximal running is the main signal behind commercial "VO2max" estimates (Firstbeat/Garmin, Polar). Vendors claim about 5% MAPE. Independent checks are thinner and show large individual random error, worse in interval sessions and at the extremes of fitness. For one user, the useful signal is the trend in per-run speed at a fixed HR, estimated by regression within each run and smoothed across runs. It is not an absolute VO2max. Errors in HRmax and wrist-HR noise are the dominant error sources.

### Cited Findings
- **Firstbeat (used by Garmin) [Vendor].**
  - Analyses HR against speed at many points in a session. Error correction keeps only reliable, representative segments, excluding poor HR signal, GPS dropouts such as tunnels and bridges, and stops. — [Firstbeat fitness level page](https://www.firstbeat.com/en/science-and-physiology/fitness-level/); [Firstbeat slides](https://www.slideshare.net/MattiSalakka1/firstbeat-and-the-science-of-personalized-insight-for-everyone-dr-ilkka-korhonen-vp-of-technologies-firstbeat)
  - Claims about 95% accuracy (MAPE 5.2%) for submaximal self-paced outdoor running against a lab test, and about 5% MAPE over 2,690 runs from 79 runners. — [Firstbeat](https://www.firstbeat.com/en/consumer-feature/vo2max-fitness-level/); [search summary of Firstbeat materials](https://www.firstbeat.com/en/science-and-physiology/white-papers-and-publications/oxygen-consumption-and-maximal-oxygen-consumption-vo2max/)
  - Sensitivity to HRmax: an HRmax estimate 15 bpm too low gives about 9% VO2max error. — via search summary of the Firstbeat whitepaper; full text not retrieved
- **Parak et al. 2017, JMIR mHealth [Small val; Firstbeat co-authors].** A physiological model of wrist optical HR plus phone-GPS speed estimated VO2max from a submaximal self-paced outdoor run, and worked best for higher-intensity running. — [JMIR mHealth 2017;5(7):e97](https://mhealth.jmir.org/2017/7/e97/) (full text not retrievable; summary from search)
- **Garmin's estimate needs GPS-verified pace.** Larger errors were reported for unstructured or interval sessions (attributed to Akubat et al. 2021 in a secondary review; not verified). — search summary pointing to [PMC9286863](https://pmc.ncbi.nlm.nih.gov/articles/PMC9286863/)
- **Garmin Venu SQ [Small val, n=13].** Mean watch estimate 53 vs. lab 54.1 ml/kg/min, with larger individual errors. — [Northwest University thesis PDF](https://archives.northwestu.edu/bitstream/handle/nu/58749/Assessing%20the%20Validity%20of%20the%20Garmin%20Venu%20SQ%20for%20Estimating%20VO2max.pdf?sequence=1)
- **Apple Watch VO2max.** Overestimates in low-fitness and underestimates in high-fitness people, i.e. regression to the mean. — [PubMed 40373042](https://pubmed.ncbi.nlm.nih.gov/40373042/)
- **Polar Running Index [Vendor].** Uses HR and pace during the run plus resting and maximal HR to estimate maximal aerobic running speed on the flat, then converts it to VO2max, assuming HR and VO2 are linearly related. Polar reports r = 0.85-0.90 with treadmill VO2max (n=12). RI may be underestimated indoors with an uncalibrated foot pod (n=47). — [Polar RI whitepaper](https://polar.com/img/static/whitepapers/pdf/polar-running-index-white-paper.pdf); [Polar RI page](https://www.polar.com/en/smart-coaching/running-index)
- **Independent check of Polar V800 (resting-HR fitness test) and Garmin FR230** (Snyder et al., n=44). "Large random error"; use with caution. — [PubMed 30640299](https://pubmed.ncbi.nlm.nih.gov/30640299/)
- **Efficiency Factor and decoupling (TrainingPeaks/Friel) [Opinion/practitioner].** EF is output divided by HR (normalised graded pace / avg HR for running). Decoupling compares EF between the first and second halves of a steady effort. Under 5% decoupling suggests adequate aerobic endurance, and a rising EF over similar steady runs suggests improving fitness. — [TrainingPeaks help](https://help.trainingpeaks.com/hc/en-us/articles/204071724-Aerobic-Decoupling-and-Efficiency-Factor); [TrainingPeaks blog](https://www.trainingpeaks.com/blog/efficiency-factor-and-decoupling/)
- **Decoupling validity and durability research [Large obs].**
  - In 82,303 marathon runners, the low-decoupling group (34.5%) ran at a faster relative speed and finished faster.
  - Decoupling is confounded by cardiac drift from heat and dehydration, so it may not reflect true efficiency or VO2 change. — [Hunter et al. durability review, Sports Med 2022](https://link.springer.com/article/10.1007/s40279-022-01680-5); [Durability during a marathon (UH repository)](https://uhra.herts.ac.uk/id/eprint/26612/1/Durability_of_physiological_and_biomechanical_variables_during_a_marathon.pdf)
- **Free-living fitness estimation.** A 2026 JMIR mHealth systematic review (Dosis et al.) surveys cardiorespiratory fitness models built on unsupervised wearable data. — [JMIR mHealth 2026 e69996](https://mhealth.jmir.org/2026/1/e69996/PDF) (not read in full)
- A 2025 preprint (Gahtan et al., ICMI) pairs a neural Kalman filter with a heart-rate ODE and reports 2.81 bpm MAE for 1-second HR prediction while running. It is a preprint, research-grade and not needed here. — [ISTA PDF](https://research-explorer.ista.ac.at/download/20707/20713/2025_ICMI_Gahtan.pdf); [arXiv 2505.00101](https://arxiv.org/html/2505.00101v1)

### Inferences
- [Inference] Robust single-user implementation, a "speed at reference HR" index:
  1. Per run, drop the first 8-10 minutes because of HR lag and drift onset. Drop stops, GPS jumps, and samples with grade over about 8%.
  2. Use grade-adjusted speed and lag HR by about 20-30 seconds relative to speed.
  3. Fit a robust linear regression (Huber or Theil-Sen) of HR on speed. A regression slope from many samples averages down random wrist-HR error far better than run-average EF does; an artefact such as cadence lock-on affects mean HR directly.
  4. Report the predicted speed at a fixed HR (for example 75% of HR reserve) and the run's R². Drop runs with R² below about 0.3 or a speed range too narrow to define a slope. If the slope is undefined, fall back to speed/HR at a fixed intensity band.
  5. Smooth across runs with a 1-D Kalman filter or EWMA (time constant about 2-3 weeks). Inflate the measurement variance in heat (temperature or dew point above about 18°C), when sleep was poor or resting HR is high, and for runs tagged "tired".
- [Inference] Cadence lock-on, where the optical HR sensor locks onto step frequency, is the classic wrist-HR failure while running. Flag samples where HR is within ±3 bpm of the cadence in steps per minute.
- [Inference] Do not show "VO2max". Use the trend only to:
  - (a) scale "usual pace" when there is no recent hard effort, for example usual pace × (current speed-at-ref-HR ÷ value at the last CS fit);
  - (b) gate the Tune-In: if speed-at-ref-HR is more than about 3% below its 4-week trend, or resting HR is up, choose the "further" variant or hold.
- [Inference] Decoupling (Pa:HR) is valid only for steady runs longer than about 45-60 minutes in mild weather. For a 3-5 runs/week recreational runner it is mostly useful for checking "further at pace P" Tune-In runs after the fact. A second-half drift under about 5% suggests the runner can extend; over about 10% suggests the distance was near the limit.

### Gaps
- No independent peer-reviewed validation found of EF or decoupling as fitness trackers with wrist HR.
- No study found that quantifies how about 6-8% wrist-HR error propagates into EF or regression-based indices. The 6-8% figure comes from the brief, not from a source found here.
- Firstbeat's whitepaper full text (segment rules, HRmax handling) was not retrieved.
- Akubat 2021 not verified directly.

---

## 3. Fitness-fatigue (Banister), TRIMP/sRPE acute-chronic models, ACWR critiques

### Takeaway
The Banister impulse-response model fits past performance well but predicts poorly for individuals. Its five parameters are ill-conditioned and usually need regular maximal tests to calibrate, and only Bayesian or regularised fits with strong priors look workable. The ACWR has been heavily discredited as an injury predictor (mathematical coupling, ratio artefacts, c-statistic ~0.57). For a small app, a load model should be descriptive and conservative (CTL/ATL-like EWMAs as context and guard-rails), not a performance predictor.

### Cited Findings
- **Banister/Morton 1990 [classic].** Fitness and fatigue impulse responses combined in a linear difference equation. Predicted performance correlated with observed performance, which the authors took as validation. — [PubMed 2246166](https://pubmed.ncbi.nlm.nih.gov/2246166/)
- **Wallace et al. 2014, EJAP [Small val, n=7 runners, 15 weeks].** Moderate correlations between modelled and actual fitness (submaximal HR), and moderate to large correlations for fatigue (HRV). — [Springer s00421-013-2745-1](https://link.springer.com/article/10.1007/s00421-013-2745-1)
- **Hellard et al. 2006 (elite swimmers, n=9).** Good fit (R² ~0.79), but the study analysed parameter ill-conditioning with bootstrap confidence intervals and correlations between parameter estimates. A good R² does not guarantee prediction. — [PMC/PubMed 16608765](https://pmc.ncbi.nlm.nih.gov/articles/pmid/16608765)
- **Peng et al. 2024 (national-class middle-distance runner).** Five parameters are "often poorly estimated" and usually fitted to maximal-test data. Bayesian inference gave more precise and plausible estimates than nonlinear least squares. A 2025 arXiv review also points to Bayesian methods as the way forward and says these models are not yet a practical prediction tool. — [IDEAS/RePEc (IJPAS 2024)](https://ideas.repec.org/a/taf/rpanxx/v24y2024i1p74-89.html); [arXiv 2505.20859](https://arxiv.org/pdf/2505.20859)
- **ACWR critiques [Opinion/critique + reanalysis].**
  - Impellizzeri et al. 2021 (Sports Med) divided acute load by fixed or random "chronic" values and got similar odds ratios. Neither ACWR nor acute load alone beat an intercept-only model (c-statistic 0.574/0.544 vs 0.5), even in the training sample. — [Impellizzeri 2021 PDF](https://iris.univr.it/retrieve/e34cfb98-e922-4c2f-aab5-18583ab7e31b/Impellizzeri_What%20Role%20Do%20Chronic%20Workloads%20Play_SportMed_2021.pdf)
  - Lolli et al. (BJSM 2019): mathematical coupling (acute load is part of chronic load) causes spurious correlation. — [BJSM 53/15/921](https://bjsm.bmj.com/content/53/15/921.abstract)
  - Impellizzeri et al. 2020 (IJSPP): the ratio adds noise and creates statistical artefacts; Sports Med 2020 viewpoint: it lacks a causal framework. — [PMC7534938](https://pmc.ncbi.nlm.nih.gov/articles/PMC7534938); [UTS](https://opus.lib.uts.edu.au/handle/10453/145169)
- **Wang et al. 2020.** Recommend excluding acute load from chronic load (uncoupled), modelling continuous ratios rather than bins, and larger samples. EWMA has an initial-value problem. — [PMC7485291 / search summary](https://pmc.ncbi.nlm.nih.gov/articles/PMC7485291)
  - Coupled and uncoupled ACWR correlate almost perfectly (R² 0.99 in cricket), so uncoupling does not fix much. — [PubMed 31291651](https://pubmed.ncbi.nlm.nih.gov/31291651/)
  - EWMA (Williams et al. 2017 / Murray et al. 2017) and REDI (Moussa 2019) have been proposed as alternatives. — [BJSM 51/7/621](https://bjsm.bmj.com/content/51/7/621.2.full.pdf); [Frontiers Public Health 2024](https://www.frontiersin.org/journals/public-health/articles/10.3389/fpubh.2024.1409198/epub)
- **"A Cherry, Ripe for Picking" (Impellizzeri et al. 2021):** systematic critique of the ACWR-health-problem literature. — [PubMed 33472501](https://pubmed.ncbi.nlm.nih.gov/33472501/)

### Inferences
- [Inference] With 3-5 runs a week and no regular maximal tests, a full Banister fit for one user is not identifiable. Fixed literature-typical time constants (fitness ~42 days, fatigue ~7 days, the CTL/ATL convention) are usable as descriptive smoothers. Treat TSB-like "form" as a soft modifier, for example a small Tune-In aggressiveness adjustment, not a capacity prediction.
- [Inference] For a "today" readiness modifier, combine signals that need no fitted model: pre-run feel, resting HR vs its 2-week baseline, sleep, and the last 7 days' load vs the last 4 weeks (shown as context, not as an ACWR threshold). Avoid the 0.8-1.3 "sweet spot" claims; the critiques above undermine them.
- [Inference] If the app later wants performance modelling, fit a Bayesian Banister with tight priors on time constants. Use CS estimates (section 1) as the "performance" observations rather than races.

### Gaps
- No individual-level cross-validated prediction accuracy (for example out-of-sample error in seconds) was found for Banister in recreational runners.
- No direct evidence on what replaces ACWR for injury prediction; the critics mostly recommend not using single ratios at all.

---

## 4. Load metrics without power (rTSS, TRIMP variants, sRPE, distance/time)

### Takeaway
Little new evidence was retrieved in this pass. TRIMP-type and sRPE metrics are the standard inputs to impulse-response models, but their validity limits ("serious limitations of TRIMP") are flagged in recent reviews. For this app, sRPE × duration (RPE is already collected) plus a pace-based load (rTSS-like, from CS) are the practical options.

### Cited Findings
- **TRIMP.** Some impulse-response studies report satisfactory performance prediction with TRIMP, but "serious limitations of TRIMP remain". — [arXiv 2505.20859](https://arxiv.org/html/2505.20859v1) (via search summary)
- **Strava "Relative Effort"** (an HR-zone based load metric that replaced Suffer Score) is described on the Strava engineering blog. — [Strava engineering archive](https://medium.com/strava-engineering/archive)

### Inferences
- [Inference] Concrete options, in order of robustness for this user:
  1. **sRPE load** = session RPE (CR-10) × minutes. Needs no sensors and is robust to wrist-HR noise. It is the standard team-sport load measure (Foster), but no source was retrieved here.
  2. **Pace-based rTSS-like load** = hours × IF² × 100, where IF = normalised grade/heat-adjusted speed ÷ CS (or threshold speed). It ties load to the section 1 capacity model.
  3. **Banister TRIMP** = minutes × ΔHR_ratio × 0.64·e^(1.92·ΔHR_ratio) (male constants). It is sensitive to wrist-HR error, so use it as a fallback only.
- [Inference] Distance and time alone are fine for a recreational runner's chronic-load context (for example "longest run in 4 weeks" for the "further" variant). A ~10-30% extension above the recent longest run is the usual coaching heuristic, but no source was found.

### Gaps
- No primary sources retrieved for rTSS (TrainingPeaks), Foster sRPE validation, or the Edwards/Lucia TRIMP variants. Their definitions above are from background knowledge and need verification.
- No study comparing these load metrics' predictive value for individual recreational runners was retrieved.

---

## 5. Heat, hill, wind and surface normalisation

### Takeaway
For hills, Strava's 2017 GAP is fitted to heart rate from about 6 million runs. It adjusts downhills much less than Minetti's energy-cost curve: the biggest benefit is at about −9% grade instead of −18%. That suits an effort model and argues for moving away from raw Minetti on descents. For heat, population data show about 0.3-0.4% slowdown per °C WBGT outside an optimum of about 7.5-15°C WBGT (Mantzios 2022). Marathon slowdowns run from 1.7% to 4.5% across WBGT quartiles (Ely 2007). Slower runners are generally reported to be hit harder, though one NYC analysis found the opposite. No good evidence was retrieved for wind or surface.

### Cited Findings
- **Strava GAP 2017 [Large obs, vendor engineering blog].** Rebuilt around HR rather than metabolic cost, using about 6 million runs from 240,000 athletes with elevation change and HR, with noisy 60-second windows filtered. The minimum adjustment (largest benefit) moved from −18% grade (Minetti-based) to −9%. The authors say it reflects perceived effort rather than energy expenditure. — [Strava engineering, "An Improved GAP Model"](https://medium.com/strava-engineering/an-improved-gap-model-8b07ae8886c3)
  - An earlier 2013 update made GAP depend on actual pace. — [Strava "Improving GAP"](https://medium.com/strava-engineering/improving-grade-adjusted-pace-b9a2a332a5dc)
  - Reverse-engineered curve: original model based on Minetti 2002. — [Schroeder 2023](https://aaron-schroeder.github.io/reverse-engineering/grade-adjusted-pace.html)
  - Patent on the method (windows selected by HR percentile). — [US11623121](https://patents.google.com/patent/US11623121)
- **Ely et al. 2007, MSSE [Large obs, race results].** Top male marathoners were 1.7 ± 1.5%, 2.5 ± 2.1%, 3.3 ± 2.0% and 4.5 ± 2.3% slower than course records across WBGT quartiles of about 5-25°C. Slowdown grew more steeply for slower runners: 3-hour marathoners lost more than 30 s/mile at WBGT 69-77°F (secondary source). — [SDSU coachsci summary](https://coachsci.sdsu.edu:443/csa/vol145/ely.htm); [UMN experts](https://experts.umn.edu/en/publications/impact-of-weather-on-marathon-running-performance/)
  - A flat per-degree adjustment is criticised for giving the same seconds of slowdown at marathon pace and at 1500 m pace. — [Outside](https://www.outsideonline.com/health/running/racing/race-strategy/how-much-does-heat-slow-your-race-pace/?scope=anon)
- **El Helou et al. 2012, PLoS One (60 marathons).** Quadratic relation between air temperature and performance, with optimal temperature depending on performance level. Dew point, humidity and pressure were also modelled. — [PubMed 22649525](https://pubmed.ncbi.nlm.nih.gov/22649525/); [PMC3359364](https://pmc.ncbi.nlm.nih.gov/articles/PMC3359364)
- **Mantzios et al. 2022, MSSE [Large obs, 1,258 races].** Peak performance is most likely at 7.5-15°C WBGT (10-17.5°C air). Performance falls by 0.3-0.4% per °C WBGT outside that range. Data pooled across marathon, racewalk and steeplechase. — [PMC8677617 / search summary](https://pmc.ncbi.nlm.nih.gov/articles/PMC8677617)
- **Ability effect is contested.** Several studies (Ely 2007/2008, Vihma 2010) find slower runners slow more in heat. A NYC Marathon analysis found the fastest runners declined more. — search summary of [PMC8677617](https://pmc.ncbi.nlm.nih.gov/articles/PMC8677617) and related

### Inferences
- [Inference] **Hills.** For a capacity model fed by HR-anchored effort, replace the pure Minetti cost-ratio on descents with a Strava-2017-like curve, which can be digitised from Schroeder's reverse-engineering. Keep Minetti for uphill if wanted; the two are similar there.
  - Smooth elevation before computing grade (phone GPS altitude is noisy; for example, compute grade over at least 50-100 m windows or use DEM-corrected elevation).
  - Exclude grades above ±15% from CS/MMS calculations.
- [Inference] **Heat.** Use WBGT, or an approximation from temperature, humidity and sun, rather than air temperature alone. Apply about 0.3-0.4%/°C above about 15°C WBGT, with a steeper multiplier for longer durations and slower runners.
  - Better still, learn a personal heat coefficient: regress the per-run residual of speed-at-ref-HR on WBGT over the past 120 days. With 3-5 runs a week across seasons this is identifiable.
- [Inference] **Wind and surface.** No retrieved evidence. Pugh's classic treadmill/wind-tunnel work suggests head-wind costs are small below about 5 m/s for recreational speeds. Flag windy or trail runs for exclusion from MMS/CS rather than trying to correct them.

### Gaps
- Strava's exact current GAP formula is not published (only charts and a patent).
- No validated heat model for training runs of 20-60 minutes (most data are from marathons).
- No sources retrieved on wind or surface (trail, sand, snow) adjustments with effect sizes.

---

## 6. Practical recommendation: "what pace can this person sustain for X minutes today, and how far at pace P"

### Takeaway
A layered model is best supported and implementable on device:
- **(1) Capacity:** a CS + power-law fit to a rolling mean-maximal-speed envelope of grade- and heat-adjusted best efforts (6-8 weeks), with maximality checks. This replaces the Riegel single-run cap.
- **(2) Trend and fill-in:** a Kalman/EWMA-smoothed "speed at reference HR" from within-run HR-speed regressions. It keeps capacity current when no hard efforts exist and detects fitness drift.
- **(3) Today:** a small readiness modifier (±2-4%) from pre-run feel, resting HR vs baseline, sleep and short-term load. It is descriptive only, with no ACWR thresholds.
- **(4) Environment:** grade and heat normalisation, with a Strava-style descent curve and a WBGT-based heat adjustment, ideally with a personal coefficient.

### Cited Findings
- CS from raw training data predicts endurance performance (R² ~0.7, ~8% marathon error) and gives pacing anchors: recreational marathons at about 85% of CS; going out above about 94% of CS raises the risk of blowing up. — [Smyth & Muniz-Pumares 2020](https://uhra.herts.ac.uk/id/eprint/8225/1/Calculation_of_Critical_Speed_from_Raw_Training.96275.pdf)
- CS from the best 3-, 7- and 12-minute segments of 6 weeks of habitual training matches CS from formal tests; D′ does not. — [Hunter et al. 2023](https://pubmed.ncbi.nlm.nih.gov/37888148/)
- The power law extrapolates better than CS to 30-60+ minutes. — [Vandewalle 2018](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6192093/)
- HR-speed based VO2max (Firstbeat) is about 5% MAPE by vendor claim, with large individual error in independent tests. — [Firstbeat](https://www.firstbeat.com/en/consumer-feature/vo2max-fitness-level/); [Snyder et al.](https://pubmed.ncbi.nlm.nih.gov/30640299/)
- ACWR-type ratios have negligible predictive value (c ≈ 0.57). — [Impellizzeri 2021](https://iris.univr.it/retrieve/e34cfb98-e922-4c2f-aab5-18583ab7e31b/Impellizzeri_What%20Role%20Do%20Chronic%20Workloads%20Play_SportMed_2021.pdf)

### Inferences
- [Inference] **Answering "pace sustainable for X minutes today":**
  - v(X) = PowerLaw(X) for X ≥ ~15 min, or CS + D′/X for 3-15 min. Then × readiness modifier × environment factor for today's forecast (heat, planned route grade).
  - A "Tune-In quicker" target ≈ usual-pace speed + a small step (for example +2-4%), capped at v(planned duration) × 0.95. That is safely below estimated max for the duration, rather than capped at a 5K pace that may be far faster than sustainable for a 40-minute run.
- [Inference] **Answering "how far at pace P":**
  - If P > CS: t_lim ≈ D′/(P − CS). D′ is unreliable, so use a conservative D′ (for example the 25th percentile of recent fits, or 100-150 m).
  - If P < CS: t_lim from the power law inverse. Cap by a durability factor based on the runner's recent longest run, for example ≤ 1.1-1.3 × the longest run at that pace in the last 4-6 weeks.
  - "Tune-In further" = min(that cap, recent longest × ~1.1-1.2).
- [Inference] **Keeping "usual pace" but improving it:** define it as the Kalman-smoothed speed at a reference HR, or as the median GAP+heat-adjusted speed of easy runs (RPE ≤ 4), expressed as a % of CS. Recreational easy pace is usually far below CS, but no source was retrieved for the exact fraction. Expressing it as % CS makes the "just outside comfort" step physiologically meaningful (for example easy at 70-78% CS → Tune-In at 80-85% CS).
- [Inference] **Data sufficiency rules:**
  - CS needs at least 3 qualifying best efforts within 3-15 minutes in the window, with at least a 2:1 ratio between the longest and shortest durations.
  - Below that, fall back to the HR-anchored trend × last valid CS, or to the current recency-weighted mean.
  - Show the confidence state in the UI.
- [Inference] **On-device cost.** All of this is O(n) per run (rolling windows, small least-squares, scalar Kalman), trivial in JS or Kotlin. No server or ML needed.

### Gaps
- No study validates a combined layered system like this for individual recreational runners. The design is an extrapolation from the cited components.
- No empirical evidence found on the right "step" size for comfort-zone-edge sessions (for example +3% pace vs +10% distance).
- Accuracy of any of this with phone GPS plus a cheap wrist HR (rather than a foot pod or chest strap) is unquantified in the sources found.
