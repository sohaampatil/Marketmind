# MarketMind V2: deployment readiness

Date: 18 December 2026. Released to production on 19 December 2026, with your approval.

## Recommendation: READY WITH LIMITATIONS (now released)

The final version passed the same checks on staging as locally. With your approval it was merged into `main` and deployed to production on 19 December 2026. The limits are listed at the end; answers state each of them, so none is hidden from users.

## Where each version is

| | Production | Staging |
|---|---|---|
| Worker | `marketmind-mcp` | `marketmind-mcp-staging` |
| Address | https://marketmind-mcp.marketmind-mcp.workers.dev/mcp (open: no access token is set, as before) | https://marketmind-mcp-staging.marketmind-mcp.workers.dev/mcp (needs the access token; without it: 401, checked) |
| Code | `main` at `18a707b` (fast-forwarded from `4f48a3c`), version `f8c6aca2`, deployed 19 December 2026 | commit `376639d`, version `27715c0a`, deployed 18 December 2026 |
| Previous version | `1aa69134` (code `4f48a3c`, 7 tools) | — |

The code in `18a707b` is the code of `376639d` plus documents only. Before the release, the type check and all 223 mocked tests passed again on that commit.

The first staging deploy attempt failed because Cloudflare's saved login had expired. You signed in again through the browser, and the deploy then succeeded.

## Checks on staging after the deploy

- Vodafone competitors: COMPLETE; BT Group and EE linked as one group (EE typed as a subsidiary of BT Group), 9 independent groups among 10 names.
- A Wikidata rate limit during the first check was reported as "Wikidata, company descriptions (SPARQL): Wikidata is limiting requests. Try again in 120 seconds." with completeness NO_RELIABLE_DATA, and the same question was COMPLETE after the wait.
- 65-question benchmark: 64 correct, 1 wrong (UAE, see the accuracy report), 0 unanswered; 356 of 356 claims cited; 0 of 68 replies cut off.

## Production release (19 December 2026)

1. `main` was fast-forwarded to `18a707b` and pushed.
2. `npx wrangler deploy --env production` created version `f8c6aca2-ac65-4e41-9adb-1b24bde85b66`.
3. Checks on production after the release, with real calls:
   - `tools/list` returns 12 tools: the 7 earlier names plus research_question, verify_claims, company_financials, calculate_market_size and list_data_sources. Answers have more fields than in version 0.1.0, so any app that reads them field by field should be checked.
   - Vodafone competitors, three runs: identical, COMPLETE, EE marked as a subsidiary of BT Group, 9 independent groups among 10 names.
   - Swiggy competitors: COMPLETE (Zomato, Zepto, Blinkit; Blinkit is not linked to Zomato in Wikidata).
   - research_question (India GDP growth 2023): COMPLETE. verify_claims (Germany population): CONFLICTING, with every figure shown. analyse_company (Nike): PARTIAL.
   - In the first minutes, the World Bank's indicator service did not answer (a direct request from outside Cloudflare also got no reply in 30 seconds), and Wikidata was slow. The answers said so: INCOMPLETE, naming "World Bank, indicator history: timeout" and "Wikidata, company facts (SPARQL)". The same questions were COMPLETE once the services answered again.

The 65-question benchmark was not run again on production. It ran on staging with the same code (64 correct, 1 wrong, 0 unanswered).

### To go back to the previous version

`npx wrangler rollback 1aa69134-5eee-489d-8f83-882a0a74e492 --env production` restores version 0.1.0 within seconds. `main` would then be ahead of production until it is reverted.

## Since the release: stored Wikidata replies

To keep answers the same when Wikidata is busy, staging and production keep Wikidata replies in Cloudflare KV for 24 hours, each in its own store. Production got it on 20 December 2026 (version `ea61957f`; the previous version `f8c6aca2` is the rollback point). See [MARKETMIND_WIKIDATA_STORE.md](MARKETMIND_WIKIDATA_STORE.md).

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

## Status after the final engineering pass (20 December 2026)

| | Production | Staging |
|---|---|---|
| Version | `ea61957f-cdcd-439f-b00c-f341f5b65bf8` (unchanged, 100%) | `d72f41a0-d303-483c-a3e7-630187db4131` |
| Code | `main` at `5fc5c3d` | `marketmind-v2` at `834b5b1` plus reports |

Staging adds second routes for every Wikidata query, a circuit breaker and time limits for the query service, ownership chains, and change history. Details and measurements are in [MARKETMIND_WIKIDATA_STORE.md](MARKETMIND_WIKIDATA_STORE.md#final-engineering-pass-20-december-2026-staging-only). Two 65-question runs on staging gave 65 of 65 correct.

**Not yet recommended for production.** The release needs:
1. A few days of use on staging, to check that the 60-second breaker and the 8-second limit do not hide a source that is only slow.
2. A second check that the traits fallback, which keeps statements of every rank, does not change lists for which the main route was down.
3. Your decision on the Node 27 alpha installed on this computer. It is not used by Cloudflare, but the tests and deploys run on it.

Production was not changed in this pass.
