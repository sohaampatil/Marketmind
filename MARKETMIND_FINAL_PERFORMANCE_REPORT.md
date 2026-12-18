# MarketMind V2: final performance report

Date: 18 December 2026. Only measured numbers are given. Where a comparison is not fair, this says so.

## What was measured, and where

| Run | Code | Where | Tool calls with server-side figures |
|---|---|---|---|
| A. Staging, this morning (06:07 UTC) | Just before commit `c1f720e` | Cloudflare staging | 65 of 65 (Cloudflare log) |
| B. Before (11:39 UTC) | `5489c39`, staging version `3ab5a3b7` | Cloudflare staging | 5 of 65 (the log connection dropped) |
| C. After (12:10 UTC) | `03c3e0e`, plus F11 from mid-run | Wrangler's local Worker runtime on this computer | 69 of 69 (local server log) |

Run C could not be on Cloudflare because staging could not be updated (see [deployment readiness](MARKETMIND_DEPLOYMENT_READINESS.md)). It reached the same live public sources over this computer's network, which was slow and unstable all day (7–12 s just to reach some sites, and several dropped connections).

## Time per question (as seen by the benchmark client, 65 questions)

| | A. Staging, morning | B. Staging, before | C. Local, after |
|---|---|---|---|
| Mean | 3 460 ms | 10 184 ms | 8 805 ms |
| Median | 1 723 ms | 4 950 ms | 4 022 ms |
| p95 | 13 528 ms | 30 655 ms | 35 998 ms |
| Slowest | 18 635 ms | 57 990 ms | 58 553 ms |

Runs B and C were made in the same afternoon under the same bad network and are about the same: the median is 19% lower after, the p95 17% higher. Run A shows what the same questions take on a good day. **These differences are dominated by the network and the public sources, not by MarketMind's code**, so no speed-up or slow-down is claimed.

## Processing time on Cloudflare (CPU)

From run A (65 calls): mean 43 ms, median 23 ms, p95 117 ms, max 178 ms. Run B has only 5 calls (mean 59 ms, median 45 ms). The new code adds a small amount of work per answer (building the completeness record, reading the failure list, grouping companies). It was **not** measured on Cloudflare after the change, because it could not be deployed. The earlier investigation found that most processing time is spent preparing freshly started server copies (145–153 ms), not in research code ([MARKETMIND_PERFORMANCE_INVESTIGATION.md](MARKETMIND_PERFORMANCE_INVESTIGATION.md)). This must be measured after the staging deployment.

## Outside requests and memory reuse

| | A. Staging, morning (65 calls) | C. Local, after (68 calls answered) |
|---|---|---|
| Outside requests per tool call | mean 12, median 12, p95 23, max 32 | mean 9, median 11, p95 22, max 27 |
| Total outside requests | — | 624 |
| Reuse of data kept in memory | 57.2% of lookups | 61.9% (2 344 of 3 787 lookups) |
| Data downloaded per tool call | — | 89 KB |

The request budget is 46 per tool call; the highest seen was 27. The new retry policy can add requests only when a source fails: at most 2 more for a dropped connection or server error, and 1 more for a timed-out quick lookup.

By host in run C: World Bank 128, Wikipedia 119, Wikidata SPARQL 90, Wikidata API 76, SEC 62, ILOSTAT 25, IMF 12, Comtrade 4.

## AI time

None. MarketMind does not call an AI model; `ai_ms` is 0 in every timing record.

## Worst-case waiting after failures

| Situation | Before | After |
|---|---|---|
| Server error or dropped connection | 2 tries, 500 ms apart | 3 tries, about 200–400 ms then 400–800 ms apart |
| Quick Wikidata or Wikipedia lookup that times out (7 s each) | 2 tries | 2 tries (a third try was tried, and removed because one step could then wait about 22 s) |
| Rate limited | Retried only if the source asks for 3 s or less | Same |

## Repeated identical questions

See [the test report](MARKETMIND_FINAL_TEST_REPORT.md): each of 5 questions was asked 20 times.

## Raw files

[benchmark/performance-after.json](benchmark/performance-after.json) (run A), [benchmark/performance-main-before.json](benchmark/performance-main-before.json) (run B), [benchmark/performance-main-after-local.json](benchmark/performance-main-after-local.json) (run C; its request and memory figures above were counted from the local server log, because there is no Cloudflare log for a local run).
