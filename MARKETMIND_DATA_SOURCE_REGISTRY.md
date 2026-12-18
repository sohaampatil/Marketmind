# MarketMind data source registry

This file is written by `npm run docs` from `src/data-sources/registry.ts`. Connections were tested on 2026-12-17, with one request each.

15 sources are registered: 11 connected, 2 waiting for a free key, and 2 not available.

## Connection results

| Source | Category | Login | Test result |
| --- | --- | --- | --- |
| World Bank Open Data | Economy | None | Working (0.1 s) |
| IMF World Economic Outlook | Economy | None | Working (1.0 s) |
| UN Comtrade | Trade | None | Working (1.8 s) |
| Eurostat | Industry | None | Working (0.5 s) |
| US Census Bureau | Industry | Free key | Not tested, needs a key |
| ILOSTAT | Labour | None | Working (1.1 s) |
| World Bank Enterprise Surveys | Business environment | None | Working (0.6 s) |
| SEC EDGAR | Company finance | None | Working (0.6 s) |
| Companies House | Company registration | Free key | Not tested, needs a key |
| OpenAlex | Research | None | Working (0.8 s) |
| GDELT | News | None | Failed: GDELT is limiting requests. Try again later. |
| Wikidata | Company identity | None | Working (0.8 s) |
| Wikipedia | Company identity | None | Working (0.7 s) |
| UAE Federal Competitiveness and Statistics Centre | UAE statistics | None | Not available |
| Dubai Pulse | UAE statistics | Approved account | Not available |

A failed test can be temporary. GDELT and the World Bank are often slow or busy, and answers say when a source failed.

## Details

### World Bank Open Data

- **Website:** <https://data.worldbank.org>
- **Endpoint:** `https://api.worldbank.org/v2/`
- **Type of evidence:** official
- **Data:** GDP, growth, inflation, population, internet use, trade share
- **Coverage:** About 215 economies
- **Updates:** Several times a year
- **Request limit:** Not published
- **Licence:** CC BY 4.0
- **Credit line:** The World Bank: World Development Indicators
- **Notes:** Sometimes answers with HTTP 502 or takes over 15 seconds. The IMF covers the main figures when it does.

### IMF World Economic Outlook

- **Website:** <https://data.imf.org>
- **Endpoint:** `https://api.imf.org/external/sdmx/3.0/`
- **Type of evidence:** official
- **Data:** GDP, growth, inflation, population, unemployment, forecasts
- **Coverage:** About 196 economies
- **Updates:** April and October
- **Request limit:** Not published
- **Licence:** IMF terms of use, free with attribution
- **Credit line:** International Monetary Fund, World Economic Outlook
- **Notes:** Recent years are estimates or forecasts and are labelled so.

### UN Comtrade

- **Website:** <https://comtradeplus.un.org>
- **Endpoint:** `https://comtradeapi.un.org/public/v1/preview/`
- **Type of evidence:** official
- **Data:** imports, exports, product categories
- **Coverage:** About 200 reporting economies
- **Updates:** Continuously, usually one to two years behind
- **Request limit:** Preview: one year per request, 500 rows, about one request every 3 seconds
- **Licence:** UN terms, free for use with attribution
- **Credit line:** United Nations Comtrade database
- **Notes:** The free preview gives one year at a time.

### Eurostat

- **Website:** <https://ec.europa.eu/eurostat>
- **Endpoint:** `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/`
- **Type of evidence:** official
- **Data:** industry turnover, enterprises, employment, value added
- **Coverage:** European Union and EFTA
- **Updates:** Yearly for business statistics
- **Request limit:** Not published
- **Licence:** Free reuse with attribution (2011/833/EU)
- **Credit line:** Source: Eurostat
- **Notes:** The only connected source with official industry turnover. Finance, education and health are not covered.

### US Census Bureau

- **Website:** <https://www.census.gov/data/developers.html>
- **Endpoint:** `https://api.census.gov/data/`
- **Type of evidence:** official
- **Data:** establishments, employment, payroll
- **Coverage:** United States
- **Updates:** Yearly
- **Request limit:** Not published with a key
- **Licence:** US public domain
- **Credit line:** U.S. Census Bureau, County Business Patterns
- **Setting for the key:** `CENSUS_API_KEY`
- **Notes:** Refuses requests without a free key. Built from the documentation, and not tested against the real service.

### ILOSTAT

- **Website:** <https://ilostat.ilo.org>
- **Endpoint:** `https://rplumber.ilo.org/data/indicator/`
- **Type of evidence:** official
- **Data:** employment by industry, unemployment, earnings, inflation
- **Coverage:** About 190 economies
- **Updates:** Continuously
- **Request limit:** Not published
- **Licence:** CC BY 4.0
- **Credit line:** International Labour Organization, ILOSTAT
- **Notes:** Industries are broad sections, such as all wholesale and retail trade.

### World Bank Enterprise Surveys

- **Website:** <https://microdata.worldbank.org/collections/enterprise_surveys>
- **Endpoint:** `https://microdata.worldbank.org/index.php/api/catalog/search`
- **Type of evidence:** official
- **Data:** survey catalogue
- **Coverage:** About 160 economies
- **Updates:** Irregular, by country
- **Request limit:** Not published
- **Licence:** Catalogue is open. Survey data needs a free account
- **Credit line:** World Bank Enterprise Surveys
- **Notes:** Only lists which surveys exist. The answers are in files that need a free account.

### SEC EDGAR

- **Website:** <https://www.sec.gov/search-filings>
- **Endpoint:** `https://data.sec.gov/api/xbrl/`
- **Type of evidence:** regulatory
- **Data:** revenue, net income, operating income, assets, annual reports
- **Coverage:** Companies that file with the US regulator, including some foreign ones
- **Updates:** As filed
- **Request limit:** 10 requests a second
- **Licence:** US public domain
- **Credit line:** U.S. Securities and Exchange Commission, EDGAR
- **Notes:** Asks automated tools to identify themselves. SEC_CONTACT_EMAIL is sent to the SEC only, if it is set.

### Companies House

- **Website:** <https://developer.company-information.service.gov.uk>
- **Endpoint:** `https://api.company-information.service.gov.uk/`
- **Type of evidence:** regulatory
- **Data:** registration status, company number, incorporation date
- **Coverage:** United Kingdom
- **Updates:** As filed
- **Request limit:** 600 requests every 5 minutes
- **Licence:** Free to reuse, Companies House terms
- **Credit line:** Companies House
- **Setting for the key:** `COMPANIES_HOUSE_API_KEY`
- **Notes:** Refuses requests without a free key. Built from the documentation, and not tested against the real service.

### OpenAlex

- **Website:** <https://openalex.org>
- **Endpoint:** `https://api.openalex.org/`
- **Type of evidence:** academic
- **Data:** academic papers
- **Coverage:** Worldwide
- **Updates:** Daily
- **Request limit:** Small daily allowance shared by everyone on the same network address. A free key gives more
- **Licence:** CC0
- **Credit line:** OpenAlex
- **Setting for the key:** `OPENALEX_API_KEY` (optional)
- **Notes:** Papers are listed by title, journal and date. Their findings are not read.

### GDELT

- **Website:** <https://www.gdeltproject.org>
- **Endpoint:** `https://api.gdeltproject.org/api/v2/doc/doc`
- **Type of evidence:** news discovery
- **Data:** news headlines
- **Coverage:** Worldwide
- **Updates:** Every 15 minutes
- **Request limit:** One request every 5 seconds
- **Licence:** Free with attribution. Articles belong to their publishers
- **Credit line:** The GDELT Project
- **Notes:** Slow (up to 17 seconds) and often busy. Headlines are leads to read, and are never used as proof.

### Wikidata

- **Website:** <https://www.wikidata.org>
- **Endpoint:** `https://query.wikidata.org/sparql`
- **Type of evidence:** community
- **Data:** company identity, relationships, identifiers
- **Coverage:** Worldwide
- **Updates:** Continuously, by volunteers
- **Request limit:** About 200 requests a minute with a contact page
- **Licence:** CC0
- **Credit line:** Wikidata
- **Notes:** Used to identify companies. Never treated as proof of current financial figures.

### Wikipedia

- **Website:** <https://en.wikipedia.org>
- **Endpoint:** `https://en.wikipedia.org/w/api.php`
- **Type of evidence:** community
- **Data:** descriptions, stated competitors
- **Coverage:** Worldwide
- **Updates:** Continuously, by volunteers
- **Request limit:** About 200 requests a minute with a contact page
- **Licence:** CC BY-SA 4.0
- **Credit line:** Wikipedia contributors
- **Notes:** Sentences are quoted, so they can be checked.

### UAE Federal Competitiveness and Statistics Centre

- **Website:** <https://fcsc.gov.ae>
- **Endpoint:** None found
- **Type of evidence:** official
- **Data:** UAE national statistics
- **Coverage:** United Arab Emirates
- **Updates:** Varies
- **Request limit:** Not published
- **Licence:** UAE open data licence
- **Credit line:** FCSC
- **Notes:** Its websites refuse automated access (HTTP 403), and MarketMind does not work around blocks. UAE figures come from the IMF, World Bank, ILO and UN instead, which receive them from the UAE.

### Dubai Pulse

- **Website:** <https://www.dubaipulse.gov.ae>
- **Endpoint:** `https://api.dubaipulse.gov.ae/`
- **Type of evidence:** official
- **Data:** Dubai open data
- **Coverage:** Dubai
- **Updates:** Varies
- **Request limit:** Not published
- **Licence:** Dubai open data licence
- **Credit line:** Dubai Data
- **Notes:** The data service needs an approved account, and the website redirected to a general page instead of data.

## How requests are handled

- Replies are kept in memory for a fixed time, then fetched again. An expired copy is never used.

  | Data | Kept for |
  | --- | --- |
  | GDELT news | 15 minutes |
  | Wikidata and Wikipedia lookups | 1 hour (country lists of Wikidata categories: 24 hours) |
  | Statistics and filings loaded through the shared loader (IMF, Eurostat, ILOSTAT, Comtrade, Census, SEC, OpenAlex, Enterprise Surveys, Companies House) | 12 hours |
  | World Bank indicators | 24 hours |

- Every answer has `evidence_completeness.data_freshness`: for each provider, whether its data was fetched now (`live`), reused from memory (`reused_from_memory`) or both, with the time the reused copy was fetched.
- Each reply is checked against the expected shape before it is used. A reply that arrives (HTTP 200) but has the wrong shape counts as a failure of that provider (`invalid_response`), not as evidence.
- Retries: up to three attempts in all after a dropped connection or a server error, and two after a quick Wikidata or Wikipedia lookup that timed out (it has already waited 7 seconds). The wait grows each time (about 200–400 ms, then 400–800 ms; never more than 3 seconds), with random spread so that many requests do not retry at once. After a "too many requests" reply, a retry happens only if the source says it will be ready within three seconds. Refusals such as 404 or 400 are not retried.
- A source that fails 12 times in a row rests for 30 seconds. Each request counts once, after its retries.
- Every failure that remains is recorded with the **provider that failed** and the **operation** (for example "Wikidata, company traits (SPARQL)" or "Wikipedia, similar-article search"). Answers list these in `evidence_completeness.failed_operations`, and error replies list them too. The provider is taken from the host that failed, so a Wikidata lookup made while reading Wikipedia is reported as Wikidata.
- Two parts of one answer that need the same data share one request.
- Last success and last failure are shown by the `list_data_sources` tool. They are kept in memory only, so they start again when the server restarts.

## Looked at and not used

| Source | Reason |
| --- | --- |
| u.ae open data, uaestat.fcsc.gov.ae | Refuse automated access (HTTP 403). MarketMind does not work around blocks |
| bayanat.ae | Its data service no longer exists (HTTP 404) |
| dubai.ae | An information website. No open data service was found |
| SEC company search (www.sec.gov) | Refuses this server (HTTP 403). Company numbers come from Wikidata and a short checked list |
