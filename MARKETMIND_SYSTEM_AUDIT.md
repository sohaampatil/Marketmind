# MarketMind system audit

Audit date: 17 December 2026. It covers version 0.1.0 (commit `28d6618`) and what version 0.2.0 changed as a result.

## Summary

MarketMind has no AI model of its own. It is a server that collects evidence, and the AI app connected to it writes the answer. Invented statements came from the gap between the two: version 0.1.0 returned so little evidence that the AI app filled in the rest from memory, and nothing in the replies stopped it.

## What version 0.1.0 was

| Part | State |
| --- | --- |
| Code | TypeScript on Cloudflare Workers, about 3,000 lines, 101 passing tests |
| Interface | MCP over Streamable HTTP at `/mcp`, seven read-only tools |
| Data sources | Wikidata, Wikipedia and eight World Bank indicators |
| AI model, database, web interface | None |
| Secrets | None in the code or the Git history |

## Causes of inaccurate answers

| # | Cause | Effect | What 0.2.0 does |
| --- | --- | --- | --- |
| 1 | Only three sources, two of them edited by volunteers | Most business questions had no evidence, so the AI app guessed | Adds eight sources that need no key, six of them official or regulatory. Two of the eight, GDELT and Enterprise Surveys, do not always respond |
| 2 | Company revenue came from Wikidata | Old or wrong figures shown as facts | Uses the company's own US filings first and labels anything else as unofficial |
| 3 | No status on individual statements | Facts, estimates and guesses looked the same | Gives every claim one of six statuses, with the reason |
| 4 | No comparison between sources | Conflicts stayed hidden. UAE growth for 2024 is 3.99% at the World Bank and 6.56% at the IMF | Compares figures for the same measure, place and year, and shows both if they differ |
| 5 | Only the latest figure, no history | Questions about a year or a trend could not be answered | Reads the period from the question. Never swaps in another year |
| 6 | Nothing told the AI app to stay within the evidence | Gaps were filled from memory | Sends rules on connection and with each answer, and names what is missing |
| 7 | No way to check a statement | Invented figures passed unnoticed | Adds `verify_claims` |
| 8 | Competitors of a company that works in many countries could come from anywhere | Rapido and Gojek were listed for Careem in the UAE | Requires a sign that the other company works in that market |
| 9 | Market size was left to the AI app | Invented totals | Adds a calculator with visible formulas that refuses inputs that do not fit together |
| 10 | No fallback when the World Bank was down | Whole sections went missing | Uses the IMF, says so, and marks the figure as only partly verified |
| 11 | `find_competitors` crashed if a company in the same group had no Wikipedia article | Emirates returned an error | Fixed, with an automated test |

## Operational findings

| Finding | Action |
| --- | --- |
| A question could pass Cloudflare's limit of 50 outside requests | Requests are counted and planned, with a stop at 46 |
| Busy sources were asked again at once | Each source has a minimum gap, a short rest after repeated failures, and health tracking |
| Anyone with the address could use up the free allowance | Limit of 60 requests a minute for each address. An access token is optional |
| Outside text could contain instructions aimed at an AI | Such text is removed, and the connected app is told to treat source text as data |

## Found while testing the staging server

Version 0.2.0 was put on a separate staging server on 17 December 2026 and tested through Claude on 18 December 2026. The live server was not changed.

| # | Problem | Cause | Severity | Fix |
| --- | --- | --- | --- | --- |
| 12 | Brands with a common name were not found, or something else was returned: "Zara" found nothing, and "Dove" gave Dover, the US state capital | Wikidata's name search returns only its ten best matches by its own ranking. For "Zara" these are a first name, a city, an actress and a metro station | High: affects every tool that looks up a company | If none of the ten is a business with that exact name, Wikipedia's search is asked as well. It ranks by how much articles are read. Only a business with exactly that name is kept, so a made-up name still returns nothing |
| 13 | The first word of a question was taken for a company, as "Recent" in "Recent news about…" | Every capitalised word was a possible name | Medium: confusing notes and wrong refusals | Common opening words are ignored, and a single word at the very start is no longer reported as an unknown company |
| 14 | A question about an industry without a country or company was refused | A country or company was required | Medium | A recognised industry is enough. Reading material is returned, and the answer says that figures need a country |
| 15 | Academic papers were not fetched when asked for | Papers were only fetched for questions about customers or growth | Low | Words such as papers, studies and academic now fetch them. They stay reading material, never evidence |
| 16 | Some replies were cut off and arrived empty | Cloudflare's free plan allows 10 ms of processing time per request. MarketMind uses about 10 to 140 ms. Cloudflare usually allows this, but sometimes stops a request, even as it starts | High for reliability, not for accuracy: no wrong figure results, but the question goes unanswered | Not fixed. The live version uses a similar amount, so it is exposed too |
| 17 | Figures built from data kept in memory were dated as if just fetched, so a copy up to 12 hours old looked live | The time was stamped when the figure was built, not when the data arrived | Medium: misleading dates, not wrong figures | Fixed. Data in memory keeps its real fetch time, answers say when data was reused, and news is kept for 15 minutes instead of 12 hours |

The fixes were measured with a list of 20 brand names, 3 made-up names and 6 questions, chosen before the fixes were deployed. The results are in the accuracy report.

## Kept from 0.1.0

All seven tools still work under the same names. The approved-host list, size limits, time limits, input checks and caching stay, and the new sources use them too.

## Not fixed

- **Processing time on the free plan.** Cut-off replies (problem 16) need less processing per request, or the Workers Paid plan, which allows more and costs money. Neither has been done. Downloading 58% less for competitor questions did not reduce processing time, so that change was reverted (see [the extraction test](MARKETMIND_EXTRACTION_TEST.md)). Most of the processing is preparation work in freshly started server copies (see [the performance investigation](MARKETMIND_PERFORMANCE_INVESTIGATION.md)).
- Brands that Wikidata records only as a product, such as Corona beer, are still not found.
- The AI app can still ignore the rules it is given. The server can only make the right answer the easy one.
- No free source provides market shares, prices, customer opinions or the accounts of most private companies.
- UAE government sites refuse automated access, so UAE figures come through international organisations.
- Health information and caches are lost whenever Cloudflare restarts the server, because there is no database.
