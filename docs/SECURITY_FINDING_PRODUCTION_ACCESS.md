# Security finding: the production MarketMind server has no access token

| | |
|---|---|
| Found | 21 December 2026, during the V3 baseline audit |
| Severity | Medium. The server reads only public data and holds no user data, but anyone can use up its capacity, and through it, MarketMind's standing with the public data services |
| Status | **Open.** Nothing was changed. Production changes need your approval |

## What was checked

- `npx wrangler secret list --name marketmind-mcp` (production) lists **no secrets**. Only names are listed; no values were read or printed.
- `npx wrangler secret list --name marketmind-mcp-staging` lists `MARKETMIND_ACCESS_TOKEN`.
- `src/utils/access.ts` (identical on `main` at `5fc5c3d`): when `MARKETMIND_ACCESS_TOKEN` is not set, every request is accepted. When it is set, a request needs `Authorization: Bearer <token>`, compared in constant time.
- Production runs version `ea61957f-cdcd-439f-b00c-f341f5b65bf8`, deployed 2026-12-19 20:06 UTC. Cloudflare does not record which commit it was built from. That it matches `main` at `5fc5c3d` is likely, but **UNKNOWN**.

## What is publicly accessible

- **The address:** `https://marketmind-mcp.marketmind-mcp.workers.dev`.
  - `/mcp` accepts MCP requests (Streamable HTTP, POST and GET) from anyone, with no login.
  - Every other path returns 404.
- **All 12 tools**, which anyone can call:
  - `research_question`, `verify_claims`, `company_financials`, `calculate_market_size`;
  - `search_company`, `analyse_company`, `find_competitors`, `compare_companies`;
  - `analyse_market`, `generate_research_report`;
  - `list_data_sources`, `status`.
- **Outbound probes.** `list_data_sources` with `test_connections: true` makes the server contact every connected source.
- **What callers can read:** tool results only, all built from public data. The server stores no user data and no conversation history. Its KV store holds copies of public Wikidata replies.
- **What is not exposed:** no secrets are set in production, so none can leak. The `status` tool reports the environment name and version only.

## What the current limits protect against

- **One machine sending many requests.** Cloudflare's rate limiter allows 60 requests a minute per IP address (`CF-Connecting-IP`), then returns 429.
- **Large requests:** bodies over 64 KB are refused (413).
- **Using the server as a proxy.** Outbound requests go only to the HTTPS hosts in the source registry. Redirects are not followed, each reply is capped at 1 MB, and each question may make at most 46 outside requests. A caller cannot make the server fetch an address of their choosing, including private addresses or cloud metadata endpoints.
- **Runaway cost.** The account is on Cloudflare's free plan. When its daily limits are reached, requests fail; nothing is billed.

## What they do not protect against

- **Many addresses.** Anyone with many IP addresses (a botnet, cloud functions, rotating proxies) is limited only per address. The free plan's daily request and KV limits can be used up, making the server unavailable for everyone until the next day.
- **Load on the public data services.** One MCP call can cause up to 46 requests to Wikidata, Wikipedia, the SEC, the World Bank and others. All of them carry MarketMind's User-Agent (the project's GitHub address). Heavy use by strangers could get that User-Agent rate-limited or blocked, which would also break staging and local development.
- **Knowing who uses it.** Without a token there is no way to tell your own use from anyone else's, or to revoke one user.
- **Use against the terms of the data services.** Some sources ask automated users to identify themselves (the SEC asks for a contact address), and anonymous third parties are now using MarketMind's identity.

## Remediation options, safest first

1. **Set an access token on production** (recommended).
   - Run `npx wrangler secret put MARKETMIND_ACCESS_TOKEN --env production` with a long random value. No code change is needed: the check already exists and is tested.
   - **Effect:** every request without the token gets 401. This takes effect at once, and rollback is `wrangler secret delete`.
   - **Cost:** existing users, including any AI app you have connected, must add the header. The README's "needs no login" statement must be updated.
   - **Needs:** your approval, and you choose and keep the token. I must not see it.
2. **Leave it open, but tighten limits.** Lower the per-IP limit, cap tool calls per day, and turn off `test_connections` in production. This makes abuse less damaging but does not stop it.
3. **Take the production endpoint offline** until V3 is ready, by deleting the route or the Worker. This is the most secure, but it removes the public demo, and deleting the Worker cannot be undone.
4. **Cloudflare Access in front of the Worker.** Login through Cloudflare's own access service, free for small teams. Stronger than a shared token, but MCP clients must support it, which is **UNKNOWN** per client.

Not recommended: hiding the address, or relying on the rate limit alone.

## Decision needed

Approval for option 1 (or another option). Until then production stays as it is.
