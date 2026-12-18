# MarketMind performance investigation

This report covers two problems, investigated on the `marketmind-v2` branch and the staging server on 18 December 2026. Production and the `main` branch were not touched. Every number below was measured. The raw measurements are in [benchmark/investigation/](benchmark/investigation/).

1. Cloudflare reports about 110 ms of processing per competitor question, while the research code takes about 25–50 ms.
2. Competitor lists changed from run to run: Burger King had six competitors in some runs and ten in others.

## Result in short

- **Processing time:** the extra time is real work, not waste, and it is mostly not in the research steps. **About half of all questions land on a freshly started copy of the server.** That copy has to prepare its code and text patterns first, which costs about twice as much processing: on average **153 ms** on a fresh copy against **76 ms** on a copy that has already answered a question. When every source reply is already in memory, the same question takes **14–17 ms**. Waiting for Wikidata and Wikipedia makes up nearly all of the time a person waits (median 9.2 s); processing is about 1% of it.
- One real slow spot was found and fixed. It made Hilton's question take 176–214 ms instead of 38–44 ms on this computer; answers stay byte-for-byte the same. On Cloudflare the average did not measurably change (112 ms before, 110 ms after), because fresh copies dominate the figure.
- **Changing competitor lists:** two causes. (a) When one source failed, the list silently shrank: Burger King's six-competitor list happens exactly when the Wikipedia links check fails, and nothing said so. (b) Wikidata returns rows in a random order, and the code relied on that order in several places. Both are fixed. With the same data, every company now gives one identical answer in 20 out of 20 runs; before, five of six companies gave 20 different answers.
- Accuracy and citations did not drop: 21 of 24 competitor questions correct before and after (in the last run, 3 questions were lost to connection drops on this computer and were correct when asked again), citation coverage 100%, no unsupported claims. On the 65-question main benchmark, the same one question is wrong as before, and every figure still has its period.

## Issue 1: where the processing time goes

### Four different times

| Time | What it is | Competitor question (24-question staging run) |
| --- | --- | --- |
| Cloudflare processing (CPU) time | Time the server's processor spends on this request. This is the "~110 ms". | mean 110 ms, median 119 ms, 95th percentile 207 ms |
| Worker duration (wall time) | Time from the request arriving at Cloudflare to the answer leaving, including waiting | median 9.2 s |
| Outside waiting | Time spent waiting for Wikidata, Wikipedia and the SEC | almost all of the duration: 17–23 outside requests per question |
| Time the person waits | Measured by the client: duration plus internet travel both ways | median 10.3 s |

So of a 10-second wait, about 0.1 s is processing. The rest is waiting for free public data services.

### The phases of one request

Cloudflare stops the server's clock while it is working: the clock only moves while the server waits for something. So timings measured *inside* a Cloudflare Worker show waiting, not processing. The new log line proves it: on staging, every phase read 0 ms except the waiting. To time the phases, the same server code was run on this computer, with the same outside replies replayed from a recording, through the server's real entry point:

| Phase | Pfizer, repeated | Hilton, repeated | Burger King, first request in a fresh process |
| --- | --- | --- | --- |
| 1. Request arrival and access check | 0.0–0.3 ms | 0.0–0.1 ms | 0.6–1.3 ms |
| 2–3. Reading the request and setting up the MCP server | 0.7–1.6 ms | 0.7–2.8 ms | 5–10 ms |
| 4. Reading and checking the input, up to the research starting | 1.6–3.6 ms | 1.5–7.9 ms | 50–60 ms |
| 5. Research (includes 6 and 7) | 27–38 ms | 22–53 ms | 252–314 ms |
| 6. Handling outside replies (replayed, so no network) | 7–12 ms for 15 replies | 6–18 ms for 15 replies | 19–28 ms for 17 replies |
| 7. Memory cache, about 360 look-ups | 0.2–0.8 ms | 0.3–1.0 ms | 1.1–1.7 ms |
| 8. AI processing | none: the server uses no AI | none | none |
| 9. Formatting the answer | 0.1–0.2 ms | 0.1–1.1 ms | 0.2–0.4 ms |
| 10. Sending the answer and finishing | 0.6–1.9 ms | 0.6–6.2 ms | 6–11 ms |
| **Whole request** | **29–41 ms** | **28–64 ms** | **316–378 ms** |

The first two columns are 7 repeats each in one running process (outliers up to 64 ms are the computer's own pauses). The last column is 10 fresh processes, old and new code. There is no database: the only storage is a short-lived memory cache. Listing the tools takes 7–17 ms and the status tool 2–7 ms when repeated.

### Where the gap between ~35 ms and ~110 ms is

The new log line counts how many requests each copy of the server has answered. In the 24-question staging run (24 questions and one retry):

| Copy of the server | Questions | Mean processing | Median |
| --- | --- | --- | --- |
| Freshly started (its first request) | 11 | 153 ms | 130 ms |
| Already answered 1–2 questions | 14 | 76 ms | 77 ms |
| Answer data already in memory (separate test) | 2 | 14–17 ms | |
| Listing the tools / the status tool (separate test) | 10 / 10 | 6–27 ms / 2–9 ms | |

A second staging run (the final code) gave the same picture: 13 fresh copies averaged 145 ms, 11 reused copies 79 ms.

What a fresh copy does first, measured on this computer:

- Building the five patterns that find competitor names in Wikipedia sentences: **about 15 ms**, plus **about 20 ms** the first time they are used. After that, each use takes under 0.3 ms.
- Preparing the code itself, the MCP handling, the input checks and other patterns. In a fresh process, about 50–60 ms pass before the research even starts, and the first competitor question takes 316–378 ms in total against 29–41 ms once the process is warm.

Copies that have answered only one or two questions are still partly in this warm-up, which is why they take 76 ms rather than 35 ms. Cloudflare decides when to start a copy; on the free plan this cannot be controlled.

**Root cause:** the difference is one-time preparation work in each new copy of the server, plus reading the replies from outside services. It is needed work, not waste. Processing is also not what people wait for: it is about 1% of the waiting time.

### The one slow spot found and fixed

Checking whether a text mentions a company name built a new text pattern for every name. Each new pattern costs **1.3 ms** to build; a plain text search takes **0.001 ms**. Hilton's question checks hundreds of names, so in a fresh process it took 176–214 ms. The check now uses a plain search with the same rules for where a name starts and ends.

Each of 10 fresh processes, alternating old and new code, answered Burger King, then Pfizer, then Hilton from the same recorded replies:

| Question (in this order) | Old code, 5 runs | New code, 5 runs |
| --- | --- | --- |
| Burger King (first in the process) | 424–437 ms | 372–417 ms |
| Pfizer | 57–67 ms | 53–62 ms |
| Hilton | 176–214 ms | 38–44 ms |
| Answers | | byte-for-byte identical in all 10 runs |

A test compares the new check with the old pattern on 15 names and 25 texts, and they agree on every one. On Cloudflare the average did not measurably change: 112 ms before and 110 ms after, over the same 24 questions. Fresh copies and outside conditions vary more than this saving. The change is kept because it removes a measured worst case and changes no answer.

### What was not changed, and why

- **The fresh-copy preparation (about 35 ms for the competitor patterns alone)** was not changed. Making the patterns simpler would change which names they find, and the free plan's limit stopped none of the 25 requests (0 cut off). There is no measured benefit worth that risk.
- **The order of the Wikidata search** (see Issue 2) was tested for speed: 6 searches each way, median 1.20 s with the new order and 1.19 s with the old one. Same speed.
- The 24-question run after the changes waited longer (median 10.3 s against 7.1 s). It sent the same number of requests (21 per question) and about the same data (358 KB against 364 KB), and the search order made no difference, so the longer wait came from the outside services.

## Issue 2: competitor lists that change between runs

### What was checked

| Possible cause | Finding |
| --- | --- |
| Wikidata queries without ORDER BY | **Yes.** Wikidata returned the same rows in a different order on every run, and values packed into one cell (such as a company's types) in a different order too. The code took "the first" of some of these, so reasons, industries and the order of equal-scoring competitors could change. |
| Search ranking | **Yes.** The category search asks for up to 500 companies. Sorted by relevance, two identical requests returned *different sets* of 500 out of 1,137 matches. Sorted by number of incoming links, 3 out of 3 identical requests returned the same set. |
| Request wording depending on order | **Yes.** The list of ids sent in one request followed the search order, so the same question could send differently worded requests. |
| A source failing | **Yes, the cause of six versus ten.** Each source was made to fail on purpose, one at a time. When the Wikipedia check of links between articles fails, Burger King gets exactly six competitors (Wendy's, McDonald's, McGarryBowen, A&W Restaurants, Carl's Jr., Five Guys), and the old answer said nothing about it. |
| Pagination | Every list is one page with an explicit limit. Nothing reads a second page, so nothing is skipped or read twice. The limits are now stated in each answer. |
| Duplicates | No Wikidata id was listed twice in any live answer, with the old or the new code. But different parts of one group were listed separately: Vodafone's list could hold BT Group, BT Consumer and BT Enterprise. |
| Entity matching | Companies are matched by Wikidata id, not by name. |
| Cache | A server copy keeps replies in memory for a short time, so a repeated question can be answered from memory (on staging, two Pfizer questions used 0 outside requests). Memory holds the same data, so it gives the same list. The live repeat tests emptied memory before every question. |
| Ties | Competitors with equal scores kept whatever order Wikidata sent. |

### What was changed

1. **Stable identifiers:** every competitor, the matched company and the "similar companies elsewhere" now carry their Wikidata id (`wikidata_id`).
2. **Deduplication:** names that are one group ("BT Group" and "BT Consumer") are listed once. Companies with a different name, such as EE (owned by BT), are still listed separately.
3. **Consistent relevance filters:** a sentence in which a company *hires* or *appoints* a "rival firm" no longer counts as a statement that they compete. This removed McGarryBowen, an advertising agency, from Burger King's list. The article said Burger King "hired rival firm McGarryBowen", meaning a rival of its old advertising agency.
4. **Fixed sorting and tie-breaking:** every Wikidata query sorts its rows, ids are always sent in numeric order, packed values are sorted, and equal scores are ordered by Wikidata id.
5. **Explicit limits:** each answer has `search_details.limits`: 10 competitors listed, 5 similar companies elsewhere, 500 companies per category search, 100 of those ranked, 50 similar articles, 45 candidates checked for links, 40 introductions read.
6. **Pagination:** the category search asks for the 500 most-linked companies. That set stays the same from one request to the next, and the answer says when the limit was reached.
7. **Retrieval date and query details:** `search_details` records when the search ran and the Wikidata ids used for the company, industries, types, countries and the companies left out (the company itself and its owners).
8. **Missing data versus missing competitors:** each answer now says `completeness: "complete"` or `"incomplete"`, and `search_details.sources_failed` names every source that did not answer. A short list with "complete" means the sources had no more evidence. A short list with "incomplete" means some evidence could not be loaded.

The answer is never padded or cut to a fixed number: Canon has 9 and Ryanair 7 because that is what the evidence supports.

### Tests

**Same data, shuffled.** The replies for six companies were recorded once. Then each question was answered 20 times from that recording, with Wikidata's rows, search lists and packed values shuffled into a random order each time, as Wikidata does.

| Company | Old code: different answers out of 20 | New code: different answers out of 20 | Competitors (new) |
| --- | --- | --- | --- |
| Burger King | 20 | 1 | 10 |
| Pfizer | 20 | 1 | 10 |
| Hilton | 20 | 1 | 10 |
| Vodafone | 20 | 1 | 10 |
| Canon | 20 | 1 | 9 |
| Ryanair | 1 | 1 | 7 |

With the old code, the names and their order stayed the same in these replays, but reasons, industries and other details came out in a different order. With the new code, every replay gave a byte-identical answer.

**Live, 20 runs each.** Six companies from different industries were asked 20 times each, against the real services, with empty memory each time and two seconds between questions. This was done with the old code and again with the new code.

| Company | Old code: failed questions | Old code: list sizes | Old code: different lists | New code: failed questions | New code: list sizes | New code: marked incomplete | New code: different lists | New code: different lists when complete | Median time, old / new |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Burger King | 0 | 10 (20×) | 2 | 0 | 10 (20×) | 4 | 3 | 1 in 16 runs | 15.7 s / 11.6 s |
| Pfizer | 3 | 10 (17×) | 2 | 0 | 10 (20×) | 1 | 1 | 1 in 19 runs | 13.7 s / 7.9 s |
| Hilton | 0 | 10 (19×), 9 (1×) | 3 | 3 | 10 (15×), 9 (2×) | 3 | 3 | 1 in 14 runs | 11.9 s / 13.3 s |
| Vodafone | 1 | 10 (17×), 9 (2×) | 3 | 2 | 10 (18×) | 2 | 1 | 1 in 16 runs | 13.6 s / 10.9 s |
| Canon | 0 | 9 (15×), 8 (2×), 3 (3×) | 3 | 2 | 9 (15×), 8 (2×), 3 (1×) | 4 | 3 | 1 in 14 runs | 15.2 s / 12.8 s |
| Ryanair | 1 | 7 (17×), 4 (2×) | 2 | 1 | 7 (18×), 4 (1×) | 3 | 2 | 1 in 16 runs | 15.2 s / 10.8 s |

"Failed questions" are questions where Wikidata timed out or refused, so no answer was given. The new-code live runs were made before the "hired rival firm" rule (change 3) was added; the shuffled replay and the failure test below were run after it.

In both versions, every list that differed from the usual one came from a source that failed during that run (Wikidata's category search, Wikipedia's similar-article search, links, or articles). **With the new code, all 95 runs where every source answered gave exactly one ordered list per company**, and every run that differed is marked `incomplete` with the failed source named. No Wikidata id was listed twice (0 duplicates in 2,076 listed competitors across both runs). The times are mostly waiting for Wikidata and Wikipedia, which were slow and sometimes refused requests during both runs, so they do not show a speed change.

**Failures on purpose (Burger King, new code):** with no failure, 10 competitors, complete. With each source failing in turn: links 5, similar articles 10, rival-mention search 10, full article 10, introductions 10, company traits 10. All six are marked `incomplete` with a warning.

## Accuracy check

The existing benchmarks were run on staging. The "new code" rows ran before the "hired rival firm" rule was added; the "final code" row includes it. "Not answered" means this computer lost its connection to staging ("fetch failed") or got an empty reply; those questions are listed below.

| Run | Questions | Correct | Wrong | Not answered | Citation coverage | Unsupported claims | Mean processing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 24 competitor questions, old code | 24 | 21 | 3 | 0 | 100% | 0 | 112 ms |
| 24 competitor questions, new code | 24 | 21 | 3 | 0 | 100% | 0 | 110 ms |
| 24 competitor questions, final code (with the "hired rival firm" rule) | 24 | 18 | 3 | 3 | 100% | 0 | 115 ms |
| 65 main questions, earlier run | 65 | 64 | 1 | 0 | 100% | 0 | 44 ms |
| 65 main questions, new code | 65 | 61 | 1 | 3 | 100% | 0 | 53 ms (46 of 65 logged) |

- The wrong answers are the same as before: Sephora, Heineken and Siemens in the competitor set, and UAE growth in 2024 in the main set (the benchmark's reference figure differs from the World Bank's 6.56%).
- Not answered in the main set: FedEx, Pfizer and Emirates ("fetch failed"). All three were answered correctly in the final competitor run.
- Not answered in the final competitor run: eBay and L'Oréal ("fetch failed") and Puma (empty reply twice). Asked again directly, all three were complete and correct by the benchmark's rule: Puma: Adidas, Reebok, Nike; eBay: Taobao, Yahoo, IKEA; L'Oréal: Estée Lauder, Natura, Shiseido. So no answer that was right before became wrong.
- Every figure still has its period (220 of 220) and every claim a citation. Quotes taken from the body of a Wikipedia article are now labelled "full article" instead of "opening sentences", which was wrong before.

## Remaining limitations

- **Live answers can still differ** when Wikidata or Wikipedia fails or is slow. Such answers are now marked `incomplete` and name the failed source; asking again a minute later usually gives the complete answer. During these tests Wikidata timed out or refused 8 of 120 live questions (old code: 5 of 120).
- **Wikidata and Wikipedia change.** Identical results are guaranteed for identical data, not across edits. Each answer records when its data was read.
- **Group companies with different names** (BT Group and EE) are still listed separately, because only the name and Wikidata's owner fields show they belong together.
- **Relevance rules are text rules.** The rule for "hired rival firm" is narrow. Other sentences that mention a rival of a third company may still produce a wrong competitor.
- **When the company-traits query fails,** the warning says Wikipedia could not be reached to find similar companies, while the failed service was Wikidata. The answer is still marked `incomplete`.
- **Fresh server copies** cost about twice the processing. Cloudflare decides when to start one.
- **Processing time on Cloudflare** can only be measured per request, not per phase, because the server's clock stands still while it works. The phase table above comes from running the same code on a computer.
