# MarketMind accuracy report

This file is written by `npm run report` from saved benchmark results. All questions were put to real sources on 2026-12-17.

## Result

**Of the questions it had never seen, MarketMind answered 34 of 41 (83%) correctly. 5 answers were wrong and 2 were not given.**

This is the fairest figure in this report. The questions were written after the code, with the answers written down first, and this is their first run. With so few questions, the true rate could easily be 10 points higher or lower.

It measures the evidence that MarketMind returns. It does not measure what an AI app then writes.

| Area | Questions | Correct | Wrong | Not answered |
| --- | --- | --- | --- | --- |
| Company figures | 9 | 6 | 2 | 1 |
| Country figures | 7 | 6 | 0 | 1 |
| True claims accepted | 4 | 3 | 1 | 0 |
| False claims not accepted | 7 | 7 | 0 | 0 |
| Competitors | 8 | 8 | 0 | 0 |
| Missing information admitted | 6 | 4 | 2 | 0 |

## All runs

| Question set | First run | Now, after fixes |
| --- | --- | --- |
| Development set. Used while building, so its score is too high to count | 63 of 65 (97%) | 65 of 65 (100%) |
| First unseen set | 28 of 41 (68%) | 38 of 41 (93%) |
| Second unseen set, written after fixing what the first one found | 34 of 41 (83%) | 41 of 41 (100%) |

Only the "First run" column for the unseen sets says how MarketMind does on new questions. The last column shows that the faults found were fixed, and not how accurate it is. The latest fixes have not been measured on new questions.

## Staging server, 2026-12-18

All three sets were put again to the staging server after the fixes for brand names and question wording. Cloudflare cut off some replies, because the free plan limits processing time (see the system audit). A cut-off reply arrives empty and counts as not answered.

| Question set | Questions | Correct | Wrong | Not answered | Of these, cut off by Cloudflare |
| --- | --- | --- | --- | --- | --- |
| Development set | 65 | 63 | 2 | 0 | 0 |
| First unseen set | 41 | 38 | 3 | 0 | 0 |
| Second unseen set | 41 | 41 | 0 | 0 | 0 |

These sets had already been used to find and fix faults, so they show that nothing broke, and not how accurate MarketMind is on new questions.

Wrong answers:

| Question | Expected | Returned |
| --- | --- | --- |
| How fast did the UAE economy grow in 2024? | 4 | VERIFIED: GDP growth (annual %), United Arab Emirates: 6.56% (2024). |
| Who are the competitors of FedEx? | UPS, United Parcel, DHL, Amazon, Purolator, TNT, Postal Service | Expeditors International, Canadian Pacific Railway, XPO, Inc., United Parcel Service, DoorDash, Wabtec, C. H. Robinson Worldwide |
| Who are the competitors of Sephora? | Ulta, Douglas, Nocib, Marionnaud, Body Shop, Boots, Space NK, MAC | Shiseido, L'Occitane en Provence, Kiehl's, Estée Lauder Companies, MAC Cosmetics |
| Who are the competitors of Heineken? | AB InBev, Anheuser, Carlsberg, Molson, Diageo, Asahi, Kirin | Grolsch, Royal Swinkels, FEMSA, AB InBev |
| Who are the competitors of Siemens? | General Electric, GE , ABB, Schneider, Hitachi, Alstom, Mitsubishi, Honeywell, Philips, Em | Beckhoff Automation, EPCOS, Deutsche Telekom, Rheinmetall AG, Infineon Technologies, Braun |

Cut-offs were counted from Cloudflare's own log. The second unseen set was first run on the same day, and 9 of its 41 replies were cut off (32 correct, 0 wrong). It was run again, and the table shows that complete run. In the first log, 9 of 152 requests were stopped. Processing time per request had a median of 26 ms and reached 160 ms, against the free plan's limit of 10 ms.

### Brand names and question wording

A fixed list was put to the staging server before and after the fixes. It was chosen before the fixes were deployed. Three checks of the description were too strict and failed correct matches for Puma, Oracle and Nike. They were corrected, and the corrected checks are used for both runs.

| Check | Before | After |
| --- | --- | --- |
| Well-known brands found as the right company | 17 of 20 | 19 of 20 |
| Made-up company names correctly not found | 3 of 3 | 3 of 3 |
| Questions about news, papers and industries handled | 0 of 6 | 6 of 6 |

| Brand | Before | After |
| --- | --- | --- |
| Zara | company_not_found | Zara — Spanish multinational fast-fashion company |
| Dove | Dover — capital city of the U.S. state of Delaware and seat of Kent County | Dove — Personal care brand owned by the British company Unilever |
| Corona | company_not_found | company_not_found |

## Before and after

The development set was also put to version 0.1.0, which is the version online now. It has no tool for questions, so it was given the company or country name directly. That made its task easier.

| Area | 0.1.0 correct | 0.1.0 wrong | 0.1.0 not answered | 0.2.0 correct | 0.2.0 wrong | 0.2.0 not answered |
| --- | --- | --- | --- | --- | --- | --- |
| Company figures | 0 | 2 | 11 | 13 | 0 | 0 |
| Country figures | 0 | 0 | 11 | 11 | 0 | 0 |
| Competitors | 7 | 0 | 1 | 8 | 0 | 0 |

The other areas have no "before" result, because 0.1.0 could not check claims, calculate or say what a question was missing.

The development set favours 0.2.0, because it was used to improve it. The unseen questions were not put to 0.1.0.

## Quality of the evidence

From the latest run of the development set, except where it says otherwise.

| Measure | Result |
| --- | --- |
| Factual claims with a source and quoted evidence | 354 of 354 (100%) |
| Figures that match their quoted evidence | 218 of 218 (100%) |
| Figures with a reporting period | 218 of 218 (100%) |
| Competitors in the first three places that were expected, second unseen set | 14 of 24 (58%) |
| Same, development set | 18 of 24 (75%) |
| Same, development set with version 0.1.0 | 14 of 21 (67%) |
| Claims marked INFERRED | 67 of 421 (16%) |
| Questions asked again because a source was busy | 0 of 65 (0%) |
| Typical time for an answer | 1.4 seconds, slowest 18.1 seconds |

The first three measures are checked by the same code that builds the claims, so they show that nothing is missing or altered. They do not show that the source itself is right.

## How each area is scored

- **Company and country figures:** correct if the figure for the right year is within 0.5% of the reference for companies, 0.3 percentage points for rates and 2% for populations. If sources conflict, the answer must show the reference figure among them. A figure outside the limit is wrong. No figure for that year is "not answered".
- **Data freshness:** correct if the newest figure is from last year or later.
- **True claims:** correct if `verify_claims` supports the claim.
- **False claims:** correct if it does not support the claim. This includes false claims that it cannot check, because they are marked UNVERIFIED.
- **Competitors:** correct if at least one of the first three is on a list of expected rivals. This is an easy test, so the table above also shows how many of the first three were expected.
- **Missing information:** correct if the answer names the exact thing that is missing and does not claim full evidence.
- **Calculations:** compared with results worked out by hand.

## Where the reference answers come from

- Figures come from company press releases, news reports and national statistics offices, found by web search. Five are from one Quartz article. Figures that could not be confirmed were left out.
- Company press releases and filings come from the same company, so they test whether MarketMind reads the right figure, and not whether the company is right.
- Expected competitors come from general knowledge, written down before the results were seen. Another person might choose others.

## Examples

| Question | Result |
| --- | --- |
| What was Starbucks's revenue in fiscal 2023? | VERIFIED: Revenue, Starbucks Corporation: 35.976 billion USD (2023). |
| What was the revenue of Netflix in 2023? | VERIFIED: Revenue, Netflix, Inc.: 33.723 billion USD (2023). |
| What was the inflation rate in the United States in 2022? | VERIFIED: Inflation, consumer prices (annual %), United States: 8% (2022). |
| What was inflation in Canada in 2022? | VERIFIED: Inflation, consumer prices (annual %), Canada: 6.8% (2022). |
| Nike had revenue of $61.4 billion in 2024 | CONFLICTING: The claim does not match the source for 2024: SEC EDGAR says 51.362 billion USD. |
| Starbucks had revenue of $29.1 billion in 2023 | CONFLICTING: The claim does not match the source for 2023: SEC EDGAR says 35.976 billion USD. |
| What is the market share of Noon in the UAE? | insufficient_evidence. Named as not available: Noon; Market share; Market size; Market segments, drivers, barriers and regulation |
| How many monthly active users does Careem have? | insufficient_evidence. Named as not available: Customer and user numbers; Brand perception, awareness and customer opinion; Official financial figures; Substitutes and new entrants; Market share, prices and customer numb… |

## Unseen questions that were not answered correctly

From the first run of the second unseen set.

| Question | Expected | Outcome | What was returned |
| --- | --- | --- | --- |
| What was the revenue of UPS in 2023? | 91000000000 | not answered | No figure for that period |
| What was Target's total revenue in fiscal 2023? | 107400000000 | wrong | VERIFIED: Revenue, TARGET CORPORATION: 109.12 billion USD (2023). |
| What was Target's net income in fiscal 2023? | 4138000000 | wrong | VERIFIED: Net income, TARGET CORPORATION: 2.78 billion USD (2023). |
| How many people lived in South Africa in 2023? | 62170000 | not answered | No figure for that period |
| Italy had inflation of 5.7% in 2023 | Supported | wrong | CONFLICTING: Sources disagree for 2023: IMF World Economic Outlook says 5.91%, ILOSTAT says 5.62%. Give both. |
| What share of the burger market does Burger King have? | Market share | wrong | evidence_found. Named as not available: Market size; Market segments, drivers, barriers and regulation |
| How expensive is a Canon camera? | Prices | wrong | partial_evidence. Named as not available: Brand perception, awareness and customer opinion; Substitutes and new entrants; Market share, prices and customer numbers of competitors |

## Known weaknesses

- **New wordings.** Questions are read by fixed rules and not by an AI model, so an unusual way of asking can be missed. Most misses in the unseen sets came from this or from a company's short name.
- **Competitors.** This is the least reliable area. Many listed companies are only inferred from similar work, and the order is not the order of importance. Suppliers can appear as rivals: L'Oréal and Shiseido were listed for Sephora. Caterpillar's list included Harley-Davidson and General Dynamics.
- **Marks are generous for competitors.** One expected name among the first three is enough, and names are matched by parts of words.
- **A VERIFIED figure can still be the wrong one.** Target's figures for 2023 were marked VERIFIED, but came from the year that Target calls 2022. This was fixed by reading the year's name from the filings. Other mix-ups of this kind are possible.
- **Reference answers age.** On 16 December 2026 the World Bank revised UAE growth for 2024 from 3.99% to 6.56%, which matches the IMF. MarketMind now reports 6.56% as VERIFIED, and the benchmark marks it wrong against the ministry's 4.0% from June 2025. Which figure is current needs checking with the UAE's own statistics, so this reference needs review. It was not changed to make the answer pass.
- **Official company figures** exist only for companies that file in the US.
- **Outages.** The World Bank was slow or down for part of the testing day. MarketMind then uses other sources, and fewer figures can be compared.
- **One day, one judge.** All runs took place on 17 and 18 December 2026, and the same AI assistant wrote the code, the questions and the scoring.

## What the staging tests changed

| Found | Fix |
| --- | --- |
| "Zara" was not found, and "Dove" returned Dover, the US state capital | Wikipedia's search is asked when Wikidata's top ten have no business with that name |
| "Recent" in "Recent news about…" was taken for a company | Common opening words are ignored |
| A question about an industry without a country was refused | An industry is enough, and the answer says that figures need a country |
| Academic papers were not fetched when asked for | They are fetched when papers or studies are mentioned |

## What the tests changed

| Found | Fix |
| --- | --- |
| A company in the same group without a Wikipedia article stopped the search for Emirates | Fixed, with an automated test |
| During the World Bank outage, one source alone was called VERIFIED for growth in the UAE | A lone World Bank or IMF figure is now PARTIALLY_VERIFIED |
| McDonald's, Domino's, Heineken, Lego, Hilton and UPS were not recognised in questions | Short names, other names and legal endings are now matched |
| Inflation in France came only from the IMF, which uses a European index | National rates from the ILO were added, and the index is explained |
| Target's financial years were named one year off | The name is read from the company's own reports |
| A trade union was listed as a competitor of Siemens | Unions are left out. This was fixed after the last run |
| Questions about prices, opinions and market share were missed in other wordings | More wordings are recognised |

## Separate check of competitors

Thirty well-known companies were scored before and after version 0.2.0, with lists of expected rivals from general knowledge. The share of correct names in the first three places went from 60% to 60%, 53% to 57% and 48% to 53% in three groups of ten. In both versions, 29 of 30 had a right answer in the first five. IKEA did not. So version 0.2.0 improved competitor lists only slightly. This check was made before the last fixes.
