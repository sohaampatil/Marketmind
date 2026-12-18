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
