# MarketMind V3: baseline audit of V2

Audited on 21 December 2026, from the code and live systems, not from the existing documents. Where a finding could not be checked, it says **UNKNOWN**.

| | |
|---|---|
| Branch audited | `marketmind-v2`, commit `61528a2` (the new `marketmind-v3` branch starts here) |
| Working tree | Clean, except one untracked folder: `benchmark/validation/my-questions/` (kept) |
| Type check | `npx tsc --noEmit -p .`: no errors |
| Unit tests | `npx vitest run --no-file-parallelism`: **313 of 313 pass, 19 of 19 files**, 76 s |
| Dependency audit | `npm audit`: 0 known vulnerabilities, in runtime and development dependencies |
| Staging | Worker `marketmind-mcp-staging`, version `3e749b07-b557-4e05-a4b7-0a8c30f7fbaa` at 100%, deployed 2026-12-21 09:36:59 UTC |
| Production | Worker `marketmind-mcp`, version `ea61957f-cdcd-439f-b00c-f341f5b65bf8` at 100%, deployed 2026-12-19 20:06 UTC. `origin/main` is `5fc5c3d` |

## 1. Existing architecture

- **What it is.** An MCP server, not an application. It has no user interface and no language model. An AI app (Claude, for example) calls its tools and writes the answer. The server's instructions tell the app to answer only from tool results.
- **Runtime.**
  - TypeScript on Cloudflare Workers, free plan.
  - The `agents` package (0.36.3) serves MCP over Streamable HTTP at `/mcp`.
  - Runtime dependencies are only `@modelcontextprotocol/server`, `agents` and `zod`.
- **Layers** (about 10,300 lines in `src/`):
  - `src/index.ts`: Worker entry. Handles access checks, a 64 KB request limit and timing logs.
  - `src/server.ts`: registers the tools and the answering rules.
  - `src/tools/`: 12 MCP tools in 9 files.
  - `src/research/`: question planning, claims, verification, ownership, market-size calculation and change history.
  - `src/providers/`, `src/data-sources/`: one client per public source, plus a registry describing each.
  - `src/utils/`: HTTP, cache, store, request budget, completeness, validation and errors.
- **The 12 tools:**
  - research: `research_question`, `verify_claims`, `company_financials`, `calculate_market_size`;
  - companies: `search_company`, `analyse_company`, `find_competitors`, `compare_companies`;
  - markets and reports: `analyse_market`, `generate_research_report`;
  - system: `list_data_sources`, `status`.
- **Environments** (`wrangler.jsonc`):
  - The default target is staging (`marketmind-mcp-staging`). Production (`marketmind-mcp`) exists only under `env.production`, deployed by `npm run deploy:production`.
  - Each has its own KV store (`WIKIDATA_STORE`) and rate-limit namespace.
  - Staging sets `MARKETMIND_ENVIRONMENT=staging`.

## 2. Working capabilities (tested)

- **Evidence model.** Every claim carries a status (VERIFIED, PARTIALLY_VERIFIED, ESTIMATED, INFERRED, CONFLICTING, UNVERIFIED), a source with a link, and a period. Every answer carries an evidence-completeness state (COMPLETE, PARTIAL, INCOMPLETE, STALE, CONFLICTING, UNVERIFIED, NO_RELIABLE_DATA), and lists what was not available.
- **Official figures** come from:
  - World Bank, IMF WEO, ILOSTAT and UN Comtrade (preview), all covering the six GCC countries;
  - Eurostat (EU only);
  - SEC EDGAR (US-listed companies only).
- **Company identity** comes from Wikidata and Wikipedia:
  - two routes for every Wikidata query, with a 60 s circuit breaker on the query service;
  - a 24-hour KV store of Wikidata replies (`MARKETMIND_WIKIDATA_STORE.md`).
- **Competitor discovery** (`find_competitors`) draws on:
  - Wikipedia similar articles, category search, stated rivals and links between articles;
  - an ownership step with ownership shares: a minority stake is listed, not excluded;
  - a reason for every company it leaves out;
  - change tracking between answers.
- **Claim checking** (`verify_claims`): up to 8 statements checked against the sources. Nothing is generated.
- **Market sizing** (`calculate_market_size`): TAM, SAM and SOM from user inputs, with every step shown and the assumptions labelled.
- **Benchmark results.** On the latest staging build (`fix-d1-d2-results-staging-4.json`), the 65-question benchmark gave:
  - 63 correct, 0 wrong, 2 not answered (both local network failures that never reached staging);
  - 352 of 352 factual claims with source and evidence;
  - 220 of 220 figures found in their evidence.
- **Staging validation set:** 37 questions in 18 countries (`MARKETMIND_STAGING_VALIDATION.md`).

## 3. Incomplete capabilities

- **No user interface** of any kind: no HTML, TSX or CSS files in the repository.
- **No language-model integration** in the code. The server collects evidence; interpretation, strategy and wording are left to the calling AI app. So none of V3's interpretation, hypothesis or recommendation layers exists yet.
- **One country per question.** "GCC", "MENA" and other regions are refused with "Regions are not supported" (`src/research/plan.ts`). There is no multi-country comparison.
- **GCC-specific sources are missing:**
  - UAE FCSC: marked `unavailable` (its sites return HTTP 403 to automated access).
  - Dubai Pulse: marked `unavailable` (needs an approved account).
  - No source exists for Saudi Arabia's GASTAT, Qatar, Kuwait, Bahrain or Oman.
  - GCC figures therefore come only from international collections.
- **Built but never tested against the real services:** the US Census and Companies House clients (each needs a free key). The registry says "not tested against the real service".
- **Enterprise Surveys:** lists which surveys exist, but not their answers (those need an account).
- **Not covered at all** (asked for by the V3 brief): consumers, campaigns, performance analysis, pricing, advertising, website positioning, search interest.

## 4. Known defects (open, with evidence)

From the validation run on staging `3e749b07` (`benchmark/validation/runs/2026-12-21T09-37-32-266Z`) unless stated:

| Defect | Evidence | Root cause |
|---|---|---|
| Drive.ai listed as Grab's #2 competitor, with **high** confidence | `rivals-grab-first.json`: the quote is a Forbes headline from the reference list ("…Gets Backing From Uber Rival Grab…") | Rival-mention extraction reads reference titles as statements about the article's subject |
| Reuters (#1) and Ofcom (#6) listed as UK telecom companies, answer labelled COMPLETE | `market-telecom-gb-first.json` | `analyse_market` lists entries by Wikidata industry, without excluding government agencies or news agencies |
| Walkers: no competitors found | Re-ask `2026-12-21T09-47-15-261Z` | Partly established: giving an industry turns off similar articles and rival mentions |
| ITA Airways left out of Lufthansa's list as a "subsidiary", with no share recorded | `rivals-lufthansa-first.json` | "No share stated" counts as control. Whether that is right for ITA was **not** checked against any source |
| Airport listed as a competitor (Warsaw Modlin Airport for Wizz Air) | `benchmark/investigation/latency-before-after.json`, from 20 December | **UNKNOWN** whether this still happens on the latest build; not re-tested |
| Talabat: only 2 of the 9 expected competitors appear | `fix-d1-d2-results-staging-1..4.json` | Not investigated. The benchmark grades only "at least one expected company in the first three", which hides this |
| Lists vary between runs at the edge of the 45-candidate shortlist | `fix-d1-d2-early-ownership-check.json` | The candidate set depends on which Wikidata route answered |
| Deprecated types and industries from the search index can move candidates in the ranking | `traits-audit-live.json` (20 December, before the fixes) | Not re-measured since the D1 and D2 fixes |
| Freshly built competitor lists slower after the fixes: median 15.9 s against 9.4 s on the first run after each deploy | `fix-d1-d2-results-staging-1.json` against `final-pass-results-staging-1.json` | **UNKNOWN**. Request counts did not grow, and the query service was often down during those runs |

D1 (a past owner removing a competitor) and D2 (a minority stake treated as ownership) are fixed in commits `981ccd1`, `0949c11`, `c3df564` and `5752466`, with regression tests in `tests/ownership-shares.test.ts`.

## 5. Technical debt

- **`src/tools/find-competitors.ts` is 920 lines,** mostly one function holding candidate search, scoring, reading, ownership and output. It is the hardest file to change safely, and it is the centre of the open defects.
- **17 top-level `MARKETMIND_*.md` reports.** Several overlap ("FINAL_AUDIT", "FINAL_ACCURACY_REPORT", "ACCURACY_REPORT", and others), and some describe earlier states. They are history, not current documentation.
- **Untested clients.** The US Census and Companies House clients have never run against the real services.
- **Constants in code.** Request limits and window sizes live in code (MAX_OUTSIDE_REQUESTS 46, MAX_CHECKED 45, MAX_READ 40, ownership MAX_LOOKUPS 10). They were tuned by hand on a small set of companies.
- **Too few expected answers.** Only 6 of the 37 validation questions have them (shared with the benchmark). The others are checked by rule only.
- **Line coverage is UNKNOWN:** no coverage tool is installed (`@vitest/coverage-*` is absent).
- **Production runs older code.** It is on `main` (`5fc5c3d`, deployed 19 December), which predates the V2 fallback, ownership and D1/D2 work on `marketmind-v2`.

## 6. Data-source limitations

- **Mostly not GCC-specific.** Only World Bank, IMF, ILOSTAT and UN Comtrade (preview, one year per request) give figures for the GCC countries. They are national aggregates published with a delay.
- **No market sizes, market shares, prices, advertising data, consumer surveys or search-interest data** come from any connected source. The tools say these are "not available", and must keep saying so until a real source exists.
- **Wikidata and Wikipedia** are community-edited. They are incomplete for many GCC companies, and their ownership data is sometimes outdated (Daihatsu is recorded at 51.33%).
- **GDELT and OpenAlex** are used only as leads to read, never as proof.
- **Company financials** come only from SEC EDGAR, so most GCC companies (listed on Tadawul, ADX, DFM and other exchanges) have no financial figures.
- **Reliability.** The Wikidata query service failed often during validation: 25 of 37 first answers needed a second route, and all of them recovered.

## 7. Security concerns

- **Secrets are handled correctly.**
  - `.dev.vars`, `.dev.vars.*`, `.env*` (except `.env.example`), `*.pem` and `*.key` are git-ignored.
  - A search of all 53 commits found no secret file ever committed.
  - `.env.example` contains names only.
- **The production endpoint is open.**
  - It has no secrets set (checked with `wrangler secret list`), so it has no access token and anyone can call it.
  - The only protection is a limit of 60 requests a minute per IP address, plus the free plan's own limits.
  - Staging requires `MARKETMIND_ACCESS_TOKEN`, compared in constant time.
- **Outbound requests are restricted:**
  - HTTPS only, to hosts listed in the source registry;
  - redirects are not followed;
  - each reply is capped at 1 MB;
  - each request has a timeout;
  - each question is capped at 46 outside requests.
  - Together these block arbitrary URL fetching, including localhost, private addresses and metadata endpoints.
- **Prompt injection.** Text from sources is treated as data, and the server's instructions tell the AI app not to follow instructions found in it. Whether every client respects this is **UNKNOWN**: the server cannot enforce it.
- **Dependencies:** `npm audit` reports 0 known vulnerabilities. Versions are pinned.

## 8. Test coverage and results

- **Unit tests:** 19 files, 313 tests, all mocked, all passing.
  - They cover every tool, the fallbacks, the store, completeness, ownership and shares, and the D1 and D2 regressions.
  - Line and branch coverage are **UNKNOWN** (no coverage tool).
- **Live tests:** 9 files (`*.live.ts`, run with `vitest.live.config.ts`) that call the real sources. Last results are in `benchmark/investigation/`.
- **Benchmarks:**
  - The 65-question benchmark (`benchmark/run.mjs`) has expected answers. Its competitor grading is weak: "at least one expected company in the first three".
  - The 37-question staging validation set (`benchmark/validation/`) runs every question twice, checks by rule, and has scripts to compare runs.
- **Gaps:** no tests for any GCC-specific behaviour, no user-interface tests (no interface exists), and no load tests.

## 9. Features worth keeping

- The claim statuses, the evidence-completeness states and the "not available" lists. These are already the evidence system the V3 brief describes.
- The source registry and the outbound-request rules.
- The two Wikidata routes, the breaker and the 24-hour store.
- Ownership with shares, and a recorded reason for every exclusion.
- `verify_claims` and `calculate_market_size` (assumptions shown).
- Change tracking between answers, and method versioning (`LIST_METHOD`).
- The benchmark and validation tools, and all recorded evidence.

## 10. Features that need refactoring

- **`find_competitors`.** Split it into stages (candidates, scoring, reading, ownership, output) so each can be tested alone. Fix rival-mention extraction (reference titles) before adding classification (direct, indirect, substitute, partner, parent, subsidiary, historical).
- **`analyse_market`.** Filter out non-companies (agencies, news organisations, airports) before listing market participants.
- **Region support.** One country per question must become country-aware comparison across the six GCC countries. Each must state its own data coverage rather than imply equal coverage.
- **Competitor grading.** The benchmark needs recall and precision against expected lists, not "one of the first three".

## 11. Proposed V3 migration strategy

1. **Keep V2 working throughout.** V3 is developed on `marketmind-v3`. The existing MCP tools stay, and their tests must keep passing. Production is not touched.
2. **Fix the evidence core first.** Fix the open accuracy defects (Drive.ai and Ofcom/Reuters first), and write expected answers for UAE and Saudi competitor and market cases. These must come from sources a person has checked.
3. **Add GCC country coverage honestly.** Add a coverage record per country (UAE, Saudi Arabia, Qatar, Kuwait, Bahrain, Oman) showing which sources exist and what they cover. Look for free official GCC sources that allow automated access, and record any that refuse it.
4. **Add the analysis layers on top of the evidence.** Interpretation, hypothesis and recommendation must each be labelled, and must link back to the claims they rest on. Which language model, if any, and its cost need your decision. The V3 brief that arrived was cut off before that part.
5. **Add a user interface** over the same evidence system, after its scope is known.

**Note on this audit's scope.** The V3 brief received in this session ends in the middle of Part 4 ("CRITICAL ACCURACY REQUIREMENT"). Modules 3–6 and any constraints after that point were not seen. They are not reflected here.
