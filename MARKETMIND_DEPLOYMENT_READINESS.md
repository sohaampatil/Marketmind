# MarketMind V2: deployment readiness

Date: 18 December 2026. Branch `marketmind-v2`.

## Recommendation: READY WITH LIMITATIONS

The final version runs on staging and passed the same checks there as locally. It can replace production **only when you approve it**. The limits are listed at the end; answers state each of them, so none is hidden from users.

## Where each version is

| | Production | Staging | Branch `marketmind-v2` |
|---|---|---|---|
| Worker | `marketmind-mcp` | `marketmind-mcp-staging` | — |
| Address | https://marketmind-mcp.marketmind-mcp.workers.dev/mcp (open) | https://marketmind-mcp-staging.marketmind-mcp.workers.dev/mcp (needs the access token; without it: 401, checked) | — |
| Code | `main` at `4f48a3c`, version `1aa69134` | commit `376639d`, version `27715c0a`, deployed 18 December 2026 | latest commit |
| Changed in this work | **No.** `tools/list` hash `c809b028…45a6da` unchanged after the staging deploy | Yes | Yes |

The first staging deploy attempt failed because Cloudflare's saved login had expired. You signed in again through the browser, and the deploy then succeeded.

## Checks on staging after the deploy

- Vodafone competitors: COMPLETE; BT Group and EE linked as one group (EE typed as a subsidiary of BT Group), 9 independent groups among 10 names.
- A Wikidata rate limit during the first check was reported as "Wikidata, company descriptions (SPARQL): Wikidata is limiting requests. Try again in 120 seconds." with completeness NO_RELIABLE_DATA, and the same question was COMPLETE after the wait.
- 65-question benchmark: 64 correct, 1 wrong (UAE, see the accuracy report), 0 unanswered; 356 of 356 claims cited; 0 of 68 replies cut off.

## To release to production (needs your approval)

1. Merge `marketmind-v2` into `main` (for example through a pull request on GitHub).
2. Run `npx wrangler deploy --env production`.
3. Check that production answers and lists 12 tools. The 7 tools production has today keep their names, and 5 are added. Their answers have more fields than in version 0.1.0, so check any app that reads the answers field by field.

Until then, nothing changes for anyone using production.

## Acceptance criteria

| # | Criterion | Met? | Evidence |
|---|---|---|---|
| 1 | All tests pass | Yes | 223 of 223 mocked, 5 of 5 live ([test report](MARKETMIND_FINAL_TEST_REPORT.md)) |
| 2 | Type check and build succeed | Yes | `tsc` clean; build and staging deploy succeeded |
| 3 | No critical or high issue left | Yes, in the code | [Audit](MARKETMIND_FINAL_AUDIT.md) F1–F13 fixed. The free-plan processing limit remains an operational risk, known since the first audit |
| 4 | Correct provider attribution | Yes | Mocked tests; live and staging failures named provider and operation |
| 5 | Fallback works | Yes | Fallback tests; every benchmark question answered |
| 6 | Corporate relationships shown | Yes, from Wikidata | BT Group and EE on staging. Limited by Wikidata (Blinkit and Zomato are not linked there) |
| 7 | Duplicates controlled | Yes | Same entry refused in comparisons; groups counted once |
| 8 | Calculations reproducible | Yes | Done in code with formulas; 4 of 4 benchmark calculations |
| 9 | Citations valid | Yes | 356 of 356 claims with source and evidence; 220 of 220 figures found in their evidence (staging) |
| 10 | Incomplete research disclosed | Yes | `evidence_completeness` on every answer and error |
| 11 | Repeated answers stable | Yes | 3 of 5 questions identical 20 of 20; the others changed only when a source failed, and were then marked INCOMPLETE |
| 12 | Performance measured | Yes | Before and after on staging, including Cloudflare processing time ([performance report](MARKETMIND_FINAL_PERFORMANCE_REPORT.md)). About 12 ms more processing at the median for `research_question` |
| 13 | Security checked | Yes | [Security report](MARKETMIND_FINAL_SECURITY_REPORT.md) |
| 14 | Staging MCP works end to end | Yes | Benchmark and checks above, over MCP with the access token |
| 15 | Documents accurate | Yes | These reports, updated after the staging run |

## Limits users will meet after release

- Cloudflare's free plan allows little processing per request; a fresh server copy can exceed it, and the reply is then cut off. Asking again usually works.
- Market shares, prices, customer opinions and most private-company accounts are not available from free sources. Answers say so.
- Company relationships come from Wikidata, which volunteers edit, and only direct parent links are read.
- Memory copies and source health reset when Cloudflare restarts the server (no database).
- UAE official statistics refuse automated access; UAE figures come from the World Bank and IMF.
