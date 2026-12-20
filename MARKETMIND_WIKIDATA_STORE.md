# MarketMind: stored Wikidata replies

Date: 19–20 December 2026. Running on staging since 19 December, and **on production since 20 December 2026** (version `ea61957f`, `main` at `2e10061`), with your approval. Staging and production each have their own store.

## Why

Lists of competitors changed from one run to the next. Every complete answer for Emirates gave the same ten names in the same order; each different list came from a run in which a Wikidata lookup timed out, was rate-limited or could not be reached ([accuracy report](MARKETMIND_FINAL_ACCURACY_REPORT.md)). On 19 December Wikidata's query service often took 15–20 seconds or failed: in 10 fresh Emirates runs on this computer, only 2 were complete ([benchmark/investigation/emirates-timeout-comparison.json](benchmark/investigation/emirates-timeout-comparison.json)). Waiting up to 30 seconds instead of 15 did not help and was not kept.

## What it does

- A successful reply from Wikidata (`query.wikidata.org` and `www.wikidata.org`) is kept in Cloudflare KV for 24 hours. Within those 24 hours, the same request is answered from the stored copy, so a busy Wikidata no longer changes the answer, and Wikidata is asked less often.
- Each copy keeps the time it was fetched. Answers say `reused_from_storage` (or `live_and_reused`) under `data_freshness`, with that time, and Wikidata citations carry it as `retrieved_at`. A copy 24 hours old or more is never used.
- Replies that report an error are never kept. A failed lookup is not kept either, so it is tried again next time.
- If the store cannot be read or written (for example past the free plan's daily write limit), MarketMind asks Wikidata as before.
- Wikipedia and every other source are still asked live.
- Production has no KV binding, so it stores nothing.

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
