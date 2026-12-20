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
