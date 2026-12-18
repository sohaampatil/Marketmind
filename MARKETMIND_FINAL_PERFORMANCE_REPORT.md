# MarketMind V2: final performance report

Date: 18 December 2026. Only measured numbers are given. Where a comparison is not fair, this says so.

## Runs

| Run | Code | Where | Time (UTC) | Calls with Cloudflare figures |
|---|---|---|---|---|
| A | Just before commit `c1f720e` | Staging | 06:07 | 65 of 65 |
| P | `5489c39` (the previous staging version) | Staging | ~10:30 | 46 (part of a run, from the performance investigation) |
| B | `5489c39`, version `3ab5a3b7` | Staging | 11:39 | 5 of 65 (the log connection dropped) |
| C | `03c3e0e` plus F11 | Wrangler's local runtime on this computer | 12:10 | none (local log only) |
| **D** | **`376639d` (final), version `27715c0a`** | **Staging** | **16:03** | **68 of 68** |
| **E** | **same code, version `f8c6aca2`** | **Production** | **19:11** | **65 of 65** |
| **F** | **same code, version `f8c6aca2`, new UAE reference** | **Production** | **23:17** | **66 of 66** |

All runs use the 65-question benchmark against the live public sources. The network on this computer was very slow from about 11:00 to 15:00 UTC, which affects runs B and C.

## Time per question (as seen by the benchmark client)

| | A (morning) | B (before, slow network) | C (local, slow network) | **D (after, staging)** | **E (production)** |
|---|---|---|---|---|---|
| Mean | 3 460 ms | 10 184 ms | 8 805 ms | **5 431 ms** | **5 233 ms** |
| Median | 1 723 ms | 4 950 ms | 4 022 ms | **2 577 ms** | **2 516 ms** |
| p95 | 13 528 ms | 30 655 ms | 35 998 ms | **17 835 ms** | **16 298 ms** |
| Slowest | 18 635 ms | 57 990 ms | 58 553 ms | **34 324 ms** | **42 947 ms** |

Most of this time is spent waiting for public sources (Cloudflare's own measure of time per call in run D: median 2 015 ms, of which processing is under 0.2 s). The differences between runs follow the network and the sources' load at the time, so no speed-up or slow-down of the code is claimed from them.

## Processing time on Cloudflare (CPU)

| | P: `5489c39` | **D: final** |
|---|---|---|
| All calls | n=46, mean 53, median 40, p95 116 ms | n=68, mean 59, median 47, p95 174 ms |
| Freshly started server copies | n=13, mean 83, median 81 ms | n=12, mean 78, median 62 ms |
| Reused copies, `research_question` | n=18, mean 46, median 35 ms | n=38, mean 64, median 47 ms |
| Reused copies, `verify_claims` | n=15, mean 35, median 23 ms | n=15, mean 38, median 20 ms |
| Replies cut off by Cloudflare | — | **0 of 68** |

On production (run E): all 65 calls, mean 51, median 38, p95 128, max 167 ms; **0 of 65 cut off**. Run F, a second production run: time per question mean 5 258, median 1 475, p95 22 717, slowest 27 501 ms; processing on Cloudflare mean 21, median 11, p95 76, max 94 ms over 66 calls, **0 cut off**; 9 outside requests per call on average; 61.3% of lookups reused data kept in memory. Its processing figures are lower than in E; more reuse of data in memory explains part of that, and Cloudflare's own measurement varies between runs, so treat the difference with care. E has one call per question; D's 68 include questions the benchmark asked again after a busy source.

The new code costs about 12 ms more at the median for `research_question` on a reused server copy. That is likely the extra work to build the completeness record and the corporate groups, and larger replies. `verify_claims` and fresh copies show no increase. Run P covered only part of the question set, so the size of the increase is approximate. The free plan's nominal limit is 10 ms; every version since the first exceeds it and relies on Cloudflare enforcing it loosely, as recorded in the first audit (problem 16). No reply was cut off in run D.

## Outside requests and memory reuse

| | A (65 calls) | **D (68 calls)** |
|---|---|---|
| Outside requests per tool call | mean 12, median 12, p95 23, max 32 | mean 11, median 11, p95 23, max 27 |
| Total outside requests | — | 715 |
| Reuse of data kept in memory | 57.2% | 57.8% (2 226 of 3 852 lookups) |
| Data downloaded per tool call | — | 108 KB |

The request budget is 46 per tool call; the highest seen was 27. The new retry policy adds requests only when a source fails: at most 2 more after a dropped connection or server error, 1 more after a timed-out quick lookup.

By host in run D: World Bank 164, Wikipedia 123, Wikidata SPARQL 106, Wikidata API 90, SEC 85, ILOSTAT 40, IMF 22, Comtrade 4, GDELT 1.

## AI time

None. MarketMind does not call an AI model; `ai_ms` is 0 in every timing record.

## Worst-case waiting after failures

| Situation | Before | After |
|---|---|---|
| Server error or dropped connection | 2 tries, 500 ms apart | 3 tries, about 200–400 ms then 400–800 ms apart |
| Quick Wikidata or Wikipedia lookup that times out (7 s each) | 2 tries | 2 tries (a third was tried and removed, because one step could then wait about 22 s) |
| Rate limited | Retried only if the source asks for 3 s or less | Same |

## Repeated identical questions

See [the test report](MARKETMIND_FINAL_TEST_REPORT.md): 5 questions asked 20 times each.

## Raw files

[benchmark/performance-after.json](benchmark/performance-after.json) (A), [benchmark/performance-main-before.json](benchmark/performance-main-before.json) (B), [benchmark/performance-main-after-local.json](benchmark/performance-main-after-local.json) (C), [benchmark/performance-main-after.json](benchmark/performance-main-after.json) (D). Per-call processing times for runs P and D: [benchmark/investigation/cloudflare-cpu-before-after-final.json](benchmark/investigation/cloudflare-cpu-before-after-final.json).
