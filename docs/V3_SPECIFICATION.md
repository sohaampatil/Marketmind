# MarketMind V3: specification

**MarketMind: GCC Marketing Intelligence & Growth Platform.** *From Market Research to Marketing Decisions.*

This specification builds on the V2 code as audited in [V3_BASELINE_AUDIT.md](V3_BASELINE_AUDIT.md). The audit takes precedence over assumptions about what V2 can do.

**Where each requirement comes from:**
- **[Brief]**: from the V3 master brief as received. The received text ends partway through Part 4, at "CRITICAL ACCURACY REQUIREMENT" under Module 2.
- **[Heading]**: an area you named in your decisions of 21 December 2026, without the brief's detailed text. Its requirements below are my proposal, **for your review**. They are not quoted from you.
- **[Audit]**: required by a finding in the baseline audit, the GCC coverage measurement or the security finding.

## 1. Purpose and users [Brief]

Help marketers, brand managers, market researchers, founders and strategists move through one workflow, sharing one evidence system:

market understanding → competitor intelligence → consumer understanding → brand and product strategy → campaign planning → performance analysis → learning and optimisation.

It must not become a collection of unrelated AI generators. It is a portfolio and learning project: no billing, payments, subscriptions or enterprise account management.

## 2. Countries [Brief, Audit]

- **Scope.** The six GCC countries: UAE, Saudi Arabia, Qatar, Kuwait, Bahrain, Oman. The UAE and Saudi Arabia are validated first.
- **Coverage per country.** Every answer states the coverage for its country, as measured in [V3_GCC_COVERAGE.md](V3_GCC_COVERAGE.md). It never implies equal coverage: for example, Kuwait's earnings and retail employment figures are from 2016.
- **Regions.** A question about "the GCC" becomes one result per country, each with its own coverage, plus a comparison. No figure is invented for the region as a whole.

## 3. Evidence rules (anti-hallucination) [Brief; details: Heading]

Every finding has one of six kinds. Each kind has one producer and one label:

| Kind | Produced by | V2/V3 label |
|---|---|---|
| Verified fact | Research code, from an official source, read directly or confirmed by two agreeing sources | claim `VERIFIED` |
| Supported finding | Research code, from a source that is not conclusive alone | claim `PARTIALLY_VERIFIED`, `ESTIMATED`, `INFERRED`, `CONFLICTING`; competitor evidence with its confidence |
| Analytical interpretation | Language model (once approved), from cited evidence | `ai_interpretation`, kind `interpretation` |
| Hypothesis | Language model, or the user | kind `hypothesis`, confidence never above low |
| Recommendation | Language model, from cited evidence | kind `recommendation` |
| Unknown or unavailable | Research code | `not_available` lists; `NO_RELIABLE_DATA` |

**Rules, enforced in code** (`src/llm/analysis.ts`; tested):
1. A model never produces a fact or a supported finding.
2. Every interpretation and recommendation cites evidence ids that exist.
3. Every number a model writes appears in the evidence it cites, at most rounded.
4. Confidence is capped by the evidence it rests on.
5. A finding that fails a check is rejected with the reason, never repaired.
6. Text from sources is passed as data, never as instructions.
7. Market size, CAGR, market share and financial figures are never estimated by a model. They are calculated only from source figures, with a method and its assumptions shown (`calculate_market_size`). Published figures, estimates and scenarios are labelled differently.

## 4. Modules

### Module 1: Market intelligence [Brief]

- **Inputs:** country, industry, business category, research objective, target customer, time period (where a source supports it).
- **Output:**
  - executive summary;
  - market structure and key participants;
  - indicators and developments;
  - opportunities and risks;
  - sources, limitations and confidence.
- **Opportunities and risks** are model interpretations and say so. Without an approved model, the output lists the evidence and states that no interpretation was made.
- **Now:** `analyse_market` and `research_question` cover indicators and participants. Regulators, news agencies and other non-businesses are left out with reasons (fixed in `b5a043a`).
- **Missing:**
  - country comparison;
  - search interest (no free source connected);
  - market developments beyond GDELT leads;
  - regulatory research;
  - market-entry framing.

### Module 2: Competitor intelligence [Brief]

- **Capabilities required:**
  - direct and indirect competitor discovery and classification;
  - company profiles and comparison;
  - products and services, published pricing and offers;
  - geographic presence;
  - brand messaging and website positioning;
  - public advertising research;
  - ownership and corporate relationships;
  - competitive landscape reports.
- **Classification required:** direct, indirect, potential, substitute, strategic partner, parent, subsidiary, historical.

**Classifications and how they map to what exists today:**

| Classification | Today | Needed |
|---|---|---|
| Parent, subsidiary, brand, affiliate | Ownership step with shares (`src/research/ownership.ts`) | Kept. "No share stated" still counts as control (ITA Airways): open defect |
| Direct | Stated competitor (high), or the same activities with a second sign (medium) | A rule that separates direct from indirect using activities, not score alone |
| Indirect, potential | Shown as `potential_competitor`, with low or medium confidence | An explicit class, with its evidence |
| Historical | Companies described in the past tense are left out, with the reason | Listed as historical, not only left out |
| Substitute, strategic partner | Not supported | Needs a source that states it; never inferred from similarity alone |

**Critical accuracy requirement.** The brief's text for this was not received. Proposed [Heading]:
- Every listed competitor has a source that supports its classification.
- A high-confidence entry needs a source that says the two compete.
- Nothing is left out without a recorded reason.
- Accuracy is measured against expected lists written from checked sources, by recall and precision, not by "at least one of the first three".

**Fixed so far:** D1, D2 (V2); Drive.ai, Ofcom and Reuters, BASe Airlines (`b5a043a`).

**Open:**
- Walkers: no competitors found.
- ITA Airways: a missing share counts as control.
- Talabat: weak recall (2 of 9 expected).
- O2 listed twice.
- Lists vary at the edge of the shortlist.

### Module 3: Consumer intelligence [Heading]

**Proposal:**
- Consumer understanding from public sources: survey publications, official demographics (population, age, income, internet use), and the user's own uploaded data.
- **No connected source provides consumer survey data for the GCC today**, so the module starts with demographics, which are available from the World Bank and ILOSTAT, and with user-provided data.
- Personas are model hypotheses, always labelled as such.

### Module 4: Brand and product intelligence [Heading]

**Proposal:**
- Brand positioning from public text: company websites and Wikipedia.
- Product and price comparison only where prices are published.
- **Website reading** needs a safe fetcher, with:
  - only the user's chosen public URLs, with private and local addresses blocked;
  - robots.txt respected;
  - size and time limits.
- This does not exist yet: V2 fetches only from listed sources.

### Module 5: Marketing strategy and campaign planning [Heading]

**Proposal:**
- Plans, messages and channel choices are recommendations, written by a model from cited evidence.
- Each states its assumptions, and each needs an approved model.
- Budgets are calculated only from the user's inputs.

### Module 6: Performance marketing analytics [Heading]

**Proposal:**
- Deterministic calculations from data the user uploads (campaign exports in CSV): CTR, CPC, CPA, ROAS and conversion rate, with formulas shown.
- No model is needed.
- No benchmarks are invented for the GCC: comparison only with the user's own past data, or with published benchmarks that have a source.

## 5. Architecture [Brief: MCP; Heading: web application]

```
public sources ──> providers (allow-listed HTTPS, limits, breaker, 24 h store)
                     │
research code ──> claims with status, source, period; not_available lists      (deterministic; no model)
                     │
intelligence code ──> classification, comparison, calculations                  (deterministic; no model)
                     │
model layer (src/llm) ──> interpretation / hypothesis / recommendation, checked (optional; off until approved)
                     │
        ┌────────────┴────────────┐
   MCP tools (V2 tools kept)   web application (to build; reads the same results)
```

- **Model independence.** No model provider is named in the code. `chooseProvider` reads `MARKETMIND_MODEL_PROVIDER` and `MARKETMIND_MODEL`; adapters register explicitly; none is registered. See [V3_MODEL_OPTIONS.md](V3_MODEL_OPTIONS.md).
- **Web application** [Heading]. Proposal: a static front end on Cloudflare (free plan) that calls the same research code, showing for each finding:
  - its kind (from section 3);
  - its sources, with links;
  - its period, confidence and limitations.
  - It needs your decisions on hosting and access before deployment. Development is local.

## 6. Security and privacy [Heading, Audit]

- **Production has no access token** (see [SECURITY_FINDING_PRODUCTION_ACCESS.md](SECURITY_FINDING_PRODUCTION_ACCESS.md)). The recommended fix awaits your approval.
- **Keep V2's protections:**
  - outbound requests only to allow-listed HTTPS hosts;
  - no redirects;
  - size and time limits, and a request budget per question;
  - secrets only in Cloudflare secrets or git-ignored files.
- **User uploads** (Modules 3 and 6) stay in the user's session. They are not stored or sent to a model without consent, and never logged.
- **Personal data** is not collected from sources. Scraping of search engines, LinkedIn or sites whose terms forbid it is out of scope.

## 7. Testing and benchmarks [Heading, Audit]

- **Every defect fix gets a regression test** that fails on the old code (followed for D1, D2, Drive.ai, Ofcom and Reuters, BASe Airlines).
- **Expected answers** for UAE and Saudi questions, written from sources a person has checked, with recall and precision for competitor lists.
- **Live coverage measurement** per country (`tests/gcc-coverage.live.ts`), rerun before releases.
- **Model evaluation** (once approved): the same tasks for each candidate model, measuring how many findings pass the checks, rejections and their reasons, Arabic quality (by a person), cost and time.
- **No test reports a model as working** when it uses a test double: the tests in `tests/llm-analysis.test.ts` check MarketMind's code only.

## 8. Delivery order and status

| Step | Status (21 December 2026, local branch `marketmind-v3`) |
|---|---|
| 1. Fix and validate the accuracy core | **In progress.** Three defects fixed (`b5a043a`); five open (Module 2) |
| 2. find-competitors technical debt | **Started.** Scoring model moved out, unchanged, with tests (`dce2ee5`); splitting the main function is next |
| 3. Honest GCC coverage | **Measured** (`5144d30`); official portal access to be checked against their terms |
| 4. Shared evidence and intelligence foundation | **Started.** Model boundary and checks (`9f2fc5e`) |
| 5. Marketing analysis capabilities | Not started |
| 6. Web application | Not started |
| 7. Documentation and portfolio | Not started |

## 9. Decisions waiting for you

1. **The rest of the brief.** Is the text after "CRITICAL ACCURACY REQUIREMENT" available? If so, sections 3–7 marked [Heading] will be replaced by it.
2. **A language model:** whether to approve a free trial (section "Recommendation" in V3_MODEL_OPTIONS.md).
3. **The production access token.**
4. **Web application hosting and access,** before anything is deployed.
