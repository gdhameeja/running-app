# Live in-run adaptation of pace targets and coaching (phone GPS + cheap wrist HR)

Scope: a recreational runner's Android foreground service that runs guided segments (settle/cruise/push/float/recover) with target paces, a live pace coach (judges segments of 45 s or more, "a bit slow/fast" cues, eases remaining targets 4% after two missed parts, at most twice), and pre-run hill (Minetti) and heat adjustments. Research run: 2026-12-04, with about 18 search and fetch calls. Several key full texts were blocked (PMC reCAPTCHA, RMIT 403, paywalls), so some findings rest on abstracts or search snippets. This is marked where it applies.

Evidence-strength key: **[Strong]** = several validation studies or a meta-analysis; **[Moderate]** = one decent peer-reviewed study; **[Weak]** = small or indirect study, or a snippet only; **[Vendor]** = a company's own claim; **[Inference]** = my reasoning, not a sourced fact.

---

## 1. Phone GPS pace: accuracy, latency, smoothing, window length

### Takeaway
GNSS distance error over a whole run is small on open ground (roughly 1-3% on a track) but grows to about 4-9% MAPE among buildings and trees, with distance mostly *under*-estimated there. Error is higher when running than when walking or cycling. Instant pace is unreliable for judgements to ±2-3%. A judgement at that level needs an averaging window of several hundred metres or about 1-2 minutes, and urban and forest error can still be larger than ±3%.

### Cited Findings
- Gilgen-Ammann et al. 2020 (JMIR mHealth uHealth) tested 8 GNSS sport watches in urban, forest and track settings. Mean absolute percentage error (MAPE) across all speeds by setting: urban 3.9-8.9%, forest 3.5-8.5%, track 0.9-4.1%. For example, Apple Watch S4 was 5.1/6.9/4.1, Garmin FR935 8.9/6.0/1.3, Polar V800 3.9/3.5/2.3. **[Strong for watches; phones not tested]** — [Gilgen-Ammann 2020, PMC7381051](https://pmc.ncbi.nlm.nih.gov/articles/PMC7381051); [PubMed 32396865](https://pubmed.ncbi.nlm.nih.gov/32396865/)
- The same study found that urban and forest areas give larger errors and generally *underestimate* distance, which it puts down to signals reflecting off buildings and dense vegetation. On the track most devices overestimated, and 7 of the 8 watches were within 5% on 83-100% of laps. Running produced significantly higher error than walking or cycling for most devices. — [Gilgen-Ammann 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7381051)
- Pobiruchin et al. 2017 (JMIR mHealth uHealth 5(2):e24) was a field study at a German "Sport for All" road race (898 pre-race and 262 post-race surveys) on a certified course. It found that both sport watches and mobile phones recorded course distance accurately. The exact error figures could not be retrieved (full text blocked). **[Moderate, self-reported device readings]** — [Pobiruchin 2017, JMIR](https://mhealth.jmir.org/2017/2/e24/); [PMC5350460](https://pmc.ncbi.nlm.nih.gov/articles/PMC5350460)
- Gløersen et al. 2018 (Frontiers in Physiology) tested three sports-market GNSS receivers, mainly in cross-country skiing, not phones. Its 10 Hz standalone receivers performed substantially better than wrist-worn devices. Its results do not transfer directly to running with a phone. — [Gløersen 2018, Frontiers](https://www.frontiersin.org/articles/10.3389/fphys.2018.01425/pdf); [PMC6189485](https://pmc.ncbi.nlm.nih.gov/articles/PMC6189485)
- Gordon, Bruce and Benson (RMIT) tested a smartphone GPS app against a sport-specific GPS device for speed and distance. The title says "physical activity intensity can be accurately monitored by smartphone GPS app", but the full results were blocked (403). **[Weak, title only]** — [RMIT repository](https://research-repository.rmit.edu.au/articles/journal_contribution/Physical_activity_intensity_can_be_accurately_monitored_by_smartphone_global_positioning_system_app_/27485379)
- A study of smartphone apps on 4 phone models against differential GNSS exists for alpine skiing, not running. — [PMC12349078](https://pmc.ncbi.nlm.nih.gov/articles/PMC12349078/)
- A 2025 study compared daily-life walking speed from smartphone GPS with an ankle accelerometer, so phone GPS speed is being validated in free-living use. Details were not retrieved. — [PMC12361537](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12361537/)

### Inferences
- **[Inference]** Rough window maths: phone position error is commonly several metres in the open and worse in urban canyons (the urban and forest MAPE above suggests this). A random end-point error of about 5 m on each end of a window gives roughly ±7 m of distance error. For ±2.5% on distance that means a window of at least about 280 m. At 6:00/km that is about 100 s; at 5:00/km about 85 s. So a 45 s segment (about 130-150 m) cannot be judged to ±2-3% from GPS alone. Within that window, ±5-8% is realistic. Biased error (urban and tree under-reading, corner-cutting) does not average out. That is why Gilgen-Ammann's urban and forest MAPE of 4-9% is larger than the ±2-3% the coach wants to judge.
- **[Inference]** Recommended judgement method: judge a segment on *distance covered over the segment's elapsed time* (integrated path length of filtered fixes), not on the average of instant pace samples. Ignore the first 15-20 s of each segment, because both the runner and the filter are still changing speed. Use a tolerance band that scales with the fix's reported accuracy (Android `Location.getAccuracy()` / `getSpeedAccuracyMetersPerSecond()`). For example, apply ±3% only when accuracy is ≤5 m, widen to ±6-8% when it is 10-20 m, and do not judge at all when accuracy is worse than about 25 m or fixes are missing.
- **[Inference]** Smoothing: a constant-velocity Kalman filter on position, or a fused GNSS-Doppler speed (`Location.getSpeed()` uses Doppler on most chipsets and is generally less noisy than position differences), followed by a distance-window or time-window average of about 30 s for display. Use a longer window, of about 200-400 m, for judging. Cadence from the step counter can act as a sanity check: if cadence is steady and GPS pace jumps more than 10% in a few seconds, the GPS is likely wrong.
- **[Inference]** Cues in the first 30-60 s after a pace change will often be wrong because of filter lag. A coach that cues on these will nag.

### Gaps
- I found no peer-reviewed 2020s study that directly measures *smartphone* (not watch) instant or 30 s pace accuracy while running in cities or under trees. Most evidence is about watches or total distance. The specific numbers I wanted (dual-frequency L1/L5 phones, Android GNSS raw measurements) are not covered here.
- No source gave the exact window length needed for ±2-3% pace. The maths above is my estimate.
- The full error figures from Pobiruchin 2017 and the RMIT phone study could not be retrieved.

---

## 2. Wrist optical HR: accuracy, interval behaviour, lag, when to trust it

### Takeaway
Wrist PPG averages close to a chest strap during steady running (mean bias about ±3%). However, the limits of agreement for individual readings are wide (about ±20-40 bpm in some devices). Error is concentrated at exercise onset, during ramps, intervals and sprints, and above about 150 bpm. Physiological HR also lags pace changes and drifts upward over time. Add Health Connect delivery latency (about 1-minute samples at best for some watches, or no live data at all), and wrist HR is only fit for **slow, steady-state, advisory** decisions such as drift over 10+ minutes of steady running or post-run analysis. It should not judge 45 s to 3 min segments.

### Cited Findings
- A 2024 umbrella review (systematic review of systematic reviews, Sports Medicine) found wearable HR mean bias of about ±3%, with results varying by method, device and outcome. **[Strong]** — [Sports Medicine 2024, s40279-024-02077-2](https://link.springer.com/article/10.1007/s40279-024-02077-2)
- A Bland-Altman meta-analysis of Fitbits (2022) found HR population limits of agreement of −23.99 to +18.01 bpm after removing high risk-of-bias studies. Agreement varied by activity type, age and model. **[Strong for Fitbit]** — [PMC9047731 / related meta-analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC9047731)
- The Fitbit Charge 3 underestimated HR by 7 bpm against a Polar H10 across running, cycling and sprints, with LoA −46 to +33 bpm. It performed well only at rest and in non-sprint treadmill work (2021). **[Moderate]** — [PMC8088863](https://pmc.ncbi.nlm.nih.gov/articles/PMC8088863)
- A 2023 study (Bioengineering) of 4 wrist devices (Fitbit Charge, Apple Watch, TomTom Runner Cardio, Samsung Gear) found that accuracy is compromised in non-steady exercise such as HIIT, especially above 150 bpm. **[Moderate]** — [PubMed 36829748](https://pubmed.ncbi.nlm.nih.gov/36829748/); [PMC9952291](https://pmc.ncbi.nlm.nih.gov/articles/PMC9952291)
- Agreement during running is generally higher on a treadmill. During variable-intensity *trail* running, all PPG devices showed poor HR agreement. A Fitbit Charge 4 had a running bias of 0.1 bpm (MAPE 1.2%) in ecological conditions. Device-to-device spread is large. — [search summary of PMC11735015 / PMC11560992 / PMC8273688](https://pmc.ncbi.nlm.nih.gov/articles/PMC11735015)
- A 2026 Applied Sciences study compared 16 PPG monitors with a Polar H9 in endurance athletes during incremental tests and HIIT. It concluded that exercise data from running training and competitions "should be interpreted with caution". **[Moderate]** — [Applied Sciences 16:126](https://mdpi-res.com/d_attachment/applsci/applsci-16-00126/article_deploy/applsci-16-00126.pdf)
- Horton et al. (Polar M600 vs ECG) note reports of inaccurate wrist HR at exercise onset, at high intensity, during intervals and when speed changes. Accuracy rose within a transition to a maximum of 98.5% in cycling intervals, so the error is concentrated in the changing phase. — [Polar M600 vs ECG](https://www.researchgate.net/profile/Tak-Fung/publication/318765970_Comparison_of_Polar_M600_Optical_Heart_Rate_and_ECG_Heart_Rate_during_Exercise/links/5e134e224585159aa4b4e651/Comparison-of-Polar-M600-Optical-Heart-Rate-and-ECG-Heart-Rate-during-Exercise.pdf)
- A Garmin Forerunner 45 study against a Polar H10 found significant PPG/ECG differences during dynamic intensity changes, with ECG reading higher than PPG during the first ramp-up. This means wrist HR *under-reads and lags* when intensity rises. **[Moderate]** — [Frontiers Digital Health 2025](https://www.frontiersin.org/articles/10.3389/fdgth.2025.1553565/full)
- Sources of PPG inaccuracy include motion artefact and perfusion. Studies of sources of error in wearable optical HR sensors find error highest during activity. — [Bent et al. 2020, PMC7010823](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7010823/)
- Physiological HR kinetics: phase I (cardiodynamic) lasts about 15 s, followed by a slower phase II. The two are often combined into a "mean response time". There is also a *slow component* of HR at constant load. Teso, Colosio and Pogliaghi (MSSE 2022) measured HR slow components of 0.11 bpm/min at 40% V̇O2max and 0.70 bpm/min at 80%, or 0.22/0.49/0.80 %/min in the moderate/heavy/severe domains. Workload falls about 14% over 17 min if HR is held constant. The authors say HR "target values should be adjusted over time". This was a small sample (18 postmenopausal women). — [Teso et al. 2022, PMC8920010](https://pmc.ncbi.nlm.nih.gov/articles/PMC8920010); [HR kinetics, PMC search results](https://pmc.ncbi.nlm.nih.gov/articles/PMC3880282/figure/pone-0084208-g003)
- Cardiovascular drift is the progressive rise in HR and fall in stroke volume from about 10 min into prolonged moderate exercise (Coyle and González-Alonso 2001, Exerc Sport Sci Rev 29:88-92). It is greater in heat. One running study saw no drift over 30 min at 70% of peak speed at 15 °C. Polar's consumer guide gives about 12 bpm over a session (informal). **[Moderate mechanism; magnitude weak]** — [Wikipedia: Cardiovascular drift (refs Coyle 2001)](https://wikipedia.com/wiki/Cardiovascular_drift); [UGA thesis](https://openscholar.uga.edu/record/18030); [Polar guide, vendor](https://www.polar.com/en/guide/cardiac-drift-effect-on-training)
- Health Connect delivery: developer reports describe a Fitbit Sense 2 writing HR to Health Connect about every minute. A Galaxy Watch user found only *exercise* HR (not resting or manual HR) showing in Health Connect. Health Connect reads were historically limited to the foreground or a foreground service, with background reads announced at I/O 2024. Live exercise HR on Wear OS comes from **Health Services** (on the watch), not Health Connect. Health Services was adding "debounced goals" that alert only after a metric stays past a threshold for a set time. **[Weak, forum and vendor]** — [Samsung dev forum](https://forum.developer.samsung.com/t/heart-rate-sync-with-google-health-connect/24632); [Android Developers Blog, I/O 2024](https://android-developers.googleblog.com/2024/05/the-latest-updates-from-android-health-io-2024.html)

### Inferences
- **[Inference]** The app's HR path is phone → Health Connect → a watch that batch-syncs. The delay is minutes, not seconds, and the HR the coach sees may describe the *previous* segment. Do not use it to judge segment adherence or to cap pace inside short segments. Treat its absence as normal.
- **[Inference]** Safe uses, in order of safety:
  1. Post-run analysis, such as aerobic decoupling (pace:HR ratio, first half against second half of steady running) to feed the next plan.
  2. An in-run *advisory* drift check on steady segments of 8 min or more, using HR timestamps from the data itself (not arrival time). Look for a sustained rise of more than about 8-10% at equal or slower pace after the first 10 min, that holds for 3 or more minutes of samples. This should at most soften the *later* cruise targets or prompt a voice RPE check. It should never be the only reason to end a run.
  3. A safety ceiling: if HR is above about 95% of the user's max for more than 60 s of sample time and the data is fresh, say once "ease off".
- **[Inference]** Ignore HR during and for about 60-90 s after any pace change: physiological lag plus PPG under-reading on ramps plus delivery latency. Watch for "cadence lock" (PPG reports the step frequency, about 160-180, as HR). If HR stays within about ±3 of the step-counter cadence, flag the HR as suspect.
- **[Inference]** If the user has a Wear OS watch, a small Wear OS companion app using Health Services could provide near-live HR (about 1 s), which is a different reliability class. That would be a separate future feature.

### Gaps
- I found no study giving wrist-PPG onset lag in seconds against ECG during running.
- I found no 2022-2025 meta-analysis pooling *running-specific* LoA. Gillinov 2017, Pasadyn 2019, Navalta 2020 and Merrigan were not retrieved in this pass, nor was a Düking review. Skin-tone effects were not covered in detail.
- I found no published measurement of Health Connect end-to-end latency for cheap third-party (non-Wear OS) watches. The "minutes" in the brief is plausible but not sourced.

---

## 3. Live adaptation strategies (HR cap, drift, live grade and heat, fatigue, RPE) and evidence on real-time feedback

### Takeaway
Commercial "adaptive" pacing is mostly **pre-planned and static**. Garmin PacePro fixes split targets from course gradient before the run and only updates ahead/behind live. Live "equal effort" uses a grade-adjusted pace (GAP) display. HR-guided prescriptions must account for drift. Experimental evidence that periodic pace feedback changes what recreational runners do is weak to null. So live adaptation should be conservative, trend-based and rare.

### Cited Findings
- Garmin PacePro **[Vendor plus third-party]**: it builds per-split targets from the course's average gradient per split and a goal time. A slider sets even, positive or negative splits. During the run it shows the split target, actual pace and cumulative ahead/behind. "Targets are fixed at strategy creation and remain static throughout the activity". Without a course, elevation is ignored. Reviewers note that short climbs inside a split make split targets less reliable, so some runners use live GAP instead. — [Garmin manual: PacePro Training](https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-US/GUID-27B26831-3708-46EA-BF15-18039D28EC3A.html); [Garmin blog](https://www.garmin.com/en-SG/blog/running/pacepro-pacing-strategy-pacing-watch-for-mountain-roads-just-for-you/); [the5krunner](https://the5krunner.com/garmin-features/performance/pacepro/); [DC Rainmaker 2019](https://dcrainmaker.com/2019/11/garmin-rollout-pacepro.html)
- Strava GAP **[Vendor]**: the 2017 model was rebuilt from about 6 million runs by 240k athletes that had elevation and HR data. GAP is defined as the flat pace at the same *heart rate*, rather than the earlier 2002 energy-cost (Minetti-type) model. The change was made to fix downhill predictions, where energy-cost models make downhills look too easy. Strava notes the model has little data on steep gradients and assumes HR and pace are linearly related. — [Strava Engineering: An Improved GAP Model](https://medium.com/strava-engineering/an-improved-gap-model-8b07ae8886c3); [US11623121B1](https://patents.google.com/patent/US11623121); [Reverse-engineering Strava GAP](https://aaron-schroeder.github.io/reverse-engineering/grade-adjusted-pace.html)
- COROS "Effort Pace" **[Vendor]**: it argues that population GAP is too generic and offers a personalised grade-effort model. A prototype was built from about 760 h of Kilian Jornet's data. — [COROS: Introducing Effort Pace](https://coros.com/us/stories/coros-metrics/c/effort-pace)
- Wear OS Health Services is adding debounced goals, which trigger only after HR, speed or distance stays past a threshold for a set time. This shows the platform's own choice of hysteresis for live thresholds. **[Vendor]** — [Android Developers Blog 2024](https://android-developers.googleblog.com/2024/05/the-latest-updates-from-android-health-io-2024.html)
- HR-capped prescription drifts. If HR is held constant, workload drops about 14% over 17 min, and the HR slow component grows with intensity (Teso 2022). So "keep HR under X" quietly slows the runner as the session goes on. — [PMC8920010](https://pmc.ncbi.nlm.nih.gov/articles/PMC8920010)
- Real-time pace feedback in recreational runners: Puleo and Abraham 2018 (Int J Exerc Sci) had 10 runners do 4 × 30 min self-paced treadmill runs. Pace feedback every 5 min was accurate, 5% falsely fast, 5% falsely slow, or absent. Average pace (about 5:30-5:35/km), HR, max HR and RPE did not differ. "Periodic external pace feedback does not affect self-selected pace or intensity." **[Weak, n=10, self-paced not target-paced]** — [Puleo & Abraham 2018](https://read.qxmd.com/read/29795739/external-feedback-does-not-affect-running-pace-in-recreational-runners); [IJES](https://digitalcommons.wku.edu/ijes/vol11/iss5/9)
- Dobiasch, Stafylidis and Baca 2021 (Int J Perf Anal Sport 21(6):1015-1028) had 48 participants run field Conconi-type tests at 7.5-10 km/h. A smartphone app gave Classic, Sound (verbal), Vibration, or Sound+Vibration feedback. Adherence was defined as time within ±0.3 km/h of target. There was a significant effect of feedback variant on adherence. Which variant won could not be retrieved (paywall). **[Moderate, partial]** — [Dobiasch et al. 2021](https://ideas.repec.org/a/taf/rpanxx/v21y2021i6p1015-1028.html); [T&F](https://informahealthcare.com/doi/full/10.1080/24748668.2021.1968662)
- A review notes that smartphone real-time cue systems have helped runners hold a constant cadence or pace, but are "tailored for activities with constant pace rather than changing paces". This is relevant to segment-based sessions. — [PMC5721186](https://pmc.ncbi.nlm.nih.gov/articles/PMC5721186)
- A 2025 study of 22 non-elite male runners doing 5 km treadmill time trials compared no feedback, distance only and full feedback. Results were not retrieved. — [Sports (MDPI) 14:278](https://www.mdpi.com/2075-4663/14/7/278)

### Inferences
- **[Inference]** Live grade adjustment: the app already uses Minetti before the run. Strava's experience suggests that pure energy-cost models over-credit downhills, because runners cannot use that much "free" speed on steep descents. So cap downhill speed-up at about 5-8% on steep descents. A live per-segment grade correction should use *barometric* elevation when the phone has it, because GPS altitude is too noisy for grade over less than about 200 m. Compute grade over a rolling distance of about 100-200 m, not between fixes.
- **[Inference]** Live heat: temperature during one run changes slowly. One mid-run re-check of the weather for runs over 45 min is enough. Drift-based softening (section 2) covers most of the in-run heat effect anyway.
- **[Inference]** Fatigue detection from pace: the useful signal is *the same segment role being missed repeatedly on flat, good-GPS ground*. For example, cruise 3 is 6% slower than cruise 1 with similar grade and GPS accuracy, and cadence is steady or falling while stride length (speed ÷ cadence) shrinks. Stride length falling at steady cadence is a cheaper, GPS-tolerant fatigue sign than pace alone. Cadence from the phone step counter has its own batching and latency, so judge it over a minute or more.
- **[Inference]** RPE check-in: a short voice prompt ("How does that feel, from 1 easy to 5 very hard?"), answered by voice or a headset button, is the most robust signal available. It costs about 3 s, needs no sensor, and directly settles the "too hard or GPS noise?" question. Ask at most once per run, or once after a miss trigger.

### Gaps
- Stryd and Polar live adaptive features were not reviewed in this pass, so their vendor claims are missing.
- I found no published closed-loop (feedback-controlled) running prescription system validated for recreational outdoor running.
- I found no direct evidence on live *heat* adjustment in-run, as opposed to before the run.

---

## 4. Pacing psychology: feedback frequency, encouragement, deception, music, nagging

### Takeaway
External verbal encouragement improves self-paced endurance performance and motivation in small studies, which is mostly cycling evidence. Periodic accurate or deceptive pace feedback (every 5 min) did not shift self-paced running in one small treadmill study. Platform designers use debounced thresholds. Together this supports *sparse, actionable, positively framed* cues over continuous correction.

### Cited Findings
- Edwards et al. 2018 (BMJ Open Sport Exerc Med): a randomised crossover with 12 untrained but active adults (7 female). External verbal encouragement improved performance and motivation in a 20 min self-paced cycling task and in 2 × 30 s Wingate sprints. **[Weak-Moderate; cycling, small n]** — [Edwards 2018, PMC6078239](https://pmc.ncbi.nlm.nih.gov/articles/PMC6078239); [JCU PDF](https://researchonline.jcu.edu.au/58613/1/58613-Edwards_et_al_2018.pdf)
- A running study of 18 high-school males found that verbal encouragement improved pace in runners from a running team over both the short and long term. **[Weak]** — [JSR](https://jsr.org/hs/index.php/path/article/download/1160/503/4718)
- Motivational self-talk improved 10 km cycling time-trial performance against neutral self-talk (Barwood et al. 2015). — [PubMed 25010539](https://pubmed.ncbi.nlm.nih.gov/25010539/)
- Pace deception of ±5% every 5 min did not change self-paced running (Puleo & Abraham 2018). — [qxmd](https://read.qxmd.com/read/29795739/external-feedback-does-not-affect-running-pace-in-recreational-runners)
- Work on how crowd support should encourage runners at mass events is relevant to wording. — [BPS blog](https://bps.org.uk/blog/crowd-support-mass-events-how-should-we-encourage-and-how-it-experienced)

### Inferences
- **[Inference]** Cue budget: no more than one corrective cue per segment and no more than about one per 2 min overall. No corrective cue in the first 20-30 s of a segment. Use hysteresis, so a "slow" cue needs the runner to be outside the band for about 30 s of good-GPS data, and a repeat needs a further 60 s or more. After a cue, suppress further cues until the runner has had time to respond. Prefer telling the runner what to do ("ease the pace a touch") over the error itself. Encouragement ("good, that's on pace") is worth one cue per segment, at most.
- **[Inference]** Do not deceive the runner about pace. The evidence of benefit is null in recreational runners, and it erodes trust in the app.
- **[Inference]** Time cues around music by ducking audio for short speech, which the app already does. Music and cue-timing evidence was not retrieved here.

### Gaps
- Studies on music and cue timing, and on feedback frequency (for example Konings & Hettinga 2018 on pacing decisions, or Tucker/Noakes on anticipatory pacing), were not retrieved in this pass.

---

## 5. Ease vs end vs extend; attributing a miss; feeding in-run evidence to the next plan

### Takeaway
A miss has four candidate causes: GPS noise, terrain or wind, a day-level state (sleep, heat, fatigue), or a target set too fast. The app can separate them cheaply by checking GPS accuracy, barometric or Minetti grade, whether misses repeat across the same role, cadence and stride trends, and one RPE question. Easing should be small and limited, ending a run should be left to the runner except on safety grounds, and the plan should change only after a pattern across several runs.

### Cited Findings
- HR-based intensity control drifts over time, so targets should be adjusted over time (Teso 2022). This supports treating late-session misses on steady segments as partly expected. — [PMC8920010](https://pmc.ncbi.nlm.nih.gov/articles/PMC8920010)
- Urban and forest GNSS under-reads distance, by up to about 9% MAPE on some watches, making pace appear slower. So misses on the "slow" side in such areas are often artefacts. — [Gilgen-Ammann 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7381051)
- PacePro keeps targets static and shows cumulative gap instead of re-planning. This is a vendor design choice to avoid live target churn. — [the5krunner](https://the5krunner.com/garmin-features/performance/pacepro/)

### Inferences (decision table, **[Inference]**)
| Evidence in a missed segment | Likely cause | Action |
|---|---|---|
| GPS accuracy above about 15 m, or a gap in fixes, or a pace jump with steady cadence | GPS noise | Don't count the miss, and say nothing |
| Grade over the segment above about 3% (barometric) or strong wind (weather) | Terrain | Don't count it; the pre-run Minetti adjustment may have been undersized |
| First miss, early in the run, RPE ≤ 3/5 | Target too fast, or the runner not settled | Cue once; no change |
| Two misses of the same role on flat ground with good GPS, RPE ≥ 4/5 | Day-level fatigue, or target too hard | Ease the remaining targets 3-5%, or shorten the remaining push reps (keeping a full recovery is better than slowing everything). This matches the current 4% ×2 rule |
| Misses keep coming after two eases, or RPE 5/5, or HR (fresh) above about 95% of max | Overreached | Offer (by voice) to switch the rest of the session to easy and go to the cool-down. Never end the run without the runner's say-so |
| All segments hit with RPE ≤ 2/5 for 3+ runs | Targets too easy | Don't extend in-run. Nudge the next plan's paces about 1-2% |
| Runner beats "fast" targets on recovery or float segments | Over-eagerness | Cue "keep this one easy". Recovery targets should be upper limits, not targets |

- **[Inference]** Ease vs end vs extend: easing within a run is low-risk if limited (the current cap of 2 is sensible). *Extending* in-run, by adding reps or raising pace, is not supported by any evidence found and risks overreaching. Leave increases to the planner between runs. Use *end early* only as a runner-confirmed offer.
- **[Inference]** Feeding the next plan: store per-segment records of target, achieved pace over good-GPS distance, grade, GPS-quality flag, cadence, stride, RPE, and HR decoupling if HR arrived later. Update the user's pace estimate with a slow-moving average (for example, each run moves the estimate by at most about 1/4 of the observed gap, capped at ±2%). Do this only from segments with good GPS. A single bad day should not drop the plan. Repeated easing in the same role across 2-3 runs should lower that role's pace scale. Steady decoupling under 5% on long runs is evidence that the easy pace is right.

### Gaps
- I found no published, validated algorithm for attributing the cause of a miss in consumer running apps. The table above is a design proposal.

---

## 6. Practical recommendation for a small app's live coach

### Takeaway
Keep the coach pace-first, GPS-quality-aware and cue-sparse. Make HR advisory and post-hoc only, given latency of minutes through Health Connect. Add one cheap RPE voice check as the deciding signal. Leave plan learning between runs rather than within them.

### Cited Findings
- Wrist HR error is concentrated in intervals and changes (Bioengineering 2023; Frontiers 2025). Health Connect samples can arrive about once a minute, or not at all. — [PubMed 36829748](https://pubmed.ncbi.nlm.nih.gov/36829748/); [Frontiers 2025](https://www.frontiersin.org/articles/10.3389/fdgth.2025.1553565/full); [Samsung forum](https://forum.developer.samsung.com/t/heart-rate-sync-with-google-health-connect/24632)
- GNSS error is higher under trees and among buildings, and when running than when walking. — [Gilgen-Ammann 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7381051)
- Platform guidance favours debounced (hold-for-time) thresholds for live metrics. — [Android Developers Blog 2024](https://android-developers.googleblog.com/2024/05/the-latest-updates-from-android-health-io-2024.html)

### Inferences (concrete spec, **[Inference]**)
1. **Judge only reliable segments:** segment length ≥ 60-90 s, or ≥ about 250 m, after a 20 s settle period. Below that, give at most one end-of-segment summary ("that one was a touch quick"), not a mid-segment correction. Consider raising the current 45 s threshold.
2. **GPS-quality gate:** compute a per-segment quality score from the mean of `getAccuracy()`, the fix rate, and agreement between cadence and pace. Low quality means no verdict and no miss count.
3. **Tolerance bands by role:** push ±3%, cruise ±3-4%, settle ±5%, float and recover as upper limits only. Widen the bands by the GPS quality factor.
4. **Cue policy:** hysteresis (about 30 s out of band before a cue), one corrective cue per segment, at least 60-90 s between cues, positive framing, one optional "on pace" confirmation.
5. **Live terrain:** recompute the target per segment from rolling barometric grade (100-200 m), with downhill benefit capped. Fall back to the pre-run Minetti plan when there is no barometer.
6. **Easing rule:** keep "two qualifying misses → ease the remaining targets of the same role by 3-5%, at most twice". Count only misses that pass the quality, terrain and RPE checks. Prefer cutting a push rep over slowing every rep.
7. **RPE check:** after the first qualifying miss, ask one voice question with a 1-5 answer. A high answer allows easing; a low answer suggests the target is wrong, or GPS is off, so don't ease.
8. **HR:** use it in-run only as an advisory drift check on steady segments of 8 min or more with fresh, timestamped data, plus a safety ceiling. Discard data that matches cadence. Otherwise use HR post-run (decoupling) for planning.
9. **Between runs:** a bounded, slow pace-scale update per role from good-GPS segments, plus RPE, plus how often easing was triggered.

### Gaps
- None of the specific thresholds above (60-90 s, ±3%, 8 min drift window, 95% HRmax) is validated by a study. They are engineering defaults to tune against the user's own logged runs.
