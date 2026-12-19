# MarketMind V2: final security review

Date: 18 December 2026. Branch `marketmind-v2`. Reviewed by reading the code and running the checks below. This is a code review by the developer tooling, not an external penetration test.

## Checks run, with results

| Check | Command or method | Result |
|---|---|---|
| Known vulnerable packages (production) | `npm audit --omit=dev` | `found 0 vulnerabilities` |
| Known vulnerable packages (all, incl. dev) | `npm audit` | `found 0 vulnerabilities` |
| Secret files tracked by Git | `git ls-files` filtered for env, dev.vars, secret, pem, key | Only `.env.example`, which has empty values |
| Secrets anywhere in Git history | `git log --all -p` searched for key/secret/token/password followed by a 16+ character value | No matches |
| Secrets in the working tree | Same pattern over `src`, `tests`, `benchmark` and the Markdown files | No matches |
| Secret files ignored | `git check-ignore -v .dev.vars.staging .env` | Both ignored (`.gitignore` lines 5 and 9) |
| What is logged | Every `console.*` call in `src` read (7 calls) | Only tool name, outcome, duration, request counts, provider, operation, attempt number and fixed error text. No search terms, URLs, tokens or IP addresses. |

## Findings and what was done

| # | Area | Finding | Severity | Status |
|---|---|---|---|---|
| S1 | Prompt injection | Eurostat's industry label and status flag, and ILOSTAT's `source` note, were copied into answers without `cleanText`. Every other outside text was already cleaned. A changed or compromised reply could have carried text aimed at the AI app. | Low (official statistics APIs, short fields) | **Fixed**: both now go through `cleanText` ([src/data-sources/eurostat.ts](src/data-sources/eurostat.ts), [src/data-sources/ilostat.ts](src/data-sources/ilostat.ts)). |
| S2 | Error leakage | Unexpected errors are replaced with a fixed message by `toSafeMessage`. The new list of failed operations in error replies uses the same safe messages. A test throws an error carrying "internal detail" and checks that it does not appear in the reply. | — | Verified by test (`names every failed provider in a tool's error reply`). |
| S3 | Production access | Production (`marketmind-mcp`) has no access token, on purpose: it serves only public data and was set up open. It is protected by the 60 requests/minute per IP limit. | Accepted | Unchanged. Not modified in this work. |

No critical or high security issue was found.

## Controls in place (verified in code)

- **Access token (staging):** `Authorization: Bearer …` compared with a constant-time comparison of SHA-256 digests ([src/utils/access.ts](src/utils/access.ts)). The token is stored as a Cloudflare secret and in the gitignored `.dev.vars.staging`. It never appears in code, logs or documents.
- **Rate limit:** 60 requests per minute per client IP, by Cloudflare's rate-limit binding, on both staging and production (`wrangler.jsonc`).
- **Request size:** request bodies over 64 KB are refused with 413 ([src/index.ts](src/index.ts)). Only `/mcp` is served.
- **Input validation:** every tool input is a zod schema with length limits and allowed values ([src/utils/validation.ts](src/utils/validation.ts) and each tool).
- **No arbitrary URL fetching (SSRF):** requests go only to registered public hosts over HTTPS; redirects are not followed; replies have size and time limits ([src/utils/http.ts](src/utils/http.ts), [src/data-sources/registry.ts](src/data-sources/registry.ts)). Localhost, private addresses and cloud metadata addresses cannot be reached because they are not registered hosts.
- **Untrusted text:** outside text has control characters removed, is shortened, and is replaced when it looks like instructions to an AI ("ignore previous instructions", `<system>` tags and similar). Tool descriptions tell the AI app to treat returned text as data.
- **Request budget:** at most 46 outside requests per tool call, so one question cannot cause unlimited crawling.
- **Dependencies:** no paid services; Wikimedia requests identify the app with the public project page, not personal details.

## Stored Wikidata replies (staging, 20 December 2026)

- Only replies from the approved Wikidata hosts are kept, in a KV namespace in the owner's Cloudflare account, for at most 24 hours. Keys are SHA-256 hashes of the request; no search terms appear in keys or logs.
- Stored replies go through the same checks as live ones (schema validation, text cleaning) before use.
- Store failures are logged as `{"store":"read_failed"}` or `{"store":"write_failed"}` only, and MarketMind then asks Wikidata as before.
- The namespace id in `wrangler.jsonc` is an identifier, not a secret; it cannot be used without the owner's Cloudflare login.

## Limits of this review

- `cleanText` uses a pattern list. It catches common injection wording, not every possible phrasing. The main protection is that the AI app is told to treat all returned text as data.
- The rate limit is per IP; many IPs together could still use the free plan's daily request allowance.
- No automated security scanner beyond `npm audit` was run, because none is installed and installing one needs the owner's permission.
