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

## Kept from 0.1.0

All seven tools still work under the same names. The approved-host list, size limits, time limits, input checks and caching stay, and the new sources use them too.

## Not fixed

- The AI app can still ignore the rules it is given. The server can only make the right answer the easy one.
- No free source provides market shares, prices, customer opinions or the accounts of most private companies.
- UAE government sites refuse automated access, so UAE figures come through international organisations.
- Health information and caches are lost whenever Cloudflare restarts the server, because there is no database.
