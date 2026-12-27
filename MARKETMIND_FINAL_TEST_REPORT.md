# MarketMind V2: final test report

Date: 18 December 2026. Branch `marketmind-v2`. Every number here comes from a command run on this date.

## Results

| Check | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit -p .` | No errors |
| Build | `npx wrangler deploy --dry-run --env= --outdir <temp>`, then `npm run deploy:staging` | Built: 1 547.85 KiB, 304.71 KiB compressed; deployed to staging |
| Unit and component tests (**mocked**: made-up replies, no real service is contacted) | `npx vitest run --no-file-parallelism` | **223 passed, 0 failed, 0 skipped**, 12 files |
| Live tests (real World Bank) | `npx vitest run --config vitest.live.config.ts tests/providers.live.ts` | 5 passed |
| 65-question benchmark, end to end over MCP (live sources) | `node benchmark/run.mjs` against the new code | 64 correct, 1 wrong, 0 unanswered (see the [accuracy report](MARKETMIND_FINAL_ACCURACY_REPORT.md)) |
| Repeated identical questions, end to end (live sources) | 5 questions × 20 calls | 100 of 100 answered; see below |
| Same benchmark on staging after the deploy (version `27715c0a`) | `measure` script with the Cloudflare log | 64 correct, 1 wrong, 0 unanswered; 0 of 68 replies cut off |
| Production unchanged | SHA-256 of production's `tools/list` | `c809b028…45a6da`, the same as before this work |

One full run on the way failed one test ("looks further back when a country reports its trade late"). It took 405 seconds instead of about 11; at the same moment a live call in another process took 428 seconds, so the whole computer had paused. The test passed alone and in the next two full runs. It was not changed.

## Tests per file

| File | Tests | What it covers |
|---|---|---|
| tests/research.test.ts | 57 | Planning, claims, verification, calculations, growth framework, safety, sources |
| tests/reliability.test.ts | 22 | **New.** Retries, provider and operation attribution, completeness states, memory expiry and freshness, corporate groups, untrusted text |
| tests/wikipedia.test.ts | 22 | Competitor search with mocked Wikipedia and Wikidata, including failures of each |
| tests/search-company.test.ts | 22 | Company search, HTTP errors, redirects, timeouts |
| tests/world-bank.test.ts | 22 | World Bank figures and failures |
| tests/competition.test.ts | 19 | Competitor ranking rules |
| tests/sources.test.ts | 13 | Other statistics sources, fallbacks |
| tests/analyse-market.test.ts | 11 | Market analysis, sources failing together |
| tests/generate-report.test.ts | 11 | Reports |
| tests/find-competitors.test.ts | 9 | Competitor tool |
| tests/compare-companies.test.ts | 8 | Comparisons |
| tests/analyse-company.test.ts | 7 | Company profiles |

## What the brief asked to be tested, and where

| Area | Test (all mocked unless stated) |
|---|---|
| One provider failing | "names Wikidata, and not Wikipedia, when Wikidata's traits query fails"; World Bank and search tests |
| Several providers failing at once | "lists several failed providers at once"; "keeps simultaneous failures of different providers apart"; analyse-market "both sources fail" |
| Retries and backoff | "retries (mocked)" block: wait bounds and spread, three tries, success on a later try, no retry after 404 |
| Fallback | sources tests ("looks further back…"), World Bank latest-value fallback |
| Stale data | "never returns a copy after it expires" (mocked clock); "says that data was reused from memory, and when" |
| Wrong attribution | "names Wikidata when the lookup of Wikipedia titles fails"; wording tests in wikipedia tests |
| HTTP 200 with bad content | "records a reply that arrives (HTTP 200) but has the wrong shape"; "does not report a failure when no article calls the company a rival" |
| Conflicting sources, missing evidence | Completeness decision table; research tests on CONFLICTING and not-available items |
| Duplicates, parent and subsidiary, brand | "corporate groups" block; "marks companies of one corporate group…"; "counts a parent and its subsidiary as one competitor"; compare_companies refuses the same entry twice |
| Competitor relevance | competition and wikipedia tests ("leaves out lookalikes, people, investors and the same group") |
| Calculations | research tests on market size and growth |
| Citation to claim | Benchmark checks each figure appears in its quoted evidence: 220 of 220 |
| Identical repeats | Repeat test below; "gives the same groups whatever order the companies arrive in" |
| Different industries and countries | Benchmark: 13 companies, 11 countries, 8 competitor questions across industries |
| Malformed input | Input schema tests in each tool's tests |
| Timeouts | search-company timeout tests |
| Security and prompt injection | "drops text aimed at AI apps…"; safety tests; "names every failed provider in a tool's error reply" (no internal detail leaks) |

## Changed tests

No test was deleted or skipped. Two expectations were changed on purpose because the behaviour changed: a server error is now tried 3 times (was 2), and failure messages now name the provider ("Wikidata failed during the category search" instead of "category search failed"), which makes those tests stricter. The test mock for Wikipedia search was corrected to leave out `pages` when nothing is found, as the real service does.

## Repeated identical questions (live sources, new code)

Each question was asked 20 times in a row against the local server. "Same answer" compares the whole answer except times and freshness.

| Question | Answered | Different answers | Completeness |
|---|---|---|---|
| find_competitors Vodafone | 20/20 | 1 | COMPLETE 20 |
| find_competitors Swiggy | 20/20 | 1 | INCOMPLETE 20 (false failure F12, fixed afterwards; re-check: COMPLETE) |
| company_financials Nike 2024 | 20/20 | 1 | COMPLETE 20 |
| analyse_market steel, India | 20/20 | 2 (19 + 1) | COMPLETE 19, INCOMPLETE 1 (IMF failed 3 times in that call) |
| verify_claims (2 claims) | 20/20 | 2 (16 + 4) | CONFLICTING 16, INCOMPLETE 4 (World Bank timed out in those calls) |

Every answer that differed from the others was marked INCOMPLETE and named the failed source. No answer changed while claiming to be complete. A first attempt at this test was interrupted by the computer pausing and a Wikidata outage, and was restarted on a fresh server.

## Update, 20 December 2026: fallbacks and list changes (staging only)

Branch `marketmind-v2`, commit `421f3f9` and later; staging version `733b7266`. Details in [MARKETMIND_WIKIDATA_STORE.md](MARKETMIND_WIKIDATA_STORE.md).

| Check | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit -p .` | No errors |
| Mocked tests | `npx vitest run --no-file-parallelism` | **249 passed, 0 failed, 0 skipped**, 15 files (230 before this work) |
| Live: entity-API fallback against the query service | `npx vitest run --config vitest.live.config.ts tests/wikidata-fallback.live.ts` | 8 of 8; 501 of 501 rows identical |
| Live: query service made to fail | `... tests/wikidata-unavailable.live.ts` | 4 of 4 |
| Live: record once, replay 5 times, then ask live again | `... tests/competitor-stability.live.ts` | 3 of 3 (Emirates, FedEx, Vodafone) |

What the brief for this work asked, and where it is checked:

| Asked | Where |
|---|---|
| First-time questions with Wikidata available and unavailable | Live: `wikidata-unavailable.live.ts`; staging: Etihad Airways and Wizz Air recovered from real query-service failures; mocked: "fetches the same facts from the entity API…", "reports both failures…" |
| Cache expiry and the next retrieval | Mocked: "asks Wikidata again, and uses its reply, once a copy is 24 hours old"; "never uses a copy 7 days old or more"; "keeps a copy in memory built from stale data for one minute only"; the source-change test moves the clock past 24 hours |
| Fallback behaviour | Mocked: "uses a copy 1 to 7 days old only when Wikidata fails…", "prefers a live fallback…", "falls back to a stale copy when the live fallback fails too…"; live: Emirates STALE from a two-day-old copy |
| Repeated identical list questions on the same source snapshot | Live record-and-replay test; mocked "gives identical entries, order and fingerprints when the same source data is read five times" |
| Entries, order and duplicates compared | Both of the above compare entries, ranks, signals and fingerprints, and check for duplicate ids |
| Real source changes told apart from extraction instability | Mocked: "names the source that changed…" (source_changed), "flags a changed list from unchanged sources as unexplained…"; live: fresh runs after replays said no_change |

Changed tests: two expectations changed because the behaviour changed on purpose. The stored copy's KV lifetime is now 7 days (was 24 hours); the 24-hour limit on using a copy freely is still tested. An error reply's label is now UNAVAILABLE (was NO_RELIABLE_DATA); the test still checks every failed provider and operation, and now also that NO_RELIABLE_DATA is not used. The completeness test now covers seven states (STALE added). No test was deleted, skipped or loosened.

## Update, 20 December 2026: final engineering pass (staging only)

Branch `marketmind-v2`, commits `4257d60`, `e6f4269` and `834b5b1`; staging version `d72f41a0`. Details in [MARKETMIND_WIKIDATA_STORE.md](MARKETMIND_WIKIDATA_STORE.md#final-engineering-pass-20-december-2026-staging-only).

| Check | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit -p .` | No errors |
| Mocked tests | `npx vitest run --no-file-parallelism` | **291 passed, 0 failed, 0 skipped**, 18 files (249 before this pass) |
| Live: query service made to fail | `npx vitest run --config vitest.live.config.ts tests/wikidata-unavailable.live.ts` | 4 of 4 |
| Live: entity-API route against the query service | `... tests/wikidata-fallback.live.ts` | 8 of 8 |
| Live: record once, replay 5 times | `... tests/competitor-stability.live.ts` | 3 of 3 |
| Live: ownership chains | `... tests/ownership.live.ts` | 2 of 2 (Matutano, PepsiCo) |
| Live: each second route against its first route | `... tests/fallback-agreement.live.ts` | **5 of 7**. The airline UAE and software Germany category checks failed: with the first route made to fail on purpose, the query service (the second route) answered "rate limited" (HTTP 429), so the two routes could not be compared |
| Live: time to answer, before and after | `... tests/latency.live.ts` | Measured, not pass or fail; see the store report |

New mocked tests: `tests/fallbacks.test.ts` (18), `tests/ownership.test.ts` (14), `tests/iso-codes.test.ts` (4), and two in `tests/snapshot.test.ts` (history, and method_changed). They cover every second route with the first route down and no stored copy; the 8-second limit for requests that have a second route; the circuit breaker, and that Wikipedia has none; the 20-second retry budget; STALE when the second route fails but a copy exists; both failures reported when nothing helps; direct and indirect ownership (PepsiCo, Frito-Lay, Matutano, Walkers, Lay's); country-code drift; and change history.

Changed tests, all because a second route now exists:
- `search-company.test.ts`: the "name search fails" case now also checks that the Wikipedia route was tried. Its time limit rose from 5 s to 20 s, because that route adds simulated waits.
- `generate-report.test.ts` and `wikipedia.test.ts`: the "category search down" mocks now make the second route fail as well, so they still test a real outage. `wikipedia.test.ts` also models the search-index route.
- `wikidata-unavailable.live.ts`: the Emirates case used to expect an error reply. It now expects an answer from the second routes, with nothing stale. The all-of-Wikidata-down case still expects STALE.

No test was deleted, skipped or loosened. `analyse-company.test.ts` was not changed; it caught a bug in the new details route, where a reply missing the entry was read as "no data". That bug is fixed.

## How to run the tests

```
npm install
npx tsc --noEmit -p .
npx vitest run --no-file-parallelism
npx vitest run --config vitest.live.config.ts tests/providers.live.ts
```
