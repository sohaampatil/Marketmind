# MarketMind research methodology

How a question becomes an answer, and what each status means.

## Steps

1. **Understand the question.** Fixed rules find the company, country, industry, period and topics. A company name counts only if Wikidata has a company with that name, or if it is the short or other name of a well-known one. The answer shows which company was used. Cities such as Dubai are matched to their country, and the answer says that the figures cover the whole country.
2. **Plan.** Only sources that can help are chosen. The answer lists those used, those skipped with the reason, and those that failed.
3. **Retrieve.** Figures come from each source's data service, not from search results.
4. **Standardise.** Country codes, industry codes, units and years are converted to one form. Thousands and millions become whole numbers. Currencies are never converted.
5. **Compare.** Figures are compared only if the measure, place, industry, year, kind of year and unit are all the same.
6. **Calculate.** Plain code does all arithmetic and shows the formula and steps.
7. **Report.** The answer contains numbered claims, calculations, conflicts, gaps and limitations.

## Claim statuses

| Status | Meaning |
| --- | --- |
| VERIFIED | Read directly from the official or regulatory source that publishes it, for a finished period. Figures that the World Bank, the IMF or the ILO collect from countries count only if two of them agree |
| PARTIALLY_VERIFIED | A source says it, but volunteers edit that source, or a collected figure could not be compared |
| ESTIMATED | The source calls it an estimate or forecast, the year is too recent to be final, or it was calculated |
| INFERRED | It follows from a fixed rule. No source says it |
| UNVERIFIED | Nothing was found that supports it |
| CONFLICTING | Sources that should agree do not, or a claim being checked does not match its source |

Each claim also carries its source, link, evidence, geographic scope, reporting period and retrieval date. The publication date is included only if the source gives one.

International organisations collect figures from each country and sometimes differ, so one of them alone is not enough for VERIFIED.

VERIFIED means that the source says it. It does not mean that a second, independent source confirmed it. The `checked_against` field lists comparisons, and its `independent` value is false when both sources get the figure from the same place. The World Bank and the IMF both use national statistics, so their agreement is not counted as independent.

## Tolerances

| Comparison | Counts as agreeing |
| --- | --- |
| Two sources, percentages | Within 0.5 percentage points |
| Two sources, other figures | Within 3% |
| A claim being checked | Within half of its last written digit, at least 0.5% and at most 4%. For percentages, at least 0.1 points |

"$383 billion" for 2024 is therefore rejected when the filing says $391 billion, even though the two are only 2% apart.

## Rules for each kind of figure

- **Company figures** are full financial years from annual reports filed with the US regulator. A financial year is named after the year it ends in, unless the company's own reports name it differently. Target calls the year that ended in February 2024 "2023". Corrected figures replace older ones.
- **Inflation in Europe.** The IMF often uses the harmonised European index, and the World Bank and the ILO give the national rate. The national rate leads, and the IMF's figure is added as a note. A gap of more than 3 points counts as a conflict.
- **Recent years.** Last year's country figures count as estimates, and this year's as forecasts.
- **Industry turnover** from Eurostat is what companies based in a country sell, including exports. It is never called market size.
- **Industry jobs** from the ILO cover a broad section, such as all wholesale and retail trade. The claim says so.
- **Financial years.** IMF figures for countries such as India use financial years, so they are not compared with calendar years.

## Competitors

| Evidence | Wording | Status |
| --- | --- | --- |
| A Wikipedia sentence says that they compete | "competes with" | PARTIALLY_VERIFIED |
| Same kind of business, and their articles are linked or similar | "probably competes with" | INFERRED |
| Weaker signs, or no proof that it works in the country asked about | "may compete with" | INFERRED |

Companies in the same group, closed companies and similar companies in other markets are left out or listed separately.

## Market size

`calculate_market_size` supports two methods:

- **Top-down:** TAM = total market. SAM = TAM × serviceable share. SOM = SAM × obtainable share.
- **Bottom-up:** TAM = potential customers × purchases per year × average price. SAM and SOM follow as above.

It refuses mixed currencies, shares above 100% and inputs more than two years apart. Inputs without a source are listed as assumptions. If both methods are used and differ by more than 1.5 times, it warns that an input is probably wrong.

## News and papers

Headlines and papers are listed as further reading. MarketMind does not open them, so they are never evidence. Opening any address on the internet from the server would be a security risk.

## What is never done

- Filling a gap with an estimate that was not asked for.
- Using another year's figure without saying so.
- Presenting a forecast as a result.
- Drawing a conclusion from a figure that sources disagree about.
