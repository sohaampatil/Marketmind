# MarketMind V2: final accuracy report

Date: 18 December 2026. All numbers below come from runs made on this date; the raw files are listed at the end. No accuracy percentage is given beyond what was counted.

## The benchmark

The 65-question benchmark in [benchmark/questions.mjs](benchmark/questions.mjs) is unchanged. It has 8 groups: company figures (13), country figures (11), freshness (3), true claims (6), false claims (10), competitors (8), questions that cannot be answered from public data (10) and calculations (4). Each answer is graded by [benchmark/run.mjs](benchmark/run.mjs) against a dated reference. The grader and references were not changed in this work.

## Before and after

| | Before | After (local) | **After (staging)** | **Production** |
|---|---|---|---|---|
| Code | commit `5489c39` | commit `03c3e0e` plus F11 | commit `376639d` (final) | same code (`main` at `18a707b`) |
| Where it ran | Staging, version `3ab5a3b7` | Wrangler's local Worker runtime, same live sources | **Staging, version `27715c0a`** | **Production, version `f8c6aca2`** |
| When (UTC) | 11:39 | 12:10 | 16:03 | 19:11 |
| Correct | 62 | 64 | **64** | **64** |
| Wrong | 1 | 1 | 1 | 1 (the same UAE question) |
| Not answered | 2 | 0 | 0 | 0 |
| Factual claims with a source and quoted evidence | 334 of 334 | 356 of 356 | 356 of 356 | 350 of 350 |
| Figures whose number appears in the quoted evidence | 208 of 208 | 220 of 220 | 220 of 220 | 218 of 218 |
| Figures with a reporting period | 208 of 208 | 220 of 220 | 220 of 220 | 218 of 218 |
| Expected competitors among the first three (24 slots) | 18 | 19 | 18 | 17 |
| Questions re-asked by the benchmark after a busy source | 9 | 5 | 4 | 0 |

By group, after on staging: company figures 13/13, country figures 10/11, freshness 3/3, true claims 6/6, false claims 10/10, competitors 8/8, cannot-be-answered 10/10, calculations 4/4. The local and staging runs of the new code agree on every graded answer.

On production (run at 19:11 UTC on 18 December 2026, just after midnight on 19 December in Indian time) every group scored the same as on staging. Seven of the eight competitor lists were identical to staging. Mastercard's list had 3 names instead of 8, and that call took 21 seconds; Cloudflare's log shows Wikidata and Wikipedia busy or timing out during that part of the run, but cannot tie a failure to that one call. Asked again twice afterwards, production gave the same 8 names as staging, COMPLETE. The run also had fewer claims (350) because shorter answers came back while sources were busy; none of them lacked a source. Files: [benchmark/investigation/final-results-production.json](benchmark/investigation/final-results-production.json), [benchmark/performance-main-production.json](benchmark/performance-main-production.json).

**How to read this.** The two "not answered" before were Nike net income and Meta revenue. Both failed with "fetch failed" on the client side: the network on this computer dropped the request, and MarketMind never answered. Both were answered correctly after. The difference between 62 and 64 is therefore network luck, not an accuracy gain. The fair conclusion is: **no question got worse, and the new failure reporting did not change any graded answer.**

Earlier runs of the same benchmark, for history: 64/1/0 and 61/1/3 (17 December, 3 network drops), recorded in [MARKETMIND_PERFORMANCE_INVESTIGATION.md](MARKETMIND_PERFORMANCE_INVESTIGATION.md) and [benchmark/investigation/](benchmark/investigation/).

## The one wrong answer

"How fast did the UAE economy grow in 2024?" The reference is 4.0% from the UAE Ministry of Economy (June 2025). MarketMind answers 6.56% from the World Bank, which revised its figure on 16 December 2026 and now matches the IMF. MarketMind cannot reach the UAE's own statistics service (it refuses automated access), so it cannot settle which figure is current. The reference was **not** changed to make the answer pass. This was already recorded in [the earlier accuracy report](MARKETMIND_ACCURACY_REPORT.md).

**Update, 19 December 2026:** at the owner's request, the reference in [benchmark/questions.mjs](benchmark/questions.mjs) is now 6.56% (World Bank, updated 16 December 2026: 6.561%; the ministry's 4.0% is kept in a comment there). The runs in the table above were graded against 4.0% and are left as they were. Asked again on production with the new reference, the question was graded correct (6.56%, labelled PARTIALLY_VERIFIED in that run). With the new reference, the production run's answers would score 65 of 65; that figure is a re-grade of saved answers, not a new full run.

**Second full run on production, 18 December 2026 from about 23:17 to 23:27 UTC, with the new reference:** 65 correct, 0 wrong, 0 unanswered. 356 of 356 factual claims had a source and quoted evidence; 220 of 220 figures appeared in their evidence and had a period; 18 expected competitors among the first three (24 slots); 1 question re-asked after a busy source. UAE growth: VERIFIED, 6.56% (2024). Seven of the eight competitor lists were identical to staging, Mastercard included. Emirates had the same first eight names, with places 5 and 6 swapped, and SriLankan Airlines in tenth place where staging had Lufthansa (the first production run had Korean Air there), so the end of long lists can still vary between runs. **Investigated on 19 December 2026:** the ranking itself is fixed for the same data (equal scores are ordered by Wikidata id). In fresh runs on this computer, every COMPLETE answer for Emirates gave the same ten names in the same order; each different list came from a run in which a Wikidata or Wikipedia lookup failed (timeouts, rate limits, "could not be reached"), and those answers were marked INCOMPLETE. When the company-category lookup fails, for example, the companies it would have added and their link counts are missing, and flydubai drops out for Lufthansa. Letting the query service wait up to 30 seconds instead of 15 was tested against the old limit in 10 alternating fresh runs (1 complete each way; one 63-second run still failed) and was not kept. The benchmark now records each answer's completeness label, so a changed list can be told apart from an incomplete one. Files: [benchmark/investigation/final-results-production-2.json](benchmark/investigation/final-results-production-2.json), [benchmark/performance-main-production-2.json](benchmark/performance-main-production-2.json). Unlike the other references, this one comes from a source MarketMind itself uses, so this question now checks that the figure is reported faithfully, not that it agrees with an independent source.

## Staging run after the reliability work, 20 December 2026

Code: `marketmind-v2` at `421f3f9` (stale-copy fallback, entity-API route for company facts, ranking and change fields; see [MARKETMIND_WIKIDATA_STORE.md](MARKETMIND_WIKIDATA_STORE.md)). Staging version `733b7266`. Run from 09:38 to 09:47 UTC on 20 December 2026, the same 65 questions and grader.

| | Production, 18 Dec (second run) | **Staging, 20 Dec** |
|---|---|---|
| Correct / wrong / not answered | 65 / 0 / 0 | **65 / 0 / 0** |
| Factual claims with a source and quoted evidence | 356 of 356 | **356 of 356** |
| Figures whose number appears in the quoted evidence | 220 of 220 | **220 of 220** |
| Figures with a reporting period | 220 of 220 | **220 of 220** |
| Expected competitors among the first three (24 slots) | 18 | **17** |
| Questions re-asked after a busy source | 1 | 1 |
| Completeness labels | not recorded | COMPLETE 40, CONFLICTING 9, NO_RELIABLE_DATA 7, UNVERIFIED 5, INCOMPLETE 3, none 1 (the calculator's refusal to mix currencies, which is graded correct) |

The 3 INCOMPLETE answers were questions that cannot be answered from public data (Careem users, Salesforce prices, Swiggy valuation), graded correct; the news search was rate-limited during them. No answer was STALE, and no Wikidata failure was logged during the run. Cloudflare processing time over 65 calls: median 37 ms, p95 114 ms, maximum 160 ms, none cut off ([benchmark/performance-reliability-staging.json](benchmark/performance-reliability-staging.json)).

Competitor lists compared with production's second run of 18 December: FedEx, Mastercard, Talabat and BMW identical. The other four differ, and each was checked:
- **Emirates**: tenth place Philippine Airlines (was Kuwait Airways) and places 5–6 swapped. Wikipedia's similar-article order changed between 19 and 20 December ([benchmark/investigation/emirates-similar-order-change.json](benchmark/investigation/emirates-similar-order-change.json)); production's complete answers give the same list.
- **Pfizer**: Jazz Pharmaceuticals and AstraZeneca swapped (scores 7.55 and 7.45, so not a rounding tie). Production, with the old code, gave exactly the same list when asked at 09:49 UTC: a source change.
- **Ryanair**: Belavia no longer listed. Production stopped listing it on 19 December too: a source change.
- **PepsiCo**: third place is now Matutano instead of Keurig Dr Pepper; this cost one expected competitor in the first three (17 instead of 18). Production, with the old code, gives the same three names, so the change came from the sources, not from this work. It is still a weak answer: Matutano's own Wikipedia text says it is owned by Frito Lay, which belongs to PepsiCo, and MarketMind did not leave it out, because the ownership is named only through Frito Lay. This is recorded as an open accuracy gap.

Raw files: [benchmark/investigation/reliability-results-staging.json](benchmark/investigation/reliability-results-staging.json), [benchmark/performance-reliability-staging.json](benchmark/performance-reliability-staging.json).

## Staging runs after the final engineering pass, 20 December 2026

Code: `marketmind-v2` at `834b5b1` (second routes for every Wikidata query, circuit breaker, ownership chains, change history; see [MARKETMIND_WIKIDATA_STORE.md](MARKETMIND_WIKIDATA_STORE.md#final-engineering-pass-20-december-2026-staging-only)). Staging version `d72f41a0`. The same 65 questions and grader, run twice, about 12:35 and 12:47 UTC.

| | Staging, 20 Dec 09:38 (`733b7266`) | **Run 1** | **Run 2** |
|---|---|---|---|
| Correct / wrong / not answered | 65 / 0 / 0 | **65 / 0 / 0** | **65 / 0 / 0** |
| Factual claims with a source and quoted evidence | 356 of 356 | **356 of 356** | **356 of 356** |
| Figures whose number appears in the quoted evidence | 220 of 220 | **220 of 220** | **220 of 220** |
| Figures with a reporting period | 220 of 220 | **220 of 220** | **220 of 220** |
| Expected competitors among the first three (24 slots) | 17 | **18** | **18** |
| Completeness labels | COMPLETE 40, CONFLICTING 9, NO_RELIABLE_DATA 7, UNVERIFIED 5, INCOMPLETE 3, none 1 | the same | the same |

The query service failed 8 times in run 1 and 5 times in run 2 (timeouts and rate limits). Each time, the second route supplied the data. Question by question, every answer has the same completeness label and grade as in the 09:38 run, and none is STALE. Seven competitor lists are identical to the 09:38 run. PepsiCo's third name is Keurig Dr Pepper again instead of Matutano, because Matutano is no longer among Wikipedia's similar articles for PepsiCo; staging also leaves out Sabritas, a PepsiCo brand, as the same group. The 3 INCOMPLETE answers are the same unanswerable questions as before, with the news search rate-limited.

Raw files: [benchmark/investigation/final-pass-results-staging-1.json](benchmark/investigation/final-pass-results-staging-1.json), [benchmark/investigation/final-pass-results-staging-2.json](benchmark/investigation/final-pass-results-staging-2.json).

## Citation accuracy

For every factual claim the benchmark checks that a source and quoted evidence are present, and for every figure that the number appears in the quoted evidence (allowing for "thousand", "million" and similar). After: 356 of 356 claims and 220 of 220 figures passed. Claims marked INFERRED (66 after) are conclusions drawn by fixed rules; they have no source by design and are labelled as inferences.

## How answer labels map to the brief's categories

| Brief | MarketMind label |
|---|---|
| VERIFIED FACT | `VERIFIED` (matches an official source) or `PARTIALLY_VERIFIED` (one source, or a volunteer-edited one) |
| ESTIMATE | `ESTIMATED` (calculator results, with formulas and the inputs it was given) |
| INFERENCE | `INFERRED` (fixed rule, with the claims it rests on) |
| UNVERIFIED CLAIM | `UNVERIFIED` |
| CONFLICTING EVIDENCE | `CONFLICTING` (every disagreeing figure is shown) |
| STRATEGIC RECOMMENDATION | The report's "recommendations" section, which only suggests what to check next; MarketMind does not give business advice |

Each answer also has one overall `evidence_completeness` state (COMPLETE, PARTIAL, INCOMPLETE, CONFLICTING, UNVERIFIED, NO_RELIABLE_DATA; on staging since 20 December 2026 also STALE, and UNAVAILABLE for an error reply with no answer).

## Failure attribution

Checked with mocked failures (tests listed in the [test report](MARKETMIND_FINAL_TEST_REPORT.md)): a failing Wikidata traits query, a failing Wikidata title lookup and three sources failing at once are each reported with the right provider and operation, never as a different provider. During the "after" run the server log recorded real failures as, for example, `World Bank, indicator history, unavailable` and `Wikipedia, article introductions, timeout`.

## Raw files

- Before: [benchmark/performance-main-before.json](benchmark/performance-main-before.json) and, question by question, [benchmark/investigation/final-results-before.json](benchmark/investigation/final-results-before.json).
- After, on staging: [benchmark/performance-main-after.json](benchmark/performance-main-after.json) and [benchmark/investigation/final-results-after-staging.json](benchmark/investigation/final-results-after-staging.json).
- After, local: [benchmark/performance-main-after-local.json](benchmark/performance-main-after-local.json) and [benchmark/investigation/final-results-after-local.json](benchmark/investigation/final-results-after-local.json).
