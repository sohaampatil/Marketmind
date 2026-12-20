# MarketMind V2: staging validation

How to check staging with real research over the next few days, how to record problems, and what was found in the first validation run. Production and `main` are not touched by any of this.

## Baseline

| | |
|---|---|
| Git tag | `v2-staging-baseline-2026-12-20` (commit `6fe218c` on `marketmind-v2`) |
| Staging version | `d72f41a0-d303-483c-a3e7-630187db4131` |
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
| `same_group_listed` | A competitor in the list belongs to the same ownership group |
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

Neither defect has been fixed. Staging is unchanged, as you asked; each needs your approval first.

### D1 (major, from the second traits source): a former owner silently removes a competitor

- **What happens.** When the traits query fails, traits come from Wikidata's search index, which keeps statements of every rank and cannot tell which are current. [src/tools/find-competitors.ts](src/tools/find-competitors.ts) lines 379 and 407 drop any candidate whose traits list the company as an owner, without adding it to `left_out`. So Condor, once Lufthansa's, is dropped from Lufthansa's list, and the answer still says COMPLETE.
- **Proposed fix.**
  - When traits come from the index, do not use their owner values to drop candidates. Let such candidates go through the ownership step, which uses best-rank facts. That step puts every exclusion in `left_out`, with its evidence.
  - Also, any candidate dropped at lines 379 and 407 should be listed in `left_out` with the reason, so nothing is dropped silently.
  - Add a unit test where the index lists a former owner.
- **Cost.** No extra requests. It touches the find_competitors candidate filter only.
- **Not fixed by this:** deprecated type and industry values can still move a candidate up or down the ranking. The evidence above shows small order changes only.

### D2 (major, from the ownership step): a 20% shareholder is treated as the owner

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

## Recommendation

**Do not release to production yet.**
- Accuracy against the benchmark held: 6 of 6 overlapping answers are identical.
- There were no error replies or stale answers on staging, and every one of 25 real query-service failures was recovered.
- But D1 and D2 both remove real competitors without telling the user the right reason. D1 is caused by the second traits source.

I suggest you approve fixes for D1 and D2. I would then deploy them to staging only, run this validation set and the 65-question benchmark again, and continue your real-world use for the remaining days.
