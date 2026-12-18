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
