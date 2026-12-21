# MarketMind V3: GCC data coverage, measured

What MarketMind's connected sources actually return for each GCC country, measured on 21 December 2026, not taken from the sources' own descriptions. The first validated markets are the **United Arab Emirates** and **Saudi Arabia**. The other four are supported by the same code, but with less data, and this document says where.

**Evidence:**
- [benchmark/investigation/gcc-coverage-live-run1.json](../benchmark/investigation/gcc-coverage-live-run1.json) and [run2](../benchmark/investigation/gcc-coverage-live-run2.json), from `tests/gcc-coverage.live.ts`. Rerun with `npx vitest run --config vitest.live.config.ts tests/gcc-coverage.live.ts`.
- [benchmark/investigation/gcc-official-portals-check.json](../benchmark/investigation/gcc-official-portals-check.json): the official portals check.

## 1. Connected sources, per country

Each cell is the number of figures returned, with the latest period. Where the two runs differ, both are given. "—" means the source answered with no figures. "fail" means the request itself failed.

| Source and figures | UAE | Saudi Arabia | Qatar | Kuwait | Bahrain | Oman |
|---|---|---|---|---|---|---|
| World Bank: country indicators | 8 (2025) / fail | 8 (2025) | 8 (2025) | 8 (2025) | 8 (2025) | 8 (2025) |
| IMF WEO: country indicators | 140 (to 2027) | 166 (to 2027) | 140 (to 2027) | 126 (to 2027) | 159 (to 2027) | 140 (to 2027) |
| ILOSTAT: inflation | 11 (2025) / fail | 11 (2025) | 10 (2024) | 11 (2025) | 11 (2025) | 11 (2025) |
| ILOSTAT: average earnings | — / fail | 7 (2022) | 7 (2022) | 2 (**2016**) | 6 (2020) | — |
| ILOSTAT: employment in wholesale and retail trade | 10 (2025) / fail | — | 9 (2024) | 1 (**2016**) | — | — |
| UN Comtrade: trade in food preparations (HS 21) | 4 (2023) | 4 (2025) | fail (rate limit) | fail / 4 (2025) | 2 (2024) / fail | fail |
| Wikidata: companies listed as telecoms | fail (see note) | 7 | 1 | 3 | 2 / fail | 5 |
| Wikidata: companies listed as retail | fail (see note) | 11 | 2 | 5 | 4 / fail | 1 |
| Wikidata: companies listed as airlines | fail (see note); **26** when checked alone | 14 | 3 | 4 | 4 / fail | 3 |

**Notes:**
- **IMF periods beyond 2025 are projections**, not reported figures. MarketMind labels them `projection`, and they must never be shown as actuals.
- **The UAE Wikidata failures are not a data gap.** The UAE was probed first in both runs, when this computer's network was failing. Checked on its own minutes later, the same search returned 26 UAE airlines (Emirates, Etihad Airways, flydubai, Air Arabia, …) and 14 Saudi ones (Saudia, Flynas, flyadeal, Riyadh Air, …).
- **The other failures** ("could not be reached", "limiting requests") are outside services that were down or busy. Each answer names them, so the user sees which part is missing.

## 2. What this means for each country

- **United Arab Emirates.**
  - Country-level economy, inflation and retail employment are current (2025).
  - Trade data is from 2023.
  - Average earnings: none from the ILO.
  - Companies: Wikidata has a good number for well-known sectors (26 airlines).
- **Saudi Arabia.**
  - Economy and inflation are current (2025); earnings are from 2022.
  - **No ILO retail employment figures.**
  - Trade data is from 2025.
  - Wikidata lists 7 telecoms companies, led by the Arab Satellite Communications Organization. Whether major operators are missing or are classified differently was **not checked**. That is a likely gap, to be confirmed against expected answers.
- **Qatar:** economy current; earnings 2022; retail employment 2024; few companies listed (1 telecoms, 2 retail).
- **Kuwait:** economy current; **earnings and retail employment only from 2016**.
- **Bahrain:** economy current; earnings 2020; no retail employment.
- **Oman:** economy current; no ILO earnings or retail employment; 1 retail company listed.

## 3. What no connected source provides, for any GCC country

- Market size, market share, category sales, prices, advertising spend, consumer surveys, search interest and social media data.
- Financial figures for companies listed in the GCC (Tadawul, ADX, DFM, QSE, Boursa Kuwait, Bahrain Bourse, MSX). Company financials come only from the US SEC.
- Figures below country level (emirate, region or city).

MarketMind must say "not available" for each of these. It must not estimate them.

## 4. Official national portals

Checked once each (robots.txt and the front page, project User-Agent, redirects not followed). **This check does not show whether a portal offers data an automated tool may use.** That needs each portal's terms and its data service to be read, which was not done.

| Country | Portal | robots.txt | Front page |
|---|---|---|---|
| UAE | FCSC (federal statistics) | 200, does not block all | **403** (refuses automated access, as recorded before) |
| UAE | Bayanat (UAE open data) | timed out | timed out |
| UAE | Dubai Statistics Center | 200, does not block all | 302 to the Arabic home page |
| UAE | Statistics Centre Abu Dhabi | 200, does not block all | 200 |
| Saudi Arabia | GASTAT (general statistics) | 200, does not block all | 200 |
| Saudi Arabia | Saudi open data portal | failed (local network) | failed (local network) |
| Saudi Arabia | SAMA (central bank) | failed (local network) | failed (local network) |
| Qatar | National Planning Council | 200, does not block all | 302 to the Arabic home page |
| Qatar | Qatar open data portal | failed (local network) | failed (local network) |
| Kuwait | Central Statistical Bureau | 200, does not block all | 200 |
| Bahrain | Bahrain open data portal | failed (local network) | failed (local network) |
| Oman | NCSI | 404 (no robots.txt) | 200 |
| Oman | Oman open data portal | 200, does not block all | 200 |

The "failed (local network)" rows are **unknown**, not unavailable. In the same minutes, `nslookup` resolved those names while Node's requests failed with DNS errors on this computer.

## 5. Next steps (not done yet)

1. **GASTAT and Statistics Centre Abu Dhabi first.** They answer and their robots.txt allows access. Read their terms and look for a documented data service (an API or downloadable tables). Connect them only if automated use is allowed. If not, record that in the source registry, as was done for FCSC.
2. **Check the "unknown" portals again** when the network is stable.
3. **Write expected answers** for UAE and Saudi market and competitor questions, from sources a person has checked, so that coverage can be judged by accuracy and not only by counts.
