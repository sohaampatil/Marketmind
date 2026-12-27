# MarketMind: stored Wikidata replies

Date: 19–20 December 2026. Running on staging since 19 December, and **on production since 20 December 2026** (version `ea61957f`, `main` at `2e10061`), with your approval. Staging and production each have their own store.

**Later on 20 December 2026, on staging only** (branch `marketmind-v2`, staging version `733b7266`): stored copies are kept 7 days as a labelled fallback, company facts have a second live route, and competitor lists record their sources and explain changes. See [Update: fallbacks and list changes](#update-fallbacks-and-list-changes-20-december-2026-staging-only). Production still runs the 24-hour version described in the first sections.

## Why

Lists of competitors changed from one run to the next. Every complete answer for Emirates gave the same ten names in the same order; each different list came from a run in which a Wikidata lookup timed out, was rate-limited or could not be reached ([accuracy report](MARKETMIND_FINAL_ACCURACY_REPORT.md)). On 19 December Wikidata's query service often took 15–20 seconds or failed: in 10 fresh Emirates runs on this computer, only 2 were complete ([benchmark/investigation/emirates-timeout-comparison.json](benchmark/investigation/emirates-timeout-comparison.json)). Waiting up to 30 seconds instead of 15 did not help and was not kept.

## What it does

- A successful reply from Wikidata (`query.wikidata.org` and `www.wikidata.org`) is kept in Cloudflare KV for 24 hours. Within those 24 hours, the same request is answered from the stored copy, so a busy Wikidata no longer changes the answer, and Wikidata is asked less often.
- Each copy keeps the time it was fetched. Answers say `reused_from_storage` (or `live_and_reused`) under `data_freshness`, with that time, and Wikidata citations carry it as `retrieved_at`. A copy 24 hours old or more is never used.
- Replies that report an error are never kept. A failed lookup is not kept either, so it is tried again next time.
- If the store cannot be read or written (for example past the free plan's daily write limit), MarketMind asks Wikidata as before.
- Wikipedia and every other source are still asked live.
- Without a KV binding (local tests), nothing is stored.

Code: [src/utils/store.ts](src/utils/store.ts), used by [src/utils/http.ts](src/utils/http.ts) and connected in [src/index.ts](src/index.ts). Setting: `kv_namespaces` in [wrangler.jsonc](wrangler.jsonc), for staging only. The KV namespace `marketmind-staging-wikidata` was created on Cloudflare's free plan.

## A bug found while testing, and fixed

The first staging version gave FedEx a list marked COMPLETE that was wrong (ShipShop, DoorDash, Airstream instead of DHL, Ryder and others), and could not confirm "Zomato competes with Swiggy".

Cause: copies kept in memory were made to expire one hour after the stored reply's original fetch time. For a reply stored hours earlier, the copy expired the moment it was kept. The Wikipedia title lookup keeps titles and reads them straight back, so it found none; similar articles, links between articles and introductions were then all missing, and no failure was recorded.

Fix: a copy in memory keeps the stored reply's fetch time for its label, but expires one hour from now or 24 hours after that fetch time, whichever is sooner ([src/utils/cache.ts](src/utils/cache.ts)). A test that reproduces the bug fails without the fix and passes with it ([tests/store.test.ts](tests/store.test.ts)). Rerun with the same stored replies, FedEx and Swiggy gave the same lists as live runs.

The failed run is kept as [benchmark/investigation/store-staging-before-fix.json](benchmark/investigation/store-staging-before-fix.json): 63 correct, 1 wrong (FedEx), 1 not answered.

## Tests

- Mocked tests: 230 of 230 pass, including 7 for the store (reuse with the original time, the 24-hour limit, only Wikidata replies, no error replies, a broken store, no store, the bug above).
- Type check: clean.

## Checks on staging (version `66608f74`)

- After three fresh starts of the server, Emirates was COMPLETE every time, with the same ten names, in about 1.6 seconds instead of 30–55 seconds, labelled `reused_from_storage` with the fetch time.
- FedEx, Swiggy, Emirates, Ryanair (twice) and BMW (twice): COMPLETE, and the same lists as production gives when it is complete.
- 65-question benchmark: 65 of 65 correct. It ran in two parts because this computer went to sleep during the first: questions 1–49 ([part 1](benchmark/investigation/store-staging-after-fix-part1.txt), outcomes only), then 50–65 ([part 2](benchmark/investigation/store-staging-after-fix-part2.json)). Part 2: 108 of 108 claims with a source and evidence, 70 of 70 figures found in their evidence. Cloudflare processing time for 51 calls of part 1: median 41 ms, p95 130 ms, none cut off.
- Competitor lists compared with the production run of 19 December: PepsiCo, FedEx, Mastercard, Pfizer and Talabat the same. Emirates matches every complete answer seen. Ryanair leaves out Belavia, and production now does too, so the source data changed. BMW was INCOMPLETE in the benchmark (a source failed); asked again twice it was COMPLETE and the same as production.

## Limits

(As released on production. For what the staging update of 20 December changes, see the last section.)

- The first time a question is asked, or after 24 hours, Wikidata is asked live, so a busy Wikidata can still make that answer INCOMPLETE.
- Copies are kept for 24 hours, so a change made in Wikidata can take up to a day to appear. Answers give the fetch time.
- Cloudflare's free plan allows a limited number of KV writes a day (about 1,000, not checked against current terms). Past it, replies are not kept and Wikidata is asked live.
- Stored replies are public Wikidata data, but they reflect what was searched for. They stay in your Cloudflare account and are deleted after 24 hours. Keys are hashes of the request.
- Wikipedia is not stored, so a Wikipedia failure can still change an answer; it is marked INCOMPLETE.

## Production release (20 December 2026)

1. Created the KV namespace `marketmind-production-wikidata` (free plan) and added it under `env.production` in `wrangler.jsonc`.
2. Type check clean; 230 of 230 mocked tests passed. `main` fast-forwarded to `2e10061` and pushed.
3. `npx wrangler deploy --env production` created version `ea61957f-cdcd-439f-b00c-f341f5b65bf8`.

Checks on production, with real calls:
- `tools/list`: 12 tools, open without a token, as before.
- Emirates: the first answer (Wikidata asked live) was INCOMPLETE after a Wikidata rate limit; the next was COMPLETE in 3.3 s. Eleven hours later, two answers in a row were COMPLETE and identical, the second with Wikidata `reused_from_storage` and its fetch time.
- Vodafone: COMPLETE. FedEx, asked for the first time on production: INCOMPLETE after a Wikidata timeout, and marked so.
- The store held 28 replies, all with hashed keys and at most 24 hours to expiry.

What this does and does not fix: with Wikidata stored, answers asked close together are the same. Over hours, the last places of a long list can still change, because Wikipedia is asked live and its articles and search change; Emirates' tenth place moved from Kuwait Airways to Philippine Airlines overnight, both COMPLETE. The first ask of a question, and the first after 24 hours, still depends on Wikidata answering.

### To go back

`npx wrangler rollback f8c6aca2-ac65-4e41-9adb-1b24bde85b66 --env production` restores the version without the store. The stored data then sits unused and is deleted by KV within 24 hours.

## Update: fallbacks and list changes (20 December 2026, staging only)

Two limits remained after the release: a question asked for the first time still failed when Wikidata's query service failed, and the end of a competitor list could change overnight. This work is on `marketmind-v2` and staging only. Production and `main` were not changed.

### Issue 1: first-time Wikidata failures

**What was measured.** The query service has no cache: the same query gave `x-cache: pass` every time. 24 runs of the company-facts query, 8 seconds apart, on 20 December ([benchmark/investigation/wdqs-latency-sample.json](benchmark/investigation/wdqs-latency-sample.json)): 2 were this computer's own network drops (one while it slept), leaving 22. Of those 22, 19 answered within 15 seconds, 1 more within 30 seconds, and 2 did not answer within 45 seconds. Median 2.6 s, slowest answer 21.4 s. So a longer timeout would rescue about 1 in 22 and make every failure wait longer; it was not changed (15 s, and a timed-out query is still not retried). Together with the 30-second test of 19 December, the evidence says a second route is worth more than a longer wait.

**What changed.**
1. *A second live route for company facts.* If the query service fails, the same facts are fetched from Wikidata's entity API (`www.wikidata.org`, `wbgetentities`), which answered in about a second. The same rules are applied as in the query: best rank only (preferred statements if any, otherwise normal), nothing whose end date (P582) has passed, English or multilingual names, dates written the way the query service writes them, and country codes (P297) from a dated copy of Wikidata's own list of the 261 entries that have one ([src/providers/wikidata-iso-codes.ts](src/providers/wikidata-iso-codes.ts), fetched 20 December 2026). If any part of this route fails, it gives nothing at all, so a partial result is never passed off as complete. The answer lists the query under `recovered_operations`, with the route used, and not under `failed_operations`. Code: [src/providers/wikidata-entities.ts](src/providers/wikidata-entities.ts).
2. *Stale copies as a last resort.* Stored Wikidata replies are now kept 7 days. They are still used freely for 24 hours only. From 24 hours to 7 days a copy is used only when the live request has failed (and the second route, where there is one, has failed too). The answer is then marked **STALE**, a new completeness state, with each operation and the copy's fetch time under `stale_operations`, `includes_stale_copy` under `data_freshness`, and the copy's fetch time as the citation's `retrieved_at`. A copy 7 days old or more is never used. A copy in memory built from stale data stays labelled stale and is kept only 60 seconds.
3. *Clear labels.* COMPLETE: every source answered (or a failed operation was recovered live from the same source). INCOMPLETE: a source failed and nothing replaced it. STALE: a source failed and an older stored copy was used. An error reply that could give no answer at all now says **UNAVAILABLE** instead of NO_RELIABLE_DATA, because the sources did not answer "nothing"; they did not answer.

**Not covered.** The other Wikidata queries (company categories, traits, descriptions, details) have no second route: rebuilding them from the entity API would need far more requests than one question may make. They get the stale-copy fallback only, so a first-time question can still be INCOMPLETE or UNAVAILABLE when the query service fails and no copy exists.

**Evidence.**
- Live comparison of the two routes for the 10 search candidates of Emirates, FedEx, Vodafone, Ryanair, BMW, Zomato, Netflix and Carrefour: 501 of 501 rows identical ([benchmark/investigation/facts-fallback-comparison-live.txt](benchmark/investigation/facts-fallback-comparison-live.txt), `tests/wikidata-fallback.live.ts`). The first run found one difference, in Vodafone and Netflix: Q55 (Netherlands, the constituent country) got the code NL from a name table, though Wikidata gives it no code. That is why the dated ISO list is used.
- Live, with the query service made to fail ([benchmark/investigation/wikidata-unavailable-live.json](benchmark/investigation/wikidata-unavailable-live.json), `tests/wikidata-unavailable.live.ts`): search_company for Ryanair, Zomato and Carrefour gave exactly the same results as with the query service working, COMPLETE, with the facts query listed as recovered. find_competitors for Emirates with no stored copy: an error reply marked UNAVAILABLE that names the failed category and traits queries. With copies two days old: STALE, naming the two stale operations and their fetch time, and the same ten competitors as the normal run.
- On staging (version `733b7266`), first-time questions: the query service really failed for Etihad Airways (find_competitors) and Wizz Air (search_company); both answers were COMPLETE, with the facts recovered through the entity API. Maersk and Deliveroo: COMPLETE.

### Issue 2: the Emirates list change

**Source change or instability?** A source change. Comparing the inputs of the 19 December and 20 December runs ([benchmark/investigation/emirates-similar-order-change.json](benchmark/investigation/emirates-similar-order-change.json)), the only input that differed was Wikipedia's own "more like this" search order: Kuwait Airways moved from place 42 to 45, Philippine Airlines from 46 to 42 (Korean Air 21→20, Lufthansa 26→27, SriLankan Airlines 28→26), "UPS Airlines" and "Pokémon Jet" left the 50 results and "Thai Airways International" and "Ethiopian Airlines fleet" joined. Every other input was identical. 8 repeated identical searches at one time gave identical results. MarketMind's ranking of the same data was already fixed; the source moved.

**What changed** (find_competitors, [src/tools/find-competitors.ts](src/tools/find-competitors.ts), [src/research/snapshot.ts](src/research/snapshot.ts)):
- `ranking_method` states the rule in every answer: the score formula, ties ordered by Wikidata id, scores compared to three decimals, and how medium/high and low entries are listed.
- Each competitor has `rank` and `ranking_signals` (score, Wikipedia says they compete, similar-article rank in Wikipedia's own order, shared activities, shared categories, same type, same service, article links, same country, linked pages).
- `source_snapshot` lists each source used: its URL where there is one, its fetch time where known, how many items it gave, and a fingerprint (the first 16 hex characters of a SHA-256 of the data used, written with sorted keys and without fetch times). For Wikipedia's similar articles it also gives the Wikidata ids in Wikipedia's own order.
- `changes_since_previous_answer` compares the list with the last comparable list for the same question, kept in KV for 30 days: **no_change**, **source_changed** (which sources changed, which entries were added, removed or moved, and which signals changed for them), **unexplained_change** (the list changed although every source gave the same data: that would be a MarketMind fault), **first_answer**, or **not_comparable** (a source failed or stale data was used; such lists are neither compared nor kept). Results are never forced to stay the same.

**Evidence.**
- Live record and replay ([benchmark/investigation/competitor-stability-live.json](benchmark/investigation/competitor-stability-live.json), `tests/competitor-stability.live.ts`): one real run each for Emirates, FedEx and Vodafone was recorded and replayed 5 times with every memory emptied. All 5 replays gave the same entries, the same order, the same fingerprints and no duplicates, the same as the live run; the replays after the first said `no_change`. Two fresh live runs after that also said `no_change`, with no changed source.
- That test found two faults first, both fixed: the competitor-facts fingerprint changed with the order of the list, and it included fetch times carried along with each entry. Either would have reported a source change that did not happen.
- On staging, Etihad Airways, Maersk and Deliveroo asked twice: the same lists, `first_answer` then `no_change`.
- Mocked tests replay the same data 5 times (identical), change one source (verdict `source_changed`, naming the category search and the linked-pages signal), and check that a changed list from unchanged sources is called `unexplained_change`, never a source change.

### 65-question benchmark on staging (version `733b7266`, 09:38–09:47 UTC, 20 December 2026)

65 correct, 0 wrong, 0 not answered. 356 of 356 factual claims with a source and quoted evidence; 220 of 220 figures found in their evidence, all with a period. These match production's last full run (18 December), so the changes did not reduce accuracy or citation quality. Expected competitors among the first three: 17 of 24 (18 on 18 December): PepsiCo's third name changed, and production with the old code gives the same change, so it came from the sources. Processing time: median 37 ms, p95 114 ms, none cut off. Every list difference from 18 December is explained in the [accuracy report](MARKETMIND_FINAL_ACCURACY_REPORT.md#staging-run-after-the-reliability-work-20-december-2026).

### Tests

Mocked: 249 of 249 pass (15 files), up from 230. New: stale copies (used only after a failure, labelled with the fetch time, never at 7 days, the live route preferred over a stale copy, memory copies of stale data), the entity-API route (best rank, end dates, merged entries, unknown values, dates, codes; recovered and failed cases), the STALE state, the UNAVAILABLE label, the snapshot comparison and the ranking fields. Changed on purpose, because the behaviour changed: the stored copy's KV lifetime is now 7 days (was 24 hours), and an error reply's label is now UNAVAILABLE (was NO_RELIABLE_DATA). No test was deleted, skipped or loosened.

Live: `tests/wikidata-fallback.live.ts` (8 of 8), `tests/wikidata-unavailable.live.ts` (4 of 4) and `tests/competitor-stability.live.ts` (3 of 3) passed on 20 December 2026.

### Remaining limits (staging version)

- Only the company-facts query has a second live route. The category, traits, descriptions and details queries fall back only to stored copies, so a first-time question can still be INCOMPLETE or UNAVAILABLE when the query service fails and no copy exists (shown live for Emirates).
- A STALE answer can be up to 7 days old. It is labelled, with the fetch time, and never used while Wikidata answers.
- The ISO-code list used by the entity-API route is a copy dated 20 December 2026. A country code added to or removed from Wikidata after that would differ from the query service's answer until the list is refreshed.
- The fallback costs extra requests (up to about 8) and downloads up to about 2 MB for large airline entries; on staging, Etihad Airways took 41 seconds in all on its first ask, of which the failed query used most.
- Change detection only starts after a first comparable answer; nothing from before 20 December is kept. It compares with the last kept list only, not a full history.
- Wikipedia is still asked live and not stored, so lists still change when Wikipedia changes. The answer now says so (`source_changed`) instead of changing silently.
- PepsiCo's list includes Matutano, a Frito Lay (PepsiCo) brand, because the ownership is only named through Frito Lay. That is an accuracy gap in the group check, not in this work.
- Production does not have any of this yet.

## Final engineering pass (20 December 2026, staging only)

Branch `marketmind-v2`, commits `4257d60`, `e6f4269`, `834b5b1` and the report commit after them. Staging version `d72f41a0-d303-483c-a3e7-630187db4131`. Production (`ea61957f`) and `main` were not changed. This section replaces the "Remaining limits" list above.

### 1. Second live routes by data type

Each second route is another live Wikidata or Wikipedia service that holds the same data, so its answers can be checked against the first route's. No unrelated source is used to fill a gap. An answer lists a rescued operation under `recovered_operations`, naming the route that supplied it. If the second route also fails, a stored copy (fresh for 24 hours, or older than 24 hours but under 7 days and then labelled STALE) is used. Otherwise the operation is listed as failed. When a stored copy covers the gap, the second route's own failure is not reported, so the answer is not called INCOMPLETE.

| Data | First route | Second live route | Agreement with the first route (live, 20 Dec) |
|---|---|---|---|
| Company name search | Wikidata name search (www.wikidata.org) | Wikipedia article search, which links each article to its Wikidata entry. It finds only businesses; finding nothing counts as a failure. | Tested with mocks; staging recovered Wizz Air with it |
| Company facts (country, industry, type, parent, owner, codes) | Wikidata query service | Wikidata entity API, with the same best-rank and end-date rules | 501 of 501 rows (earlier test, rerun 8 of 8) |
| Company details (founded, headquarters, employees, revenue, areas) | Wikidata query service | Wikidata entity API | 6 of 6 companies identical, in both runs |
| Category lists (companies in an industry and country) | Wikidata search servers (`haswbstatement`) | Wikidata query service, using a simpler query that it can answer in 3–16 s | Food delivery, India: identical. Telecoms, UK: 95 of 100 identical, totals 137 vs 138, order of the first 10 differs. Airline (UAE) and software (Germany): not measured, because the query service rate-limited the test |
| Descriptions used to rank a category | Wikidata query service | Wikidata search index; it reads the first 150 entries, so a longer list is marked partly ranked | Telecoms UK 100 of 100, first 10 in the same order; food delivery India identical |
| Company traits (type, industry, owner, product) | Wikidata query service | Wikidata search index. It keeps statements of every rank, so it can include outdated or less-preferred values | 227 of 243 entries identical (second run); 234 of 240 (first run). Every difference was an extra lower-rank value or a repeated label |
| Country code to Wikidata id | Wikidata search servers | **Not live**: MarketMind's copy of Wikidata's country codes, dated 2026-12-20 and named as such in the answer | 12 of 12 same |
| Industry term to Wikidata id | Wikidata search | None | – |
| Wikipedia similar articles, introductions, full text, links | Wikipedia | None; Wikipedia is also not stored | – |

Evidence: [benchmark/investigation/fallback-agreement-live.json](benchmark/investigation/fallback-agreement-live.json) (`tests/fallback-agreement.live.ts`), [benchmark/investigation/wikidata-unavailable-live.json](benchmark/investigation/wikidata-unavailable-live.json). On 20 December the fallback-agreement test passed 5 of 7. The 2 failures were the airline UAE and software Germany category checks. In those two checks, the test makes the first route (the search servers) fail with a simulated HTTP 503. The second route, the query service, then answered "rate limited" (HTTP 429, "try again in 120 seconds"), so there was nothing to compare and the simulated 503 was reported. The failures were recorded, not removed.

**First-time questions with the first route down and no stored copy.** In `tests/wikidata-unavailable.live.ts` (4 of 4 pass), the query service was made to fail and the store was empty. find_competitors for Emirates answered COMPLETE, with the same 10 names as the normal run; facts, descriptions and traits were listed as recovered, and nothing stale was used. Before this pass, the same test gave an error reply marked UNAVAILABLE. Mocked tests cover every route above in the same situation (`tests/fallbacks.test.ts`, 18 tests).

### 2. First-question time

**Cause of the 41-second Etihad case.** The query service did not answer. Each request to it waited the full 15-second timeout before anything else was tried. A competitor question asks it at several steps, one after another (facts, then categories, descriptions and traits), so the waits added up. Before this pass, only the facts step had a second route; the others then failed. In the old code, with the query service hanging, the test question took 33 s and ended in an error reply (table below).

**What changed** ([src/utils/http.ts](src/utils/http.ts), [src/data-sources/health.ts](src/data-sources/health.ts)):
- A request that has a second route waits at most 8 seconds, not 15. Requests without one keep 15 seconds, and the quick hosts keep 7.
- *Circuit breaker for the query service.* After a timeout, an "unavailable" or a rate limit, the query service is not asked again for 60 seconds. The second route or a stored copy is used directly, and the answer says why. Any success closes the breaker. Wikipedia does not get a breaker, because it has no second route.
- *Retry budget.* Once a question has run for 20 seconds, nothing is retried, so a slow question does not get slower.
- Several queries in one question already run in parallel, and identical requests within a question already share one fetch. Names found on Wikipedia are now kept for an hour, so repeated questions no longer make 1–2 Wikipedia requests.
- **Not done:** background refresh of stored copies. On the free plan, each question may make at most 50 outside requests and the sources limit request rates, so a copy is refreshed only when a question needs it after 24 hours. Sharing a fetch between separate questions is not possible in Workers.

**Measured on this computer** (`tests/latency.live.ts`; 4 companies per scenario: Etihad Airways, Wizz Air, Maersk, Deliveroo; before = commit `efa0ba9`, after = final code, second run; [benchmark/investigation/latency-before-after.json](benchmark/investigation/latency-before-after.json)). With 4 samples, the "slowest" is the closest available to a P95.

| Scenario | Before: median / slowest | After: median / slowest | Answers |
|---|---|---|---|
| First question, everything working | 15.8 s / 24.4 s | 16.4 s / 18.1 s | Before: 3 COMPLETE, 1 INCOMPLETE (Wizz Air: real traits failure). After: 4 COMPLETE (2 operations recovered). |
| Same question again, same process | 149 ms / 5,015 ms (0–7 requests) | 20 ms / 26 ms (0 requests) | all COMPLETE |
| find_competitors, query service hangs | 33.2 s / 34.6 s | 21.7 s / 27.8 s | Before: 4 of 4 error replies (UNAVAILABLE). After: 4 of 4 COMPLETE, 3 operations recovered; lists the same as the normal run in 4 of 4 (3 of 4 in the first after-run) |
| search_company, query service hangs | 18.4 s / 18.8 s | 10.9 s / 11.9 s | all COMPLETE |

The normal first question is **not** faster. Its time is set by how quickly the query service answers that minute: the same code took 6.8 s median in one run and 16.4 s in the next. The cost of the fallbacks is more outside requests when the query service hangs: 27–34 instead of 12–13, still under the 46 allowed. More data is downloaded too.

### 3. Ownership chains (PepsiCo, Frito-Lay, Matutano)

[src/research/ownership.ts](src/research/ownership.ts) follows ownership up to 4 levels, using:
- Wikidata parent (P749), subsidiary (P355) and owner (P127) statements;
- the ownership sentence in a Wikipedia introduction ("part of", "owned by", "a subsidiary of", "acquired by"…). Alliances, indexes and partnerships are ignored.

Each candidate competitor gets one role: the_company, parent_company, subsidiary, brand, operating_division, acquired_entity, same_group_affiliate or independent_company. Each link is either `verified` (a Wikidata statement, quoted) or `inferred` (a Wikipedia sentence whose company name MarketMind matched to an entry), and carries its evidence. P127 is used only to place a candidate in the company's own group, because P127 also lists shareholders such as investment funds.

Candidates in the same group are not listed as competitors; they go to `left_out` with the chain that explains why. Separate brands from separate groups are never merged: Audi, Porsche and Volkswagen stay separate entries for BMW. The company's own chain is shown under `matched_company.ownership_chain`. If a lookup failed, the chain is marked not complete and the answer says so.

| Test | Result |
|---|---|
| Mocked (`tests/ownership.test.ts`, 14 tests) | Pass. Reading ownership from Wikipedia text (Frito Lay as Matutano's owner, with the sentence; subsidiaries, divisions, brands and acquisitions told apart; alliances and indexes not taken as ownership; name matching). Direct: Frito-Lay as PepsiCo's subsidiary and PepsiCo as its parent; a brand PepsiCo owns (P127). Indirect: Matutano → Frito-Lay → PepsiCo (first link inferred, second verified); Walkers → Frito-Lay → PepsiCo (Wikidata only). Lay's as a sister brand of Walkers, not merged into it. An independent company stays independent, and a shared shareholder does not join two companies. Unknown owners looked up by name, then their own parent. A failed lookup is reported. The same chains in the same order every time. Matutano's own chain makes PepsiCo the parent company and Lay's a same-group brand |
| Live (`tests/ownership.live.ts`, 2 of 2; [benchmark/investigation/ownership-live.json](benchmark/investigation/ownership-live.json)) | Matutano: chain Matutano → Frito-Lay (inferred, Wikipedia: "since 1971 is part of multinational Frito Lay") → PepsiCo (verified, Wikidata P749); PepsiCo and Lay's left out with that chain; no competitor left, so the answer says none were found. PepsiCo: The Coca-Cola Company, Monster Beverage, Keurig Dr Pepper, all independent |
| Staging, `d72f41a0` | PepsiCo: the same three; Sabritas (a PepsiCo brand) left out as the same group |

Matutano is no longer among PepsiCo's candidates today. That is a source change (Wikipedia's similar-article results), not the new check. The new check would leave it out if it came back: that is the Matutano test. Wikidata itself has no owner statement for Matutano.

### 4. Change history

[src/research/snapshot.ts](src/research/snapshot.ts) keeps, per question, up to 20 change events in KV for 180 days. It writes only when a list changes, so an unchanged answer costs no write and no extra request. Each event holds:
- the detection time and the previous answer's time;
- the nature of the change: list changed, details changed (left out, classifications or further_candidates), or sources changed;
- a verdict: source_changed, details_changed, route_changed, unexplained_change, or changed_and_method_changed (the answer changed and MarketMind's own list method changed, for example by adding ownership chains; events recorded before P-08 call this method_changed);
- the changes in further_candidates: entries added, removed (and whether each is now listed, left out or not shown), moved, or with another confidence, evidence strength or ownership check;
- for each source: its URL, fetch time, fingerprint and item count, before and after;
- the entities added, removed or moved, with their previous and current rank;
- the changed ranking signals, as evidence.

The answer shows `history.changes_kept` and the latest 5 events. Its change report also says separately whether the answer changed (`result_changed`) and whether the method changed (`method_changed`): a new method that leaves the answer the same is `no_change` with `method_changed: true`. Tested in `tests/snapshot.test.ts`.

### 5. Country codes

The entity-API route uses a dated copy of Wikidata's 261 country codes ([src/providers/wikidata-iso-codes.ts](src/providers/wikidata-iso-codes.ts)). There are three safeguards against the copy quietly drifting from the live data:
- **Live check, without extra requests.** Whenever the query service answers a facts query, every country code in its answer is compared with the copy. Any difference is kept in KV as a correction for 30 days and is then used by the entity-API route, so the two routes give the same answer.
- **Refresh script.** [scripts/refresh-iso-codes.mjs](scripts/refresh-iso-codes.mjs) reads the list through two routes: A, the query service (best rank only, as the copy uses); B, the search index (all ranks).
  - It exits with an error if route A differs from the copy.
  - `--write` rewrites the copy only from route A, and only if A returned at least 200 entries.
  - Route B is only a cross-check, because it includes old codes such as YU and CS.
- **Run on 20 December:** route A returned 261 entries with 0 differences. Route B returned 285, every difference being a historical or lower-rank code ([benchmark/investigation/iso-codes-check.json](benchmark/investigation/iso-codes-check.json)). A rewrite gave an identical file.

The copy is used only when a live route fails, and the answer then names it with its date.

### 6. Node.js on this computer

These findings come from read-only checks; nothing was installed, uninstalled or changed.
- `C:\Program Files\nodejs\node.exe` is **v27.0.0-alpha.0.4.0**. The system PATH points to `C:\Program Files\nodejs\`. No version manager (nvm, Volta, fnm), scoop or chocolatey is installed, and there are no global npm packages.
- The Windows installer log (MsiInstaller events) shows:
  - **15 December 21:10:** Node **26.15.0** LTS installed by WinGet (`OpenJS.NodeJS.LTS`).
  - **20 December 14:49–14:50:** the **27 alpha** installed over it from `C:\Users\Soham\Downloads\node-v27.0.0-alpha.0.4.0-x64.msi`. The file was saved there at 14:47; it is validly signed by the OpenJS Foundation.
  - **14:55–15:20:** a second installer session ended with "Configuration failed", status 1602 (cancelled by the user).
- The downloaded file has no "downloaded from" mark, so the website it came from cannot be told. WinGet's logs show no Node upgrade on 20 December. Nothing in this project's work ran that installer.
- **Project needs:** wrangler needs Node ≥ 22.19, vitest ^22.12, ^24 or ≥ 26, TypeScript ≥ 16.20. An alpha is not supported by any of them; the tests pass on it, but that is not a guarantee.
- **Done in the project:**
  - `package.json` now has `engines: node >=26.15.0 <27`;
  - `.nvmrc` and `.node-version` say `26.15.0`, so a version manager picks the right version.
- **Done with your approval, 20 December 2026, about 18:55 IST:**
  - winget first refused to install 26.15.0 over the newer alpha (MSI error 1603, downgrade blocked).
  - The 27 alpha was then uninstalled (`msiexec /x`, exit 0) and Node **26.15.0** LTS installed with `winget install OpenJS.NodeJS.LTS --version 26.15.0`.
  - `node --version` now gives v26.15.0 and npm 11.21.3.
  - On it, the type check is clean, the mocked tests pass 291 of 291, and wrangler 4.173.1 runs.

### 7. 65-question benchmark on staging (`d72f41a0`, 20 December 2026)

The same 65 questions and grader, run twice:
- Run 1, about 12:35–12:41 UTC: the first run after the deploy. The new category query and the ownership lookups had no stored copies yet.
- Run 2, about 12:47–12:54 UTC.

| | Staging before this pass (`733b7266`, 20 Dec 09:38 UTC) | Run 1 | Run 2 |
|---|---|---|---|
| Correct / wrong / not answered | 65 / 0 / 0 | **65 / 0 / 0** | **65 / 0 / 0** |
| Factual claims with a source and quoted evidence | 356 of 356 | 356 of 356 | 356 of 356 |
| Figures found in their evidence / with a period | 220 / 220 of 220 | 220 / 220 | 220 / 220 |
| Expected competitors among the first three (24) | 17 | **18** | **18** |
| Completeness labels | COMPLETE 40, CONFLICTING 9, NO_RELIABLE_DATA 7, UNVERIFIED 5, INCOMPLETE 3, none 1 | the same | the same |
| Query-service failures logged | 0 | 8 (all recovered) | 5 (all recovered) |
| Time per question: median / P95 / slowest | 1.5 s / 11.7 s / 13.7 s | 1.2 s / **17.5 s** / **25.5 s** | 1.2 s / 11.5 s / 19.2 s |
| Cloudflare processing time: median / P95 / slowest | 37 / 114 / 160 ms | 34 / 189 / 256 ms | 29 / 141 / 215 ms |
| Outside requests per question: median / P95 / slowest | 9 / 15 / 20 | 11 / 20 / 23 | 9 / 16 / 23 |
| Requests to Wikidata (both hosts), whole run | 15 | 101 | 11 |
| Data downloaded per question | 66 KB | 217 KB | 65 KB |

What the numbers show:
- **Accuracy and citations are unchanged.**
- **Expected competitors in the first three rose from 17 to 18,** because PepsiCo's third name is Keurig Dr Pepper again instead of Matutano. Matutano is no longer among Wikipedia's similar articles for PepsiCo, which is a source change. The ownership check would have left it out anyway. The other 7 lists are identical to the 733b7266 run.
- **Run 1 was slower.** Each query-service timeout matches a slow answer: a fact question took 11–14 s, waiting 8 s before using the entity API. Emirates (25.5 s) and BMW (18.8 s) logged no failure; their categories, descriptions and owners were fetched for the first time with the new queries.
- **Run 2 took about as long as the earlier run, with 5 query-service failures that it recovered from.** The slowest answer, 19.2 s, was Salesforce pricing; its news search was rate-limited and one traits query timed out.
- Cloudflare processing time per question stays far below the free plan's limit. No answer was cut off, in either run.

Raw files: [benchmark/investigation/final-pass-results-staging-1.json](benchmark/investigation/final-pass-results-staging-1.json), [benchmark/investigation/final-pass-results-staging-2.json](benchmark/investigation/final-pass-results-staging-2.json), [benchmark/performance-final-pass-staging.json](benchmark/performance-final-pass-staging.json), [benchmark/performance-final-pass-staging-2.json](benchmark/performance-final-pass-staging-2.json).

### Tests

- Type check: no errors.
- Mocked tests: **291 of 291** pass, in 18 files (249 before this pass).
  - New: `tests/fallbacks.test.ts` (18), `tests/ownership.test.ts` (14), `tests/iso-codes.test.ts` (4), and history and method tests in `tests/snapshot.test.ts`.
- Changed tests, all because a second route now exists:
  - `search-company.test.ts` now also expects the Wikipedia name-search route to be tried; its time limit rose to 20 s.
  - The "category search down" mocks in `generate-report.test.ts` and `wikipedia.test.ts` now make the second route fail too, so they still test a real outage.
  - The Emirates case in `wikidata-unavailable.live.ts` used to expect an error reply. It now expects a COMPLETE answer from the second routes with nothing stale, and a separate case still checks STALE when all of Wikidata is down.

  No test was deleted, skipped or loosened.
- Live, 20 December:
  - `wikidata-unavailable.live.ts`: 4 of 4.
  - `wikidata-fallback.live.ts`: 8 of 8.
  - `competitor-stability.live.ts`: 3 of 3.
  - `ownership.live.ts`: 2 of 2.
  - `latency.live.ts`: ran; it measures and does not pass or fail.
  - `fallback-agreement.live.ts`: **5 of 7**. The 2 failures were the query service rate-limiting during the test, as described in section 1.

### Remaining limits

- Wikipedia (similar articles, introductions, full text, links) has no second route and no store. If Wikipedia still fails after its retry, find_competitors is INCOMPLETE. Lists still change when Wikipedia's results change; the answer then says `source_changed`.
- The traits fallback keeps statements of every rank, so it can add older or lower-ranked values; 93–97.5% of entries were identical.
- The category fallback is the query service, so it fails when the query service is down at the same time as the search servers.
- The descriptions fallback reads 150 entries; longer lists are marked partly ranked.
- Country codes fall back to a dated copy, not a live source. It is checked against every live answer and by the refresh script.
- With the query service failing, a question makes about twice as many requests and downloads more. The normal first question is not faster.
- Ownership links taken from Wikipedia text are inferred by name matching. A company whose ownership is stated nowhere in Wikidata or in its Wikipedia introduction is treated as independent.
- History starts on 20 December 2026 and keeps at most 20 events per question.
- Already there before this pass: "Warsaw Modlin Airport" can appear as a Wizz Air competitor (an airport, not a company).
- Production does not have any of this yet.
