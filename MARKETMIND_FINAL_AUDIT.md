# MarketMind V2: final audit

Date: 18 December 2026. Branch `marketmind-v2`. This audit covers the whole system as it is now. Earlier problems 1–17 and their fixes are in [the first audit](MARKETMIND_SYSTEM_AUDIT.md); they are not repeated here.

## How the audit was done

Every source file in `src/` was read, area by area, against the questions in the stabilisation brief: does each failure name the right provider and operation, can old or missing data be mistaken for current evidence, can one company be counted twice, are figures calculated in code, and can outside text reach the AI app as instructions. Findings were checked by writing a test that shows the problem (mocked replies), or by a live call. Severity reflects the effect on the accuracy of answers.

## Findings, most serious first

| # | Area | Finding | Severity | Status | Evidence |
|---|---|---|---|---|---|
| F1 | Provider attribution | Failures of Wikidata were reported as Wikipedia failures. The Wikipedia module also calls Wikidata (title lookup, `www.wikidata.org`) and stamped its own name on those errors. `find_competitors` said "Wikipedia could not be reached" whatever failed in the similar-company step (which uses Wikipedia **and** Wikidata). `research_question` hard-coded "Wikidata" for lookup failures and detected competitor failures by matching message wording. | High | **Fixed.** The provider is now taken from the host that failed and carried on the error. Every message names the real provider and the operation. | Tests: "names Wikidata, and not Wikipedia, when Wikidata's traits query fails", "names Wikidata when the lookup of Wikipedia titles fails" ([tests/wikipedia.test.ts](tests/wikipedia.test.ts)) |
| F2 | Evidence completeness | Answers had no common way to say how complete their evidence was. A failed source appeared only as free text, so an AI app could present a partial answer as complete. | High | **Fixed.** Every tool answer now starts with `evidence_completeness`: one of COMPLETE, PARTIAL, INCOMPLETE, CONFLICTING, UNVERIFIED, NO_RELIABLE_DATA, with the reason, the failed operations and data freshness. Text reports start with it too. | Test: "gives each of the six states in the right situation" ([tests/reliability.test.ts](tests/reliability.test.ts)) |
| F3 | Absence of evidence | When a source failed and nothing was found, the answer could read as "nothing exists". | High | **Fixed.** "Nothing found" with a failure is INCOMPLETE ("this does not show that none exists"), not NO_RELIABLE_DATA. | Test: "does not report 'no data' when a source failed" |
| F4 | Corporate relationships | Related companies were treated as unrelated competitors (for example BT Group and EE). Wikidata's owner statements (P127) were not read for company facts. | High (named in the brief) | **Fixed.** Parent, subsidiary, owner, brand and same-parent links are read and shown; related companies stay listed but are marked as one group, and counts use groups. See [the entity resolution document](MARKETMIND_ENTITY_RESOLUTION.md). | Live: Vodafone answer links BT Group and EE, `independent_groups: 9` of 10 names. Tests in both test files |
| F5 | Double counting | The SWOT rule "has at least N named competitors" counted names, so a parent and its subsidiary counted twice. | Medium | **Fixed.** It counts corporate groups. | Test: "counts a parent and its subsidiary as one competitor" ([tests/research.test.ts](tests/research.test.ts)) |
| F6 | Retries | One retry after a fixed 500 ms, no backoff or spread. Health counted every attempt, so retries would have paused a source sooner. | Medium | **Fixed.** Three attempts in all, exponential backoff with jitter, capped at 3 s; health counts each request once after its retries. | Tests: "retries (mocked)" block |
| F7 | Wrong-shape replies | A reply that arrived (HTTP 200) but had the wrong shape was rejected but not recorded as a failure, so the answer did not say a source had failed. | Medium | **Fixed.** Recorded as `invalid_response` of that provider. | Test: "records a reply that arrives (HTTP 200) but has the wrong shape" |
| F8 | Freshness | Only `research_question` said when data was reused from memory. | Medium | **Fixed.** Every answer gives `data_freshness` per provider, with the fetch time of reused data. Expired copies are never used (tested with a mocked clock). | Tests: "memory copies and freshness" block |
| F9 | Error replies | When a tool failed completely, the reply named only the last error. | Medium | **Fixed.** Error replies list every provider and operation that failed, without internal details. | Tests: "names every failed provider in a tool's error reply", "lists several failed providers at once" |
| F10 | Untrusted text | Eurostat's industry label and status flag, and ILOSTAT's source note, were not cleaned. | Low | **Fixed.** | [Security report](MARKETMIND_FINAL_SECURITY_REPORT.md) |
| F12 | Valid "nothing found" treated as failure | When no Wikipedia article calls a company a rival, Wikipedia correctly replies with no `pages` list (checked directly against the live API for Swiggy: `{"searchinfo":{"totalhits":0},"search":[]}`). The expected shape required that list, so the reply was rejected. Before F7 this hid the evidence step silently; after F7 it showed as a false "Wikipedia failed", and every Swiggy answer was INCOMPLETE (20 of 20 in the repeat test). The test mock always included the list, so no test caught it. | Medium | **Fixed.** The list is optional; the mock now answers like the real service. Live re-check: Swiggy COMPLETE, no failed operations. | Test: "does not report a failure when no article calls the company a rival" fails without the fix, passes with it |
| F13 | Waiting after timeouts | The first version of F6 also tried timed-out quick lookups three times, which raised one step's worst case from about 14 s to about 22 s. Seen in a live run during a Wikidata outage. | Low | **Fixed.** Timeouts are tried twice in all, as before. | Test: "reports API errors, redirects, lost connections and timeouts" |
| F11 | Entity type | A company whose parent recorded the link only on its own side (P355) was typed "company" with no parent (seen live for EE). | Low | **Fixed.** | Test: "makes an entity a subsidiary when only its parent records the link" |

## Areas checked and found sound

- **Calculations** ([src/research/calculate.ts](src/research/calculate.ts)): done in code, with formulas and steps returned; results from user inputs are ESTIMATED and now UNVERIFIED in completeness.
- **Claim checking** ([src/research/verify.ts](src/research/verify.ts), [src/research/claims.ts](src/research/claims.ts)): matches unit, year and direction; disagreeing sources give CONFLICTING; the benchmark's 10 false claims were all rejected before and after.
- **Citations**: every factual claim carries a source and evidence (334 of 334 in the baseline run; see the accuracy report).
- **compare_companies**: refuses to compare one Wikidata entry with itself, and warns about different years and currencies.
- **Determinism**: competitor lists were made repeatable in commit `5489c39`; corporate groups are sorted by ID and tested for order independence.
- **Security**: see the security report. No critical or high issue.

## Not fixed, and why

| Item | Why it remains |
|---|---|
| Processing time on Cloudflare's free plan (problem 16 in the first audit) | Fresh server copies need 145–153 ms of processing against a 10 ms allowance that is loosely enforced. Cut-off replies remain possible. Fixing it fully needs the paid plan (a cost) or a large redesign. See [the performance investigation](MARKETMIND_PERFORMANCE_INVESTIGATION.md). |
| Market shares, prices, customer opinions, private-company accounts | No free source provides them. Answers list them as not available. |
| Group structure from official registers | Wikidata only. Companies House needs a key that is not set on staging. |
| More than one level of parent companies | Only direct links are read, to keep within the 46-request budget per answer. |
| Health and memory copies lost on restart | No database on the free plan. |
| Staging deployment of this version | Blocked on 18 December 2026: Cloudflare rejected the saved login (see [deployment readiness](MARKETMIND_DEPLOYMENT_READINESS.md)). |
