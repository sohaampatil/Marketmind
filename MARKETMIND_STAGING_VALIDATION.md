# MarketMind V2: staging validation

How to check staging with real research over the next few days, how to record problems, what the first validation run found, and the fixes for its two defects (D1 and D2). Production and `main` are not touched by any of this.

## Baseline

| | |
|---|---|
| Git tag | `v2-staging-baseline-2026-12-20` (commit `6fe218c` on `marketmind-v2`) |
| Staging version at the baseline | `d72f41a0-d303-483c-a3e7-630187db4131` |
| Staging version now (D1 and D2 fixed) | `3e749b07-b557-4e05-a4b7-0a8c30f7fbaa`, from commit `5752466` on `marketmind-v2` |
| Staging address | https://marketmind-mcp-staging.marketmind-mcp.workers.dev/mcp (needs the access token) |
| Production (not changed) | `ea61957f-cdcd-439f-b00c-f341f5b65bf8`, `main` at `5fc5c3d` |

To see the baseline code at any time: `git checkout v2-staging-baseline-2026-12-20`. To go back to staging's baseline version if staging is ever changed: `npx wrangler rollback d72f41a0-d303-483c-a3e7-630187db4131 --name marketmind-mcp-staging` (this changes staging only).

## Daily use: three ways

**1. Through Claude (the usual way).** Use the `marketmind-staging` connector as you would for real research. When an answer looks wrong, note the time and your exact question, then save the evidence with way 2.

**2. One question, saved as evidence.** In a terminal, in the `marketmind-mcp` folder:

```
node benchmark/validation/ask.mjs find_competitors company_name="Tesco"
node benchmark/validation/ask.mjs search_company company_name="Tata Motors" country=IN
node benchmark/validation/ask.mjs analyse_company company_name="Siemens"
node benchmark/validation/ask.mjs analyse_market industry=airline country=AE
node benchmark/validation/ask.mjs research_question question="How big is the coffee market in Kenya?" country=KE
node benchmark/validation/ask.mjs company_financials company_name="Microsoft" period=2023
node benchmark/validation/ask.mjs compare_companies --json "{\"company_names\":[\"Uber\",\"Lyft\"]}"
```

Each run prints the time taken, the completeness label, failed or recovered sources, the sources cited, any list, and rule-based warnings under "Check these". It saves the whole answer in `benchmark/validation/my-questions/` and adds a row to `benchmark/validation/my-questions/log.csv`, which opens in Excel. The token is read from `.dev.vars.staging` and never printed.

**3. The whole test set again.** `node benchmark/validation/run.mjs` asks all 37 questions twice (about 15 minutes). `node benchmark/validation/run.mjs rivals-` asks only the competitor questions. Results go to `benchmark/validation/runs/<time>/results.json` and `results.csv`. Running it once a day shows whether answers drift.

## Recording a problem

Add a row to [benchmark/validation/PROBLEMS.md](benchmark/validation/PROBLEMS.md): the time, your exact question, the kind of problem, how serious it is, what was wrong, what you expected and how you know, and the saved evidence file. The kinds and severities are listed at the top of that file. Short notes are enough; I can reproduce from the question and the evidence file.

## What the "Check these" warnings mean

They are rules, not verdicts. A person decides.

| Warning | Meaning |
|---|---|
| `error` | An error reply, or the server could not be reached |
| `no_citations`, `citation_without_url`, `claim_without_source` | A source is missing or has no link |
| `duplicate_entity` | The same company is listed twice |
| `same_group_listed` | A competitor in the list belongs to the same ownership group. A minority stake (`minority_stake`) or shares that disagree (`ownership_unclear`) do not count: those companies are meant to be listed |
| `left_out_without_reason` | A company in `left_out` has no reason |
| `listed_and_left_out` | A company is both listed and left out |
| `check_non_company` | A listed entry's description suggests it may not be a company (an airport, a list, a person) |
| `source_failed` | A source failed and nothing replaced it; the label should be INCOMPLETE |
| `stale_copy_used` | An older stored copy was used; the label should be STALE |
| `repeat_list_differs` | The same question asked twice in a row gave a different list |

## The test set

[benchmark/validation/questions.mjs](benchmark/validation/questions.mjs): 37 questions, 18 countries, each asked twice.

| Kind | Count | Examples |
|---|---|---|
| Company facts (`search_company`) | 4 | Unilever, Tata Motors, Samsung Electronics, Petrobras |
| Company details (`analyse_company`) | 4 | Siemens, Woolworths Group, Saudi Aramco, Safaricom |
| Competitor lists (`find_competitors`) | 16 | Lufthansa, Tesco, Toyota, Spotify, Grab, Nestlé, Careem, Shopify, Heineken, Flipkart, Walkers (a PepsiCo brand), and 4 benchmark companies |
| Market research (`analyse_market`) | 5 | airline UAE, software Germany, food delivery India, telecoms UK, retail Brazil |
| Research questions (`research_question`) | 3 | e-commerce Indonesia, Vietnam growth, Spotify's competitors |
| Financials, comparison, report, claim | 5 | Microsoft, Netflix, Uber vs Lyft, electric vehicles Norway, Canada inflation |

Six questions are also in the 65-question benchmark (Emirates, BMW, PepsiCo and FedEx competitors, Netflix revenue, Canada inflation); their answers are compared with the benchmark run on the same staging version.

Forced source failures cannot be made on staging without changing it, so they are tested on this computer with the same code: `npx vitest run --config vitest.live.config.ts tests/traits-audit.live.ts` (traits query made to fail) and `tests/wikidata-unavailable.live.ts` (query service made to fail).

## First validation run: results (20–21 December 2026)

Run against staging `d72f41a0` from the baseline code. Raw records:
- [benchmark/validation/runs/2026-12-20T14-17-29-417Z/](benchmark/validation/runs/2026-12-20T14-17-29-417Z/results.json): the full set, 74 calls.
- [benchmark/validation/runs/2026-12-20T15-54-34-019Z/](benchmark/validation/runs/2026-12-20T15-54-34-019Z/results.json): three questions asked again.
- [benchmark/investigation/traits-audit-live.json](benchmark/investigation/traits-audit-live.json): the traits investigation.

**Interruptions, recorded and not hidden.** This computer went into standby several times during the work (Windows Kernel-Power events 506/507; times in IST):

| Standby | What it affected |
|---|---|
| 19:48–20:43 | The Saudi Aramco call hung for 54 minutes, then failed with "terminated" |
| 20:46–20:49 | The Grab call took 204 s |
| About 20:55, network disconnected | Retail in Brazil failed with "fetch failed" in under 0.1 s, before reaching staging |
| 22:46–00:22, 00:29–00:47 | Five traits-audit cases were interrupted |

Those three staging questions were asked again at 15:54 UTC (all answered), and the audit cases were run again. The figures below use the repeated answers. No staging fault was involved: the failed calls never reached staging, or waited on a sleeping computer.

### Answers

| | First ask (37) | Same question again (37) |
|---|---|---|
| Error replies | 0 | 0 |
| Time: median / P95 / slowest | 11.8 s / 24.6 s / 25.5 s | 0.20 s / 0.57 s / 3.3 s |
| COMPLETE | 28 | 29 |
| PARTIAL | 5 (4 company details, Uber vs Lyft) | 5 |
| NO_RELIABLE_DATA | 2 (Walkers, e-commerce Indonesia) | 2 |
| CONFLICTING | 1 (Vietnam growth: sources differ) | 1 |
| INCOMPLETE | 1 (retail Brazil: the World Bank timed out; named in the answer) | 0 |
| STALE | 0 | 0 |

- **The query service failed often.** 25 of the 37 first answers needed at least one second route (company facts, details, descriptions or traits). All 25 recovered, and none used a stale copy.
- **Time by kind (first ask, median):** competitor lists 19.8 s (slowest 25.5 s); markets 15.3 s; company facts 9.7 s; details 2.5 s; research questions 1.9 s; financials 1.7 s.
- **Citations:** 553 in the first answers. Every research and claim result (39 of 39) has a source with a link. After the rule fixes below, no answer had a citation without a link.
- **Repeat questions:** every repeated list was identical to the first. The change check said `no_change` 16 times and `first_answer` 10 times (questions never asked before).
- **Checking rules:** the rules that flag problems were wrong at first. They counted source fingerprints and change-history entries as citations without links, and missed where `verify_claims` keeps its sources. I fixed the rules, not staging, and recounted from the saved answers.

### Compared with the 65-question benchmark

Six questions are in both sets. All six give the same answer as the benchmark run on the same staging version (final-pass run 2):
- the Emirates, BMW, PepsiCo and FedEx lists are identical, entry for entry and in order;
- Netflix 2023 revenue is 33.723 billion USD, VERIFIED;
- "Inflation in Canada was 6.8% in 2022" is VERIFIED against the World Bank, IMF and ILOSTAT.

### The second traits source (question 5)

**Method.** For each of 12 companies (Emirates, PepsiCo, Maersk, Zomato, Vodafone, Lufthansa, Tesco, Toyota, Spotify, Heineken, Careem, Walkers):
- the traits of its 50 similar articles were taken from both routes;
- every value that differed was looked up in Wikidata's entity API, to find its rank and whether a preferred value sits beside it;
- find_competitors was run normally and with only the traits query failing.

The breaker was switched off in this test only, so the result is about traits alone.

**Values** (600 entries):
- 556 identical (92.7%).
- 26 entries returned by one route only: 25 only by the index, 1 only by the query service.
- **21 values the index added come from statements Wikidata marks as deprecated, that is, wrong or outdated.** Examples: Vodafone Italy "owned by Vodafone" (it was sold); Berlin-Tegel Airport "international airport"; Grab typed as "software".
- **15 more are lower-ranked values beside a preferred one.** Examples: Condor "owned by Lufthansa", a former owner; Telefónica "owned by BlackRock", a shareholder.
- Every differing value (36 of 36) is explained by rank; none comes from a route reading the data wrongly. The 26 entries returned by one route only were not classified; in 10 of the 12 companies they changed nothing in the list.

**Effect on answers:**

| | Result |
|---|---|
| Same companies listed | 10 of 12 |
| Same order | 9 of 12 (Toyota's order changed; its companies did not) |
| Duplicate companies | 0 |
| Two descriptions of one company | 0 |
| Same-group companies listed | 0 |
| **Lufthansa** | **Condor disappears**, and is not mentioned in `left_out` |
| Vodafone | Orange Group in, Millicom out. That run also lost company facts to the request limit, so this change cannot be pinned on traits alone |

The Lufthansa case also happened on staging. In the validation run, Lufthansa's traits came from the second route, and Condor is missing from the COMPLETE answer at 15:13 UTC.

**Request limit.** In the test, 8 of 12 traits-down answers were INCOMPLETE. Some lookups were refused by MarketMind's limit of 46 outside requests per question (13 times), next to 66 real query-service timeouts. This is mostly a test effect: with the breaker off, every timed-out query is tried before its fallback. On staging, with the breaker on, all 25 recovered answers were COMPLETE and none reached the limit. Each INCOMPLETE answer named what failed.

**Conclusion on question 5:**
- The second traits source added **no** duplicate entities and **no** conflicting descriptions.
- It **can** bring in outdated or lower-ranked owner, type and industry values. In 1 of 12 companies (Lufthansa), this silently removed a real competitor (D1 below).
- Lists were otherwise stable: 10 of 12 the same.

## Defects found

Both defects were fixed on staging on 21 December 2026, with your approval. See [Fix round: D1 and D2](#fix-round-d1-and-d2-21-december-2026) below. The descriptions here are kept as they were found.

### D1 (major, from the second traits source): a former owner silently removes a competitor (fixed)

- **What happens.** When the traits query fails, traits come from Wikidata's search index, which keeps statements of every rank and cannot tell which are current. [src/tools/find-competitors.ts](src/tools/find-competitors.ts) lines 379 and 407 drop any candidate whose traits list the company as an owner, without adding it to `left_out`. So Condor, once Lufthansa's, is dropped from Lufthansa's list, and the answer still says COMPLETE.
- **Proposed fix.**
  - When traits come from the index, do not use their owner values to drop candidates. Let such candidates go through the ownership step, which uses best-rank facts. That step puts every exclusion in `left_out`, with its evidence.
  - Also, any candidate dropped at lines 379 and 407 should be listed in `left_out` with the reason, so nothing is dropped silently.
  - Add a unit test where the index lists a former owner.
- **Cost.** No extra requests. It touches the find_competitors candidate filter only.
- **Not fixed by this:** deprecated type and industry values can still move a candidate up or down the ranking. The evidence above shows small order changes only.

### D2 (major, from the ownership step): a 20% shareholder is treated as the owner (fixed)

- **What happens.** Toyota's list leaves out Subaru with "It belongs to Toyota", quoting Wikidata's "Subaru Corporation: owned by (P127) Toyota". But that statement carries the qualifier "proportion (P1107) 0.20". Toyota holds 20% of Subaru Corporation, and three other shareholders are listed beside it. A real competitor is removed, and the answer presents a partial stake as ownership.
- **Proposed fix.** Read the P1107 proportion with P127 statements, on both facts routes. Treat an owner below 50% as a shareholder: show it in the chain as "holds 20%", and do not use it to exclude a competitor. Add the Toyota–Subaru case as a unit test.
- **Cost.** It changes the facts query and the entity-API route, and needs the facts-agreement live test run again.
- **Scale.** Of the 2 exclusions in this run that rely on an owner statement, this is the one that is wrong (Uber Eats → Uber is right).

### Problems found that were already there before V2 (production has them too)

- **Drive.ai listed as Grab's competitor with high confidence.** The "evidence" is a news headline in Wikipedia's reference list ("…Gets Backing From Uber Rival Grab…"), which says the opposite. Production gives the same entry.
- **Ofcom (a government agency) and Reuters (a news agency) listed among UK telecom companies.** Wikidata gives them that industry. Both routes return them (100 of 100 identical in the earlier agreement test).
- **Walkers: no competitors found.** Production gives the same NO_RELIABLE_DATA answer.
- **Minor:** Spotify's `left_out` lists "Napster" twice.
- **Already known:** an airport can still appear as a competitor (Warsaw Modlin for Wizz Air).

## Fix round: D1 and D2 (21 December 2026)

Staging only. Production (`ea61957f`) and `main` (`5fc5c3d`) were not changed. Commits on `marketmind-v2`: `981ccd1`, `0949c11`, `c3df564`, `5752466`. Staging is now `3e749b07-b557-4e05-a4b7-0a8c30f7fbaa`.

### What changed

- **Shares are read.** Both facts routes (query service and entity API) now read the "proportion (P1107)" share on "owned by (P127)" and "subsidiary (P355)" statements, with its unit. Wikidata records most shares as fractions, but some in percent: Toyota's 4.94% of Suzuki is recorded as 4.94 with unit "percent".
- **Ownership is graded.** Each share is full, majority, half, minority, not stated, or conflicting.
  - Control: full or majority. "Not stated" also counts as control, because the statement says "owned by" or "subsidiary".
  - 50% counts as control only with a subsidiary or parent-organisation statement as well. VodafoneZiggo is a real 50/50 case.
  - A minority stake is not control. The company is listed, marked `minority_stake`, with the share and the statement quoted.
  - Shares that disagree are marked `ownership_unclear`. The company is listed, and the answer is CONFLICTING.
- **D1: traits no longer exclude anyone.** Owner values from traits, from either route, no longer drop candidates. The category search no longer hides companies the company owns. Only the ownership step, using current best-rank facts with shares, leaves a company out.
- **Every exclusion is recorded.** Every company left out has a reason, its Wikidata id and a source. Where ownership decided, it also has the chain. The exclusions for a subsidiary, parent or shared name now say which one applied, with the share.
- **Own brands are checked before the shortlist** (`5752466`). After the D1 change, the company's own brands took places in the 45-candidate shortlist and pushed real competitors out. For Talabat, three Delivery Hero brands pushed Bolt Food to place 46. Candidates whose traits name the company or its parent as owner are now checked first by the ownership step. Only those it confirms are in the group are left out, with their reason. Alternating runs showed no extra requests: Toyota 30 and 38 against 30 and 41 before; Talabat 30 against 34.
- **Honest completeness.**
  - If the company's own owners or the early ownership check cannot be looked up, the answer is INCOMPLETE.
  - If an ownership chain is cut short by the lookup limit, the answer is PARTIAL, with `not_available`. Heineken is now PARTIAL for this reason: Grolsch's chain was cut short.

### Root causes addressed

- **D1.** Wikidata's search index keeps statements of every rank, including ended and deprecated ones. The old filter dropped any candidate whose index traits named the company as owner. Condor's index traits still name Lufthansa, which owned it until 2009.
- **D2.** The ownership step read "owned by" without its share. Toyota's 20% of Subaru Corporation was therefore read as ownership.

### Tests

- **Unit tests:** 313 of 313 pass (291 before, plus 22 new in [tests/ownership-shares.test.ts](tests/ownership-shares.test.ts)). The type check is clean. Before the fix, all the new D1 and D2 tests failed on the old code.
  - D1: Condor stays in Lufthansa's list when the index names Lufthansa as owner. With a current 95.5% share it is left out, with the exact reason, the statement and the chain.
  - D2: Subaru Corporation (20%), Mazda (5%) and Suzuki (4.94%, recorded in percent) are listed as minority stakes. Daihatsu and Hino are left out, with their shares.
  - Full (100%), majority (51%), half (50%), no share stated, minority, and conflicting shares (20% and 60%) are each tested.
  - Every company is either listed or left out with a reason.
  - When the parent's facts, or the early check, cannot be fetched, the answer is not COMPLETE.
  - Deprecated and ended statements never reach the facts used for ownership.
- **Live tests:** 4 of 4 for Toyota and Lufthansa, on the ownership step and the whole tool ([benchmark/investigation/ownership-shares-live.json](benchmark/investigation/ownership-shares-live.json)).
  - Facts agreement, both routes, shares included: 11 of 11 companies identical ([fix-d1-d2-facts-agreement.txt](benchmark/investigation/fix-d1-d2-facts-agreement.txt)).

### Validation set, before and after

Before: the first run. After: staging `3e749b07`, folders [2026-12-21T09-37-32-266Z](benchmark/validation/runs/2026-12-21T09-37-32-266Z/results.json) and two re-asked questions. Unilever and Walkers failed on this computer with "fetch failed" in under 0.2 s, before reaching staging. Full comparison: [fix-d1-d2-validation-comparison-2.json](benchmark/investigation/fix-d1-d2-validation-comparison-2.json).

| | Before | After |
|---|---|---|
| Error replies | 0 | 0 |
| COMPLETE / PARTIAL / NO_RELIABLE_DATA / CONFLICTING / INCOMPLETE | 28 / 5 / 2 / 1 / 1 | 28 / 6 / 2 / 1 / 0 |
| First ask: median / P95 / slowest | 11.8 / 24.6 / 25.5 s | 8.9 / 17.8 / 20.2 s |
| Repeat: median | 0.20 s | 0.20 s |
| Citations | 553 | 653 |
| Claims with a source | 39 of 39 | 39 of 39 |
| Companies left out, each with a reason | 51 | 130 |
| Warnings | 1 (retail Brazil: a source failed) | 0 |

**List changes:**
- Lufthansa: Condor in (D1 fixed), TUI fly Deutschland out.
- Toyota: Mazda in, marked as a 5% minority stake (D2 fixed); Mitsuoka out.
- PepsiCo: Keurig Dr Pepper out. Emirates: Kuwait Airways in, Philippine Airlines out. **Neither is caused by the fix.** The code before the fix (`0639892`), run minutes apart against the same live data, gives the same two lists. Keurig Dr Pepper is no longer among Wikipedia's similar articles for PepsiCo ([evidence](benchmark/investigation/fix-d1-d2-list-changes-old-vs-new-code.json)).
- The other 12 lists: identical, in order.

**State changes:**
- Heineken: COMPLETE → PARTIAL, because a chain was cut short (the new rule).
- Retail Brazil: INCOMPLETE → COMPLETE (the World Bank answered this time).

### 65-question benchmark, before and after

Baseline: final-pass run 2 on `d72f41a0`. Runs 3 and 4 used the final staging `3e749b07`; runs 1 and 2 used `291d0323`, before the early ownership check. Files: `benchmark/investigation/fix-d1-d2-results-staging-{1..4}.json` and `fix-d1-d2-benchmark-comparison-{1..4}.json`.

| | Baseline | Run 3 | Run 4 |
|---|---|---|---|
| Correct / wrong / not answered | 65 / 0 / 0 | 63 / 0 / 2 | 63 / 0 / 2 |
| Factual claims with source and evidence | 356 of 356 | 340 of 340 | 352 of 352 |
| Figures found in their evidence, with a period | 220 of 220 | 209 of 209 | 220 of 220 |
| Expected competitors in the first three | 18 of 24 | 16 of 24 | 16 of 24 |
| COMPLETE / INCOMPLETE | 40 / 3 | 32 / 10 | 40 / 2 |
| Median / P95 / slowest | 1.17 / 11.5 / 19.2 s | 1.75 / 14.5 / 24.6 s | 1.35 / 17.8 / 24.7 s |

- **Not answered:** every unanswered question in every run failed on this computer with "fetch failed", in under 0.6 s, before reaching staging. Each of those questions was answered in the other runs. None is a staging failure, and none was counted as correct.
- **Wrong answers:** none in any run.
- **Run 3's INCOMPLETE answers:** 7 official-figure answers (Netflix, Nike, Canada, Turkey, China, Australia, UAE) were INCOMPLETE, each after about 9 s. These tools were not changed. Run 4, half an hour later, gave COMPLETE for all 7. So this was an outside source failing for a while, and the answers said so.
- **Competitors in the first three, 18 → 16:**
  - PepsiCo lost Keurig Dr Pepper: the data change above.
  - Talabat: Just Eat Takeaway is now third, pushing Deliveroo to fourth. Wikidata says Delivery Hero, Talabat's parent, holds 10.02% of Just Eat Takeaway. The old code dropped it silently as "owned by Talabat's parent". It is now listed as a minority stake, which is D2 working as intended, but the benchmark scores it lower.
- **Latency:** answers reused from storage are as fast as before. Freshly built competitor lists were slower in the first run after deployment: median 15.9 s against 9.4 s in the baseline's first run. Request counts did not grow in the alternating test, and the Wikidata query service was often unavailable during these runs, which makes the slower second route run. **The cause is not established.**

### Remaining known defects

- **"No share stated" counts as control.** ITA Airways is left out of Lufthansa's list as a "subsidiary (P355) of Lufthansa" with no share. Lufthansa actually holds about 41%, but Wikidata has no share on the statement.
- **Outdated shares in Wikidata are used as given.** For example, Daihatsu is recorded at 51.33%. It is still control, so the result is the same.
- **Lookup limits:** when a chain is cut short, the answer is PARTIAL (Heineken: Grolsch).
- **Deprecated types and industries from the search index can still move a candidate up or down the ranking.** This was not part of D1.
- **Candidates at the edge of the 45-candidate shortlist vary from run to run.** This happens with the old code too, because the candidate set changes with the Wikidata route used. Bolt Food and Swvl for Talabat are examples.
- **Problems from before V2 (not fixed, out of scope):**
  - **Drive.ai** is listed as Grab's competitor. Root cause: the rival-mention search matches text inside reference titles ("…Gets Backing From Uber Rival Grab…"), and the rivalry is credited to the article's subject.
  - **Ofcom and Reuters** are listed among UK telecoms. Root cause: Wikidata gives both the industry "telecommunications industry", and analyse_market does not exclude government agencies or news agencies.
  - **Walkers: no competitors.** Root cause only partly established. Giving the industry ("snack food") turns off similar articles and rival mentions, and the category search found no candidate with evidence.
  - **An airport can appear as a competitor** (Warsaw Modlin for Wizz Air).
- **Spotify's two "Napster" entries** are two different Wikidata items (Q64577763 and Q275141), now shown with their ids. This is not a defect.

## Recommendation

**Keep the fixes on staging. Do not release to production yet.**
- D1 and D2 are fixed, with regression tests and live evidence.
- Every company left out now has a reason.
- No regression in accuracy: no wrong answers, and every claim and figure is backed by its evidence.
- Two list changes were proven to come from the data, not the code.
- The drop in "expected competitors in the first three" comes from one data change and one correct minority-stake listing.
- Open points before production:
  - the slower cold competitor lists (cause not established);
  - the "no share stated" rule (ITA Airways);
  - the problems from before V2.
- Continue real-world use on staging for the remaining days.
