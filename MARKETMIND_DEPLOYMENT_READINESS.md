# MarketMind V2: deployment readiness

Date: 18 December 2026. Branch `marketmind-v2`.

## Recommendation: NOT READY for production yet

The code is in good shape, but the final version has **not been run on Cloudflare**. A recommendation for production needs that first. After the staging steps below pass, the expected rating is **READY WITH LIMITATIONS**: the limits are listed at the end and none of them is hidden from users.

## Where each version is

| | Production | Staging | This branch |
|---|---|---|---|
| Worker | `marketmind-mcp` | `marketmind-mcp-staging` | — |
| Address | https://marketmind-mcp.marketmind-mcp.workers.dev/mcp | https://marketmind-mcp-staging.marketmind-mcp.workers.dev/mcp (needs the access token) | — |
| Code | `main` at `4f48a3c` (version `1aa69134`) | commit `5489c39` (version `3ab5a3b7`) | the latest commit on `marketmind-v2` |
| Changed in this work | **No.** `tools/list` hash checked: unchanged | **No** (see below) | Yes |

## Why staging was not updated

`npm run deploy:staging` failed on 18 December 2026. The first try timed out reaching Cloudflare's login server (the network was very slow all day). After that, Cloudflare rejected the saved login's renewal (HTTP 400 from `dash.cloudflare.com/oauth2/token`), and Wrangler reports "Not logged in". A new login needs a browser sign-in by the account owner. It cannot be done from an automated session, and asking for an API token would break the rule against handling credentials.

Instead, the new code was built (`wrangler deploy --dry-run` succeeded) and run in Wrangler's local Worker runtime. The full benchmark and the repeat test ran end to end over MCP against it, calling the live public sources.

## Steps to finish (owner)

1. In a terminal in `d:\mcp server\marketmind-mcp`, run `npx wrangler login` and approve in the browser.
2. Run `npm run deploy:staging`. It deploys only `marketmind-mcp-staging`.
3. Ask Claude Code to "measure staging after the deploy". This runs the 65-question benchmark with the Cloudflare log, checks processing time per request, and confirms that production's hash is unchanged.
4. Only after that, and only with your explicit approval, merge `marketmind-v2` into `main` and deploy production.

## Acceptance criteria

| # | Criterion | Met? | Evidence |
|---|---|---|---|
| 1 | All tests pass | Yes | 223 of 223 mocked, 5 of 5 live ([test report](MARKETMIND_FINAL_TEST_REPORT.md)) |
| 2 | Type check and build succeed | Yes | `tsc` clean; dry-run build succeeded |
| 3 | No critical or high issue left | Yes, in the code | [Audit](MARKETMIND_FINAL_AUDIT.md) F1–F13 fixed. The free-plan processing limit remains (an operational risk, known since the first audit) |
| 4 | Correct provider attribution | Yes | Mocked tests; live log lines name provider and operation |
| 5 | Fallback works | Yes | Fallback tests; benchmark answered every question after retries |
| 6 | Corporate relationships shown | Yes, from Wikidata | Live: BT Group and EE linked for Vodafone. Limited by Wikidata (Blinkit and Zomato are not linked there) |
| 7 | Duplicates controlled | Yes | Same entry refused in comparisons; groups counted once |
| 8 | Calculations reproducible | Yes | Done in code with formulas; 4 of 4 benchmark calculations |
| 9 | Citations valid | Yes | 356 of 356 claims with source and evidence; 220 of 220 figures found in their evidence |
| 10 | Incomplete research disclosed | Yes | `evidence_completeness` on every answer and error |
| 11 | Repeated answers stable | Yes | 3 of 5 questions identical 20 of 20; the others changed only when a source failed, and were then marked INCOMPLETE |
| 12 | Performance measured | Partly | Measured locally and on staging before; **not yet on Cloudflare after** ([performance report](MARKETMIND_FINAL_PERFORMANCE_REPORT.md)) |
| 13 | Security checked | Yes | [Security report](MARKETMIND_FINAL_SECURITY_REPORT.md) |
| 14 | Staging MCP works end to end | **Not met for this version** | Staging runs the previous version; the new one ran end to end locally only |
| 15 | Documents accurate | Yes | These reports |

## Limits users will meet after release

- Cloudflare's free plan allows little processing per request; a fresh server copy can exceed it, and the reply is then cut off. Asking again usually works.
- Market shares, prices, customer opinions and most private-company accounts are not available from free sources. Answers say so.
- Company relationships come from Wikidata, which volunteers edit, and only direct parent links are read.
- Memory copies and source health reset when Cloudflare restarts the server (no database).
- UAE official statistics refuse automated access; UAE figures come from the World Bank and IMF.
