# MarketMind extraction test

This file is written by `node benchmark/write-extraction.mjs`. It reports one experiment on the `marketmind-v2` branch and the staging server: reading less data for competitor research. Production and the `main` branch were not touched.

## Result in short

**The change was reverted.** It cut the data downloaded per competitor question by 58% and research quality stayed the same, but processing time did not improve meaningfully. The rule for this test was to keep a change only if quality stays comparable *and* processing improves, so it was not kept. The staging server runs the previous code again.

## What was measured first

The plan was to read less of each Wikipedia article. Measuring the downloads first showed that articles are a small part:

| Download (old code) | Pfizer | Salesforce |
| --- | --- | --- |
| Company facts from Wikidata | 137 KB | 252 KB |
| Lists of companies in the same industry (Wikidata) | 142 KB | 215 KB |
| Company traits (Wikidata) | 79 KB | 77 KB |
| The company's full Wikipedia article | 49 KB | 25 KB |
| Wikipedia introductions of possible rivals | 22 KB | 21 KB |
| Everything else | 36 KB | 47 KB |
| **Total** | **465 KB** | **637 KB** |

The full article is the evidence for "X competes with Y" statements, and the code already looks only at sentences about competition, so it was kept whole. Most of the data was Wikidata's reply format, which repeats the type and language of every single value. The same query sent as CSV instead of JSON came back as 21,428 bytes instead of 92,894, with all 153 rows identical and in the same order.

## What was changed and tested

Wikidata was asked for CSV instead of JSON, and a small reader turned the reply back into exactly the rows the rest of the code already used. Nothing was cut: every fact, source link, date and the existing limits stayed the same. An earlier version that grouped the rows was dropped, because it changed the order of facts.

### Same answers on real data

24 companies were researched with the old and the new code, one run straight after the other:

- Company facts: identical for all 22 companies that both runs answered (2 skipped: Wikidata timed out or was limiting requests during one of the two runs). Wikidata returns facts in a different order from one run to the next, so they were compared as sets.
- Competitor lists: identical for 20 of 23. The others:
  - Mastercard: Wikipedia could not be reached during the new run, and the answer said so.
  - Burger King: The old code also gives different lists from run to run: 6 names in 2 runs, 10 names in 2 runs.
  - L'Oréal: Two extra low-confidence names (Bluemercury, Tarte Cosmetics) in 2 of 4 runs of changed code and 0 of 4 runs of the old code; the cause was not isolated.
- Industry lists: Airlines in Germany: 50 of 50 the same. Pharmaceutical companies worldwide and in the US: 98 of 100 the same; the others are tied on popularity at the 100th place, which also changes between runs of the old code.

## Staging benchmark: the same 24 competitor questions before and after

These are every competitor question from the main set and both later sets, asked on the staging server while Cloudflare's log recorded each request.

- **Before:** 2026-12-18 07:23 UTC, the previous code.
- **After:** 2026-12-18 08:07 UTC, with CSV replies.

| Measure | Before | After | Change |
| --- | --- | --- | --- |
| Correct answers | 21 of 24 | 21 of 24 | same |
| Wrong answers | 3 | 3 | same |
| Questions with the same outcome |  | 24 of 24 |  |
| Expected rivals among the first three named (competitor identification) | 42 of 72 | 42 of 72 | same |
| Factual claims returned | 145 | 148 | +2% |
| Citation coverage: claims with a source and quoted evidence | 100% | 100% |  |
| Unsupported claims | 0 | 0 |  |
| Data downloaded per question | 364 KB | 154 KB | -58% |
| Requests per question | 21 | 20 |  |
| Processing time, mean (Cloudflare) | 112 ms | 107 ms | -4% |
| Processing time, median | 108 ms | 109 ms | +1% |
| Processing time, slowest 5% | 181 ms | 176 ms | -3% |
| Answers cut off by the free plan's limit | 0 | 0 |  |
| Waiting time, mean (Cloudflare) | 7.5 s | 14.4 s | +92% |

Citation precision (figures found in their own evidence) does not apply: competitor answers contain no figures.

The text sent to the AI app did not change, because the answers were the same. "Token consumption" on the server side is the data downloaded, shown above.

## Why processing did not improve

To separate the server's own work from waiting, every reply was recorded once and then replayed with no network, six times each:

| Company | Old code | CSV code |
| --- | --- | --- |
| Pfizer | 465 KB, 28–48 ms | 192 KB, 24–50 ms |
| Salesforce | 637 KB, 26–39 ms | 219 KB, 29–40 ms |
| Burger King | 384 KB, 23–29 ms | 173 KB, 23–31 ms |

Less than half the data takes the same time to process, so reading the replies is a very small part of the work. This test did not measure where the rest goes: the server's own checks take about 25–50 ms here, and Cloudflare reports about 110 ms, so part of the time is spent outside the research code (the follow-up below measured it). The earlier finding that processing time rises with the amount downloaded was a correlation: questions about large companies download more *and* have more possible rivals to check.

The longer waiting time in the second run was not caused by CSV. Asking Wikidata the same kind of query in both formats, alternating, gave a median of 1200 ms for JSON and 1285 ms for CSV, with very slow replies in both formats and one refusal. Wikidata was slow and refused some requests throughout these tests.

## Follow-up: where the 110 ms goes, and changing competitor lists

A later investigation measured both questions this test left open. The full report, with every measurement, is [MARKETMIND_PERFORMANCE_INVESTIGATION.md](MARKETMIND_PERFORMANCE_INVESTIGATION.md). In short:

- **The gap between ~35 ms and ~110 ms is preparation work in freshly started copies of the server**, not the research steps. In 11 of 25 competitor requests on staging (24 questions and one retry), Cloudflare started a new copy. Those used 153 ms of processing on average, against 76 ms on copies that had already answered a question. That explains why reading less data did not help.
- **One slow step was fixed:** checking for company names built a new text pattern for every name (1.3 ms each). Hilton's question dropped from 176–214 ms to 38–44 ms on this computer, with byte-identical answers. Cloudflare's average stayed about the same (112 ms before, 110 ms after), because fresh copies vary more than the saving.
- **Competitor lists are now the same for the same data**, and an answer says `completeness: "incomplete"` and names the failed source when a source does not answer. The six-competitor Burger King list was a failed Wikipedia check that the old answer did not mention.

## Requirements

- Relevant sections first, irrelevant text removed, enough context kept: the code already reads only sentences about competition from each article. Wikidata's repeated formatting was the removable "boilerplate".
- Source links, dates and evidence: unchanged. Every row arrived identical.
- More sources when evidence is short: unchanged. The existing fallbacks stay.
- Figures, statistics and methods never cut: nothing was cut.
- Missing information named: unchanged. Answers still list what was not found.

## What is kept

- Benchmark set `BENCHMARK_SET=competitors` in `benchmark/run.mjs`, which asks all 24 competitor questions.
- The measurements behind this report, in the `benchmark` folder.
