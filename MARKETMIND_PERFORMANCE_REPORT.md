# MarketMind performance report

This file is written by `node benchmark/write-performance.mjs` from two measured runs. Both put the same 65 questions to the staging server on Cloudflare's free plan, each starting with a freshly deployed server, while Cloudflare's own log recorded every request.

- **Before:** 2026-12-18 05:45 UTC, the version with brand fixes and request counters only.
- **After:** 2026-12-18 06:07 UTC, with the changes listed below.

Outside sources answer at different speeds from one hour to the next, so waiting times vary between runs even without any change. Processing time is measured by Cloudflare and is what the free plan's limit of 10 ms applies to.

## Accuracy and evidence

| Measure | Before | After | Change |
| --- | --- | --- | --- |
| Correct answers | 64 of 65 | 64 of 65 | same |
| Wrong answers | 1 | 1 | same |
| Not answered | 0 | 0 | same |
| Factual claims returned | 354 | 356 | +1% |
| Citation coverage: claims with a source and quoted evidence | 100.0% | 100.0% |  |
| Citation precision: figures found in their own evidence | 100.0% | 100.0% |  |
| Unsupported claims | 0 | 0 |  |
| Figures with a reporting period | 218 of 218 | 220 of 220 |  |

## Speed

| Measure | Before | After | Change |
| --- | --- | --- | --- |
| Processing time per request, mean | 43 ms | 44 ms | +2% |
| Processing time per request, median | 23 ms | 26 ms | +13% |
| Processing time per request, 95th percentile | 117 ms | 123 ms | +5% |
| Processing time per request, highest | 178 ms | 158 ms | -11% |
| Replies cut off by Cloudflare | 0 | 0 | n/a |
| Time to answer a question, mean | 3.5 s | 4.8 s | +39% |
| Time to answer a question, median | 1.7 s | 2.2 s | +25% |
| Time to answer a question, 95th percentile | 13.5 s | 16.7 s | +24% |

## Requests and memory

| Measure | Before | After | Change |
| --- | --- | --- | --- |
| Outside requests per question, mean | 12 | 11 | -8% |
| Outside requests per question, 95th percentile | 23 | 23 | 0% |
| Outside requests in total | 792 | 743 | -6% |
| Data downloaded per question | 119 KB | 120 KB | +1% |
| Memory reuse: lookups answered from memory | 57.2% | 56.8% |  |

| Source | Requests before | Requests after |
| --- | --- | --- |
| www.wikidata.org | 98 | 99 |
| query.wikidata.org | 119 | 117 |
| data.sec.gov | 95 | 96 |
| en.wikipedia.org | 133 | 133 |
| api.worldbank.org | 213 | 157 |
| rplumber.ilo.org | 39 | 41 |
| api.imf.org | 22 | 23 |
| comtradeapi.un.org | 2 | 4 |

## What changed

| Change | Why | Effect on answers |
| --- | --- | --- |
| Data kept in memory now carries the time it was really fetched, and answers say when data was reused | Figures built from a copy up to 12 hours old were dated as if just fetched, which presented cached data as live | Dates are now correct. Nothing else changes |
| News is kept for 15 minutes instead of 12 hours | Headlines are time-sensitive | Newer headlines |
| The World Bank is asked for the year in question first, and for its latest figure only if that fails | For a question about 2023, the latest figure is usually for 2024 or 2025, so that request was wasted | The same figures, from fewer requests. The fallback for a busy World Bank is kept |
| A fixed table of country names | Building it took about 40 ms on each new copy of the server, measured on this computer | None. The table was made with the same rules |
| Results kept for reuse: competitor sentences for each text, the search pattern for each name, number formatters and country lookups | The same texts are checked many times while looking for competitors | None. They are pure results of the same input |
| The slowest competitor pattern is skipped in sentences without the words "and other" | It can only match there | None |

## What was looked at and left alone

- **Combined World Bank requests.** One request for all figures would save more, but the World Bank's combined requests hung when tested in December 2026, so separate requests were kept for reliability.
- **Fewer sources or fewer checks.** Not done. Every source check that the benchmark relies on is still made.
- **AI model calls and databases.** MarketMind uses neither, so there is nothing to optimise.
- **Duplicate requests.** Parts of one answer that need the same thing already share one request, and data is kept in memory for later questions. Cloudflare does not let two different callers share a request that is still running.
- **Background processing.** Cloudflare's free plan stops work soon after the reply is sent, and MarketMind has no storage to hold a result for later, so long research cannot be finished in the background. Not done.
- **Web searches.** Wikipedia's search is only added when Wikidata's search finds no business by that name.

## Why answers took longer in the second run

Questions about country figures, the only ones that the World Bank change affects, took 1.1 seconds on average before and 1.2 seconds after. The large differences are in questions that wait for the SEC and Wikipedia: checking "Zomato competes with Swiggy" took 3.7 seconds before and 45 seconds after, while "What was Nike's revenue in 2024?" went from 18.4 to 3.1 seconds. None of the changes alter those requests, so these differences come from how quickly the sources answered at the time. The waiting times of the two runs cannot be compared closely.

## Conclusion

Accuracy and citations did not change, and the World Bank was asked about a quarter less often. Processing time did not fall. The changes removed costs that the profile on this computer showed, but they were not what costs time on Cloudflare.

On Cloudflare, processing time follows the amount of data read from sources: across the 65 questions, the correlation between the two was 0.84. The most expensive questions are about competitors, which read 250 to 800 KB of Wikipedia and Wikidata text. Reading less would mean looking at less evidence, which would put accuracy at risk, so it was not done.

No reply was cut off in either run, but processing time still passes the free plan's limit of 10 ms for most questions, so cut-offs remain possible, as seen on 18 December 2026. Two options are left: reading less text for competitors, measured carefully against the benchmark, or Cloudflare's Workers Paid plan, which allows much more processing time and costs money.
