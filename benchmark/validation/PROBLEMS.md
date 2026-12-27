# Staging problem log

Add one row for each problem you meet while using staging. Short notes are fine. If you can, save the answer as evidence first (see "Save the evidence" in [MARKETMIND_STAGING_VALIDATION.md](../../MARKETMIND_STAGING_VALIDATION.md)).

**Kind**, pick one:
- `wrong-fact`: a figure, date, country or owner that is not true.
- `wrong-competitor`: a company that is not a competitor, or is in the same group.
- `missing-competitor`: an obvious competitor is missing.
- `duplicate`: the same company appears twice.
- `citation`: a missing or broken link, or a source that does not say what is claimed.
- `label`: COMPLETE when something failed, or STALE, INCOMPLETE or UNAVAILABLE without a reason.
- `slow`: took longer than about 30 seconds.
- `error`: an error reply.
- `other`.

**Severity**:
- `critical`: wrong information presented as verified, or a security problem.
- `major`: the answer is misleading or unusable.
- `minor`: an annoyance, or a correct answer that could be better.

| # | Date and time | Tool and question (exact words) | Kind | Severity | What was wrong | What you expected, and how you know | Evidence file | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | 2026-12-21 08:12 UTC | find_competitors `{"company_name":"Toyota"}` | wrong-competitor | major | Suzuki was left out as part of Toyota's group. Wikidata's statement "owned by Toyota" had no share and was treated as control. | Toyota holds about 5% of Suzuki (Suzuki IR, shareholder list). A missing share must not imply control. | [my-questions/2026-12-21T08-12-14-032Z-find_competitors.json](my-questions/2026-12-21T08-12-14-032Z-find_competitors.json) | fixed; confirmed on staging 2026-12-26: see note 1 and Staging validation |
| 2 | 2026-12-21 08:46 UTC | find_competitors `{"company_name":"Toyota"}` (second run) | label | major | Suzuki disappeared from the answer between runs, but the change report said `no_change`. Only the listed names were compared. | A changed left-out list, reason, classification or score must be reported. | [my-questions/2026-12-21T08-46-47-061Z-find_competitors.json](my-questions/2026-12-21T08-46-47-061Z-find_competitors.json) | fixed; confirmed on staging 2026-12-26 (details_changed reported): see note 2 and Staging validation |
| 3 | 2026-12-21 08:12 UTC | find_competitors `{"company_name":"Toyota"}` | wrong-competitor | major | Infiniti, a Nissan brand, ranked first. Its "high" rating came from a Wikipedia sentence about Lexus against Infiniti. | Evidence about one brand must not rate another company. Infiniti belongs under Nissan (Wikidata P749). | [my-questions/2026-12-21T08-12-14-032Z-find_competitors.json](my-questions/2026-12-21T08-12-14-032Z-find_competitors.json) | fixed; confirmed on staging 2026-12-26: see note 3 |
| 4 | 2026-12-21 08:11 UTC | find_competitors `{"company_name":"Lufthansa"}` | missing-competitor | major | The list had worldwide flag carriers (Etihad, Singapore, Emirates, Qatar, Thai, ANA, Air Algérie) and almost no European rivals. | Lufthansa's main rivals include Air France–KLM, IAG and the European low-cost airlines. | [my-questions/2026-12-21T08-11-14-752Z-find_competitors.json](my-questions/2026-12-21T08-11-14-752Z-find_competitors.json) | partly fixed; confirmed on staging 2026-12-26: see note 4 |
| 5 | 2026-12-21 08:11 UTC | find_competitors `{"company_name":"Lufthansa"}` | wrong-fact | major | ITA Airways was left out as a Lufthansa subsidiary. | Lufthansa held 41% of ITA in December 2026. Its move to 90% awaits EU and US approval (Skift, 2026-05-12). ITA's own Wikidata entry names the Government of Italy as parent. | [my-questions/2026-12-21T08-11-14-752Z-find_competitors.json](my-questions/2026-12-21T08-11-14-752Z-find_competitors.json) | fixed; confirmed on staging 2026-12-26: see note 5 |
| 6 | 2026-12-21 08:12 UTC | find_competitors `{"company_name":"Toyota"}` | missing-competitor | minor | Subaru appeared nowhere: not listed, not left out, not mentioned. | Toyota holds about 20% of Subaru (Subaru IR), so it is an independent company and a rival. | [my-questions/2026-12-21T08-12-14-032Z-find_competitors.json](my-questions/2026-12-21T08-12-14-032Z-find_competitors.json) | partly fixed; confirmed on staging 2026-12-26: see note 6 |
| 7 | 2026-12-21 08:10–08:46 UTC | find_competitors, Lufthansa ×2 and Toyota ×2 | error | major | Four calls ended at once (81–141 ms) with "fetch failed" and no cause. | A transport error should name its cause, and a passing connection fault should be retried. | [my-questions/2026-12-21T08-10-40-293Z-find_competitors.json](my-questions/2026-12-21T08-10-40-293Z-find_competitors.json) and 3 more in [my-questions/](my-questions/) | mitigated; cause unconfirmed; not reproduced in 17 staging calls on 2026-12-26: see note 7 |
| 8 | 2026-12-26 (found while fixing #4) | find_competitors `{"company_name":"Lufthansa"}`, local | wrong-competitor | major | Brussels Airlines was listed with "ownership unclear". Its own parent, Lufthansa Group, was read as a different owner. | Lufthansa Group also owns Lufthansa, so the two entries agree. | live run of the working copy, 2026-12-26 | fixed; confirmed on staging 2026-12-26: see note 8 |
| 9 | 2026-12-26 (found in the before/after comparison) | find_competitors `{"company_name":"PepsiCo"}`, local | other | minor | When the list falls back to low-rated candidates, only 5 are shown. A sixth, such as Mondelez (3.996 against a cut of 4.006), appears nowhere in the answer. The code before these changes behaves the same. | Every candidate that was checked should be listed, in further_candidates, or in left_out. | live run of the working copy, 2026-12-26 | fixed in the working copy, not deployed: see note 9 |
| 10 | 2026-12-26 11:13 UTC | find_competitors `{"company_name":"Lufthansa"}`, staging 5c6ffc02 | wrong-competitor | major | SunExpress was left out as Lufthansa's subsidiary. The row 8 fix let its parent, Lufthansa Group, confirm the subsidiary statement, although its own entry records Lufthansa's share as 49% (Turkish Airlines 49.9996%). | It is a joint venture of Lufthansa and Turkish Airlines, not a Lufthansa subsidiary. | [my-questions/2026-12-26T11-13-35-437Z-find_competitors.json](my-questions/2026-12-26T11-13-35-437Z-find_competitors.json) | fixed in 04a292d; confirmed on staging 2026-12-26 11:18: see Staging validation |
| 11 | 2026-12-26 11:18 UTC | find_competitors `{"company_name":"Lufthansa"}`, staging 9a5ae9dc | label | minor | The change report correctly found that SunExpress is no longer left out, but blamed changed Wikipedia data. The cause was the row 10 code change, which did not update `LIST_METHOD`. | A change made by MarketMind's own code should be reported as `method_changed`. | [my-questions/2026-12-26T11-18-11-268Z-find_competitors.json](my-questions/2026-12-26T11-18-11-268Z-find_competitors.json) | fixed in the working copy, not deployed: see note 11 |
| 12 | 2026-12-26 (local run while fixing rows 9 and 11) | find_competitors `{"company_name":"Lufthansa"}`, working copy | other | minor | In one run where the ownership lookups failed (INCOMPLETE), Air Algérie took 10th place and Air France fell to 14th. The guess at the time ("country unknown") was wrong: see note 12. | A candidate's region should not depend on whether an unrelated lookup failed. | live run of the working copy, 2026-12-26 | fixed, not validated live: the query-service failure path has not been exercised on staging. See note 12. The fix was refined in 54f9058 (bug 1, deployed 2026-12-27) and is still not validated on that path |
| 13 | 2026-12-27 16:35 UTC | find_competitors `{"company_name":"PepsiCo"}`, staging 55a1b6ab | missing-competitor | major | Only 3 companies were listed and `further_candidates` was empty. Kraft Heinz, Procter & Gamble, Mondelez, Nestlé and 11 more with weaker evidence appeared nowhere. Weaker candidates were shown only when fewer than 3 met the evidence rules, and Wikipedia's similar-articles search now returns Keurig Dr Pepper, which made 3. | A short list should still show the next candidates, rated by their evidence, rather than drop them. | answer saved in this conversation only (asked through the staging MCP connection) | fixed in 25609b3; confirmed on staging 2026-12-27 18:26: see "Later deployments (2026-12-27)" |
| 14 (P-08) | 2026-12-27 18:26 UTC | find_competitors `{"company_name":"PepsiCo"}`, staging 56842591 | label | major | `further_candidates` went from 0 to 10, but the change report said `no_change` and that the method change "did not change this answer". The comparison looked at the list, the entries left out and the listed entries' classes only. | A change in further_candidates, with its ranks, confidence, evidence strength and ownership check, must be reported, and the verdict must tell a changed answer from a changed method. | answer saved in this conversation only | fixed on this branch in the commit after 25609b3, not deployed: see note 14 |

## Notes on rows 1–9 (2026-12-26)

The changes are on branch `fix/find-competitors-accuracy`, created from `marketmind-v3` at b5d4771: commits 4635dc8 and 04a292d. They are deployed to staging only (`marketmind-mcp-staging`, version 9a5ae9dc; the earlier staging version was 3e749b07). Production (`marketmind-mcp`) was last deployed on 2026-12-19 (version ea61957f) and was not touched. Unit suite at 04a292d: 24 files, 362 tests pass. `tsc --noEmit` passes. Live tests (ownership-shares, ownership, competitor-stability, wikidata-fallback, traits-audit): 32 pass.

The verification run asked 15 companies (Lufthansa, Tesco, Unilever, Toyota, Spotify, Grab, Nestlé, Careem, Shopify, Heineken, Flipkart, Emirates, BMW, PepsiCo, FedEx) live, on the code before these changes (b5d4771) and on the working copy. The first version of the region fix (row 4) moved real worldwide rivals out of the list: Apple Music for Spotify, Mars for Nestlé, Singapore Airlines for Emirates. It was reworked before any of this was recorded. In the final run, most competitors that left a list are still in the answer: in further_candidates or similar_companies_elsewhere, or left out with a reason, such as Audi and Porsche counted under Volkswagen Group. Five are not in the answer at all: Gaana (Spotify), Volkswagen and Ruf (BMW, where Volkswagen Group is now listed), and Mondelez and Altria (PepsiCo, row 9). Each was replaced by a candidate that scores slightly higher. That is a ranking change, not a broken rule, but the answer does not show them.

1. **Owner statement with no share.** *Cause:* `isControl` treated a missing share as control. *Fix:* `ownership.ts`. An owner statement (P127) with no share counts as control only if the candidate's own entry confirms it (it names the holder as parent, P749, or it is a brand or division). Otherwise the role is `ownership_unverified`: the candidate is listed, and "ownership share" appears in `not_available`. A subsidiary statement (P355) with no share stays control unless the subsidiary's own entry contradicts it. Of 168 real P355 statements with no share, 143 were confirmed. *Tests:* `ownership-shares.test.ts` (Suzuki, defect 1). *Live:* Suzuki is no longer left out. It ranks 11th or lower and appears in `further_candidates` (see row 6).
2. **`no_change` while entries changed.** *Cause:* the snapshot compared listed names only. *Fix:* `snapshot.ts` also records the left-out entries with their reasons and the ownership classes. A new verdict, `details_changed`, names what changed. An old snapshot that lacks these fields says so rather than claiming nothing changed. *Tests:* `snapshot.test.ts` ("changes outside the list itself"). *Not yet verified on staging*, because that needs a deploy.
3. **One brand's evidence used for another company.** *Fix:* a brand or subsidiary whose owner is also a candidate is counted once, under that owner, at the owner's own place (`brands_counted_here`). Wikipedia's rivalry sentence about the brand is shown but does not raise the owner's rating. *Tests:* `wikipedia.test.ts` (Munch under Crunchy Corp). *Live:* Infiniti is left out "under Nissan". Nissan itself ranks 11th and appears in `further_candidates`.
4. **European rivals missing for Lufthansa.** *Fix:* the company's market region (`src/utils/regions.ts`) is searched as well. A candidate from the same region scores 0.3 more (the same country scores 0.5). When the company has a home region, candidates from other regions get at most half of the 10 listed places and half of the article-reading shortlist, unless too few from the region qualify. Each one left over goes to `further_candidates`. Worldwide rivals from other regions are still allowed. *Live (final run):* Ryanair, Luxair, Condor, ITA, Air France, and five Gulf and Asian carriers. SAS, LOT, Aer Lingus, airBaltic, Aegean, Turkish and British Airways are in `further_candidates`. *Limitations:* Aeroflot ranks just outside the list and Wikidata does not record the EU flight ban in force since 2022. easyJet and Wizz Air score below the cut (no linked article, one shared category). British Airways ranks below airBaltic because Wikidata's categories for it differ. *Tests:* `regions.test.ts`, `ownership-shares.test.ts` (defect 4 ×2), `competitor-scoring.test.ts`.
5. **ITA Airways left out as a subsidiary.** *Fix:* a P355 statement with no share is "contradicted" when the subsidiary's own entry names another parent, or records the holder's share as minority, half or conflicting. In that case the company is listed as `ownership_unclear`, with the stake shown, and the answer is marked CONFLICTING. SunExpress (49% recorded) is treated the same way. *Tests:* `ownership-shares.test.ts` (defect 5). *Live:* ITA is listed with ownership unclear, naming the Government of Italy. *Limitation:* if the 90% purchase closes and Wikidata is updated, ITA will correctly move to left_out.
6. **Subaru absent.** *Cause:* it ranked below the 10th place and was dropped unseen. *Fix:* candidates that pass the evidence rules but don't fit are now in `further_candidates` (up to 10, in order, with ownership as checked). *Live:* Subaru (and Suzuki, Isuzu, Nissan) are in `further_candidates`. *Still open:* they do not reach the top 10, which is decided by Wikidata and Wikipedia similarity. *Tests:* `ownership-shares.test.ts` (defect 6).
7. **"fetch failed".** *Cause:* not confirmed. 14 probes against staging, 45 s apart, all reached it (HTTP 401 without a token, as expected). DNS answered IPv4 only. The four failures ended in 81–141 ms, before any server work, which suggests a local connection or DNS fault. *Mitigation:* `benchmark/validation/lib.mjs` reads the real cause (`error.cause.code`). It retries only connection-level failures (ECONNRESET, ENOTFOUND, EAI_AGAIN, ECONNREFUSED and similar), up to 3 tries in total, with 1 s and 2 s waits plus jitter. It never retries timeouts or HTTP errors, and reports every earlier failure in `earlier_failures`. *Tests:* `validation-client.test.ts` (5 tests, fake fetch). It will be confirmed only if a failure recurs and its code is logged.
8. **Brussels Airlines "unclear".** *Fix:* a subsidiary's parent that is also a parent of the company (Lufthansa Group) confirms the subsidiary statement. *Tests:* `ownership-shares.test.ts` (Brussels Airlines). The test fails with the fix switched off. *Live:* Brussels Airlines is left out as part of the group.
9. **Low-rated candidates beyond five, and other silent cuts.** *Cause:* several caps dropped candidates without trace: low-rated ones after the fifth; in-market ones after the 20 ranked; low-confidence ones that met the rules when 3 or more were medium; companies found beyond the 40 whose introductions are read; names merged as the same company; similar companies elsewhere after the fifth. *Fix:* `further_candidates` now continues with every qualifying candidate not listed. Those whose ownership was checked come first, then the others, marked `ownership_checked: false` with `ownership: null`. When the list relies on weaker evidence, the next weaker candidates follow. It shows 10. `search_details.candidate_counts` gives exact counts for every stage (found, not checked, checked without evidence, with weaker evidence, met the rules, outside the market, merged, listed, shown after the list, not shown, ownership not checked). A limitation is added whenever a cap hid something. `search_details.limits` names the caps. *Tests:* `ownership-shares.test.ts` (35, 60 and 4 airlines) and `wikipedia.test.ts` (nine weaker candidates; it fails without the fix). *Live, working copy:* PepsiCo now shows Mondelez 8th, then Nestlé, Altria and six more, marked not checked for ownership. Lufthansa states that 17 more qualifying airlines are not shown and that 123 of the 167 companies found were not checked.

11. **Change blamed on Wikipedia.** *Cause:* `LIST_METHOD` is written by hand, and 04a292d changed the ownership rules without changing it. Nothing checked that it moved with the code. Separately, a change only in the entries left out was reported as `details_changed` even when the method had changed. *Fix:* `LIST_METHOD` is now "2026-12-26b ...". `compareSnapshots` reports `method_changed` whenever the method differs and anything changed, naming changed sources as a second cause. The history event's `nature` now comes from what changed. `tests/list-method.test.ts` keeps a fingerprint (in `tests/list-method.lock.json`) of `find-competitors.ts` and the modules it imports, ignoring comments, types and layout. It fails when that code changes until the change is recorded, either with a new `LIST_METHOD` or as unable to change any answer. The lock records which. Putting back the pre-04a292d `ownership.ts` makes it fail; a comment-only edit does not. esbuild, already installed through wrangler, is now declared as a dev dependency at the same version (0.28.2) for this test. *Tests:* `snapshot.test.ts` (row 11: method change with a simultaneous source change, for a details-only and a list change), `list-method.test.ts`. *Found on staging after the deploy (72edb44, 13:06):* when the method changed but the answer did not (Lufthansa), the new snapshot was not kept. The old method stayed in the store, and a later data change would have been blamed on the method. The snapshot is now kept whenever the method differs, and `no_change` says the method changed without affecting the answer (`snapshot.test.ts`, "keeps the new method").
12. **Air Algérie counted as European when the query service failed.** *Cause:* Air Algérie's entry (Q406764) lists Algeria, preferred rank, and France, normal rank with an end time (checked on Wikidata, 2026-12-26). The query service reads only the best rank, so the European search does not find it. When one query-service request fails, the next ones go to Wikidata's search index for a minute, and the index keeps statements of every rank, without ranks or dates. Through the index, the European search matched Air Algérie on France, and every company that search returns was counted as European, with the 0.3 region bonus. Note 4's rule, that all of a candidate's countries must be in the region, applied to companies found through Wikipedia but not to this search. *Fix:* when the index answers, it now passes on each company's countries (`countriesOfAnyRank`), and a company from the European search counts as European only if all of them are in Europe. Nothing is dropped: Air Algérie stays a candidate, scored as from another region, as when the query service answers. `LIST_METHOD` is now "2026-12-26c ...". *Tests:* `ownership-shares.test.ts` (row 12: the regional search answered by the index; it fails without the fix) and `fallbacks.test.ts` (countries passed on). *Not validated live:* that needs the query service to fail during a run, and it has not yet. *Open limitation, deliberately not changed:* the search in the company's own country behaves the same way through the index (a company with an old German country matches Germany). Requiring all of a company's countries to match there could drop real rivals that have more than one current country, so it needs its own decision. *Lock widened:* the change was in `wikidata-search-index.ts`, which `find-competitors.ts` reaches only through `wikidata-industry.ts`, and the method lock followed direct imports only. `tests/list-method.test.ts` now follows every relative import, direct or not, leaving out only the modules that cannot change a list (snapshot, request scope, errors, tool result, citations). The lock now covers 26 files, among them `wikidata-search-index.ts`, `wikidata-entities.ts` and `http.ts`. New tests show that a code change in `wikidata-search-index.ts` changes the fingerprint and a comment does not.
14. **further_candidates left out of change detection (P-08).**
    - *Cause:* the stored answer (`ListSnapshot`) recorded the list, the entries left out and the listed entries' classes, but not `further_candidates`. A change that happened only after the list could not be seen, and `no_change` said the method change "did not change this answer" when it had.
    - *Fix, in `snapshot.ts`:*
      - Each answer now stores its `further_candidates`: rank, confidence, whether the evidence is weaker, whether ownership was checked, and the ownership role.
      - The comparison reports `further_added`, `further_removed` (with where each one is now: listed, left out or no longer shown), `further_moved` and `further_changes` (confidence, evidence strength, ownership check, ownership role). The explanation names every such entry.
      - The report now says separately whether the answer changed (`result_changed`) and whether the method changed (`method_changed`).
      - The verdict for "the answer changed and the method changed" is renamed from `method_changed` to `changed_and_method_changed`. History events recorded before this keep the old name. A new method that leaves the answer the same is still `no_change`, now with `method_changed: true`.
      - When the list itself changed, the explanation also names what changed besides it.
      - If the earlier answer did not record `further_candidates`, the report says so instead of claiming they are the same.
    - *Changed test expectations:* eight assertions in `snapshot.test.ts` expected the old verdict name `method_changed`, and now expect `changed_and_method_changed`. Nothing else in those tests changed.
    - *Tests:*
      - `snapshot.test.ts`, "further_candidates are compared too (P-08)": the PepsiCo case (3 listed both times, 0 then 10 after the list, new method), additions, removals, rank changes, evidence-strength changes, ownership-verification changes, the unchanged case, and an earlier answer without `further_candidates`. All 8 failed before the fix; the PepsiCo case got `no_change`, as on staging.
      - `wikipedia.test.ts`: the same question answered twice through a store, with weaker candidates appearing after an unchanged list. It fails with `no_change` when `find-competitors.ts` does not record `further_candidates`.
    - *Method lock:* `find-competitors.ts` now also writes `further` into the stored answer. That cannot change any list, so the lock records it as "code changed, recorded as unable to change any answer", and `LIST_METHOD` stays "2026-12-27b ...".
    - *Not validated live, and not deployed.* The PepsiCo answer stored on staging at 18:26 did not record `further_candidates`, so the first PepsiCo answer after a deploy will say so. The one after that is the first real comparison.

Other changes made on the way, each with tests:
- Luxair was read as an airport. Only the part of a description that says what the company is now counts (`whatItIs`).
- Air Algérie counted as European because of an old France statement. All of a candidate's countries must now be in the region.
- Words such as "member", "alliance" and "founding" no longer count as shared activities, so alliance membership is not taken as competition.

## Staging validation (2026-12-26, version 9a5ae9dc, commit 04a292d)

Asked through `benchmark/validation/ask.mjs`. Every answer is saved in `my-questions/`. Every call reached staging on the first try (`attempts: 1`).

| Time (UTC) | Question | State | Result |
|---|---|---|---|
| 11:12 | Toyota (5c6ffc02) | INCOMPLETE: Wikipedia introductions timed out | Not compared and not kept (`not_comparable`), as designed. Infiniti was under Nissan and Subaru was 9th. Rankings in an incomplete run are not reliable. |
| 11:13 | Lufthansa (5c6ffc02) | CONFLICTING (ITA) | `method_changed`, as expected after a new method. SunExpress was wrongly left out (row 10). |
| 11:16 | Lufthansa | CONFLICTING | Same answer as 11:13, `no_change`. It came 15 s after the 9a5ae9dc deploy, and the old version was most likely still answering. The fixed code, run locally on the same Wikidata data, lists SunExpress as `ownership_unclear`. |
| 11:18 | Lufthansa (9a5ae9dc) | CONFLICTING | `details_changed`, with `exclusions_removed: SunExpress`. This confirms defect 2: the old code would have said `no_change`. Listed: Ryanair, Singapore Airlines, Luxair, Etihad, Emirates, Condor, Qatar, ITA (ownership unclear, conflict reported), Saudia, Air France. `further_candidates`: ANA, Azerbaijan Airlines, Air Algérie, Uzbekistan Airways, Aeroflot, SAS, LOT, Aer Lingus, airBaltic, Aegean. Brussels Airlines is left out as part of the group. SunExpress no longer appears in the answer: it is not left out, and it ranks below 20th. |
| 11:18 | Toyota (9a5ae9dc) | COMPLETE, no source failed | Listed: BMW, Ford, GM, Mercedes-Benz, Mitsubishi, Honda (Acura counted here), Mazda (Toyota 5%, as Wikidata records it), Kia, Hyundai, BYD. `further_candidates`: Chery, Nissan (12th), Subaru (13th, Toyota 20%), Isuzu, Mitsuoka, KG Mobility, Suzuki (17th, Toyota 4.94%), Great Wall. Infiniti is left out "under Nissan", with its rivalry sentence not counted for Nissan. Lexus is left out as Toyota's own. `method_changed`, as expected. |
| 11:12–11:19 | status ×11, find_competitors ×6 | | 17 of 17 calls succeeded on the first try. No "fetch failed". |

What staging does not show yet:
- Defect 7 did not recur, so its cause is still unconfirmed. A future failure will be logged with its error code and retried up to 3 times.
- Defects 4 and 6 are only partly fixed. Ranking between runs varies with what Wikipedia and Wikidata return: Subaru was 9th in the incomplete 11:12 run and 13th in the complete 11:18 run.
- Row 9 (low-rated candidates beyond five) and row 11 (`LIST_METHOD` not updated) are open at this version (04a292d). Both were fixed later: see the next section.

## Staging validation (2026-12-26, later versions)

Three more deploys to marketmind-mcp-staging. Production (marketmind-mcp) stayed at ea61957f, deployed 2026-12-19.

| Staging version | Commit | Deployed for |
|---|---|---|
| da6422cd | 72edb44 | rows 9 and 11 |
| 4cd1c45b | 029e522 | the new method kept even when the answer is the same (found at 13:06, below) |
| d6401ad4 | 4a9e44a | row 12, and the method lock widened to every module in the chain. Cloudflare lists it with tag 4a9e44a, serving 100% |

Asked through `benchmark/validation/ask.mjs`, answers saved in `my-questions/`. All five calls reached staging on the first try (`attempts: 1`), and none recovered an operation through a fallback route.

| Time (UTC) | Question | Version | State | Result |
|---|---|---|---|---|
| 13:06 | PepsiCo | da6422cd | COMPLETE | `method_changed` (2026-12-21 method to 2026-12-26b), as expected. Listed 7: Coca-Cola, Monster Beverage, Kraft Heinz, Ajegroup, Procter & Gamble, General Mills, Philip Morris International. `further_candidates`: Mondelez International, Nestlé, Altria, Clorox, McCormick, Unilever, Danone, Beyond Meat, Conagra Brands, each marked `ownership_checked: false`. `candidate_counts`: 209 found, 162 not checked, 35 checked, 16 without evidence, 15 with weaker evidence, 4 met the rules. Row 9 confirmed: Mondelez and Nestlé are no longer dropped unseen. |
| 13:06 | Lufthansa | da6422cd | CONFLICTING (ITA) | Same list as 11:18: Ryanair, Singapore Airlines, Luxair, Etihad, Emirates, Condor, Qatar, ITA (ownership unclear), Saudia, Air France. `candidate_counts`: 167 found, 123 not checked, 38 met the rules, 10 shown in `further_candidates`, 18 more not shown, with a limitation saying so. Verdict `no_change`, but the snapshot with the new method was not stored: a defect, fixed in 029e522 (note 11). |
| 13:09:09 | Lufthansa | 4cd1c45b | CONFLICTING | `no_change`, against 11:18:12, saying "MarketMind's method changed (from 2026-12-26 … to 2026-12-26b …), but that did not change this answer". |
| 13:09:13 | Lufthansa | 4cd1c45b | CONFLICTING | Plain `no_change`, against 13:09:09. This confirms the new method was stored. As designed, this answer itself was not stored: nothing changed, not even the method. |
| 19:08 | Lufthansa | d6401ad4 | CONFLICTING | `no_change`, against 13:09:09, saying the method changed from 2026-12-26b to 2026-12-26c without changing the answer. The 4a9e44a code was answering. Air France is 10th and counted as European. Air Algérie is 3rd in `further_candidates`, without "Based in Europe". Wikidata data was partly reused from storage (fetched 11:13). |

What these runs do not show:
- Row 12 is not validated live. No request in these runs fell back to Wikidata's search index, so the failure path that row 12 is about was not exercised. The 19:08 run shows only that the change did not alter an answer when the query service works.
- The home-country search still matches old countries through the search index (note 12). It is an open limitation, deliberately not changed.
- Defects 4 and 6 are still partly fixed, and defect 7 did not recur, so its cause is still unconfirmed.
- Three bugs found in the review of PR #1 were open at these versions. They were fixed later: see the next section.

## Staging deployment (2026-12-27, version 1e65e3ec, commit 54f9058)

Commit 54f9058 fixes three bugs found in the review of PR #1:
- **Bug 1:** the row 12 fix lost the region of a European company with an ended country outside Europe, such as Czech Airlines with the old Czechoslovakia. Such companies now have their current countries read once.
- **Bug 2:** a failed ownership lookup was reported as `independent_company`. It is now `ownership_unknown`, and the company stays listed.
- **Bug 3:** a switch of route was reported as a change in Wikidata's data. Routes are now recorded, and a new verdict, `route_changed`, reports a switch.

`LIST_METHOD` is "2026-12-27a ...". Before the deploy, the unit suite passed (25 files, 388 tests) and `tsc --noEmit` passed. The new tests failed on the code before the fix.

Deployed to marketmind-mcp-staging only, at 09:39 UTC. Cloudflare lists version 1e65e3ec-77c8-49dd-8915-9f0a8126d0e0 with tag 54f9058, serving 100%. Production (marketmind-mcp) stayed at ea61957f, deployed 2026-12-19. The staging `status` tool reports `environment: staging`, but it does not show the commit.

One question was asked, through the staging MCP connection rather than `ask.mjs`, so its answer is not saved in `my-questions/`:

| Time (UTC) | Question | Version | State | Result |
|---|---|---|---|---|
| 09:40 | Lufthansa | 1e65e3ec | CONFLICTING (ITA) | `no_change`, against 2026-12-26 19:08, saying the method changed from 2026-12-26c to 2026-12-27a without changing the answer. This shows the 54f9058 code was answering. **Listed:** the same 10 as at 19:08, from Ryanair to Air France, with Air France "Based in Europe". **`further_candidates`:** the same 10, in the same order, as recorded at 11:18 on 2026-12-26, with Air Algérie 3rd (as at 19:08) and not "Based in Europe". **Routes:** `search_details.retrieval_routes` is present and names the query service for every step. No operation failed or was recovered through a fallback. **Ownership:** no candidate is `ownership_unknown`, which is right, because no lookup failed. Wikidata data was reused from storage (fetched 2026-12-26 11:13). |

Found in this run (minor): the explanation says data from "Wikidata: current countries of candidates placed by them" *changed*. That source is new in this version and was not in the 19:08 answer, so it was added, not changed. The verdict is right; only the wording is wrong. Fixed in 2a36147 and confirmed on staging at 16:35: see the next section.

What this run does not show:
- None of the three fixes is validated live. Each needs a run on its failure path:
  - **Bug 1** and **row 12:** the category search or the traits falling back to Wikidata's search index.
  - **Bug 2:** an ownership lookup failing.
  - **Bug 3:** two stored answers to the same question given by different routes. The 19:08 answer did not record its routes, so this comparison could not test that.
- Bugs 4, 5 and 6 from the same review are not changed:
  - **Bug 4:** stale tagging of cached data.
  - **Bug 5:** reading multi-word rivalry sentences.
  - **Bug 6:** STALE hiding CONFLICTING.
- The home-country search still matches old countries through the search index (note 12).

## Later deployments (2026-12-27)

Two more deploys from this branch, to marketmind-mcp-staging only. Each was checked with one PepsiCo question through the staging MCP connection, so the answers are not saved in `my-questions/`.

| Staging version | Commit | Deployed (UTC) | Deployed for |
|---|---|---|---|
| 55a1b6ab | 2a36147 | 16:34 | a source new in a version is named as new, not changed (found at 09:40, above) |
| 56842591 | 25609b3 | 18:25 | weaker candidates shown after a list of fewer than 10 (row 13) |

Both are listed by Cloudflare with the commit as their tag. 56842591 is the version now on staging.

| Time (UTC) | Question | Version | State | Result |
|---|---|---|---|---|
| 16:35 | PepsiCo | 55a1b6ab | COMPLETE | `method_changed` against 2026-12-26 13:06, ending "Wikidata: current countries of candidates placed by them was not read for the last answer, so it is new, not changed." Only 2a36147 gives that wording, so the wording fix is confirmed. **Listed:** 3 only (Coca-Cola, Monster Beverage, Keurig Dr Pepper), with `further_candidates` empty: row 13. |
| 18:26 | PepsiCo | 56842591 | COMPLETE | Method 2026-12-27b. **Listed:** the same 3. **`further_candidates`:** 10, all rated low and `weaker_evidence: true`: Kraft Heinz, Procter & Gamble, General Mills, Philip Morris International and Mondelez (ownership checked), then Nestlé, Altria, Clorox, McCormick and Unilever (not checked). PepsiCo's own brands are still left out with reasons. Row 13 confirmed. The change report said `no_change`: row 14 (P-08). |

### Deploys from outside this branch

Two deploys on 2026-12-27 did not come from this branch or from the session that made the deploys above. The evidence, all read without changing anything:

- **Cloudflare:**
  - Production (marketmind-mcp) moved from ea61957f (2026-12-19) to b704009f-b1cb-4ed1-aa9f-949265123a19, uploaded at 16:52:35 UTC with no tag and no message.
  - Its configuration is the same as ea61957f: the same KV namespace, rate limit, compatibility date and `MARKETMIND_ENVIRONMENT: production`.
  - Both versions were uploaded from the same Cloudflare account.
- **Wrangler's own logs**, on the machine that deployed:
  - **16:50:29 UTC, staging:** `wrangler deploy`, run in `D:\mcp server\marketmind-main-wt`. It uploaded marketmind-mcp-staging version 5bf924da. Staging therefore ran that code from 16:50 until 56842591 replaced it at 18:25.
  - **16:52:29 UTC, production:** `wrangler deploy` with the production environment (it looked for `.env.production` files and deployed `marketmind-mcp`), run in the same folder. It uploaded b704009f and sent a `PATCH .../script-settings`, which this branch's staging deploys send too.
  - Runs at 16:45, 16:49 and 16:51 UTC uploaded nothing.
- **Git:**
  - `D:\mcp server\marketmind-main-wt` is a worktree of this repository on `main`.
  - Its newest commit, ad0f3d0 "Let sohamnarwade.com call the server from a browser for the public demo", changes `src/index.ts` only. It was committed at 16:55:27 UTC, 3 minutes after the production upload.
  - ad0f3d0 is not pushed: `origin/main` is still 5fc5c3d.
  - Its message names Claude as co-author.
- **Claude Code:** a session in another local project (`OpenMontage-main`) mentions that worktree, `deploy:production`, b704009f, 5bf924da and ad0f3d0. Its conversation was not read.

What this shows: production most likely runs `main` with the change that became ad0f3d0, deployed from a Claude Code session in another project for the public demo (the untracked `website-demo/` folder here appeared at the same time). What it does not show: whether that deploy was approved, and whether the uploaded code is exactly ad0f3d0, since it was uploaded before the commit. Nothing was changed in response: production, its configuration, the worktree and `website-demo/` were left as they were.

Since 18:25, staging no longer has that browser-access change, because 56842591 was built from this branch, which does not contain ad0f3d0.
