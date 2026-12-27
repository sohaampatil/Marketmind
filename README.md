# MarketMind MCP Server

MarketMind gives AI apps evidence for business research from official and public sources. Every claim has a status, a source and a period, and every answer says what could not be found.

It is an [MCP](https://modelcontextprotocol.io/) server written in TypeScript for Cloudflare Workers.

> **This is an early prototype.** It is not ready for production use. The online version can be older than this code; the `status` tool shows its version.

The public MCP endpoint is `https://marketmind-mcp.marketmind-mcp.workers.dev/mcp`. It uses Streamable HTTP and needs no login.

## Tools

| Tool | What it does |
|---|---|
| `research_question` | Start here. Researches a question and returns claims, each with a status, source and period |
| `verify_claims` | Checks up to eight statements against the sources |
| `company_financials` | Yearly revenue, profit and assets from US company filings |
| `calculate_market_size` | Works out TAM, SAM and SOM from your inputs, with every step shown |
| `list_data_sources` | Lists every source with its limits and health, and can test each connection |
| `search_company` | Finds a company's website, industry, headquarters and other listed details |
| `analyse_company` | Builds a structured company profile, with unknown details clearly marked |
| `find_competitors` | Finds competitors, with evidence, a confidence level and a source for each |
| `compare_companies` | Puts two to five companies side by side |
| `analyse_market` | Collects economic indicators for a country and lists companies in an industry |
| `generate_research_report` | Combines the evidence into a report with numbered references |
| `status` | Confirms that the server is running |

### `research_question`

| Input | Required | Example |
|---|---|---|
| `question` | Yes | `How is the cosmetics industry in Germany doing?` |
| `company`, `country`, `industry` | No | Found in the question if left out. Giving them is more reliable |
| `topics` | No | `market`, `competitors`, `brand`, `consumer`, `growth`, `financials` |

Each claim has one of these statuses:

| Status | Meaning |
|---|---|
| `VERIFIED` | Read directly from the official source that publishes it, or given by two international collections that agree |
| `PARTIALLY_VERIFIED` | A source says it, but volunteers edit it, or it could not be compared with a second source |
| `ESTIMATED` | An estimate, forecast or calculation |
| `INFERRED` | Follows from a fixed rule. No source says it |
| `UNVERIFIED` | Nothing supports it |
| `CONFLICTING` | Sources disagree |

The answer also has calculations, conflicts, a list of what is not available, and the sources that were used, skipped or failed.

### `verify_claims`

Give one to eight statements, such as `Apple's revenue was $391 billion in 2024`. It can check country statistics, yearly figures of companies that file in the US, and whether two companies compete. Anything else comes back as `UNVERIFIED`.

### `company_financials`

| Input | Required | Example |
|---|---|---|
| `company_name` | Yes | `Nike` |
| `period` | No | `2023`, `2019 to 2023` or `last 5 years` |
| `country` | No | `India` |

Covers companies that file with the US regulator. For others it says that official figures are not available.

### `calculate_market_size`

Takes inputs for a top-down method, a bottom-up method or both. It refuses inputs that do not fit together, such as mixed currencies. It does not look up the inputs, and any without a source are listed as assumptions.

### `search_company`

| Input | Required | Example |
|---|---|---|
| `company_name` | Yes | `Infosys` |
| `country` | No | `India` or `IN` |

Returns up to five possible matches. Each one has a source link and a `missing_information` list.

### `analyse_company`

| Input | Required | Example |
|---|---|---|
| `company_name` | Yes | `Infosys` |
| `website` | No | `infosys.com`. Only used to pick the right company, and never opened |
| `country` | No | `India` or `IN` |

Returns a short Wikipedia summary, an overview, products, locations, group structure, employees and revenue. Revenue comes from US filings where they exist. Other sections link to the exact Wikidata statements behind them. Business model and target customers are always `unknown`, because no connected source covers them.

### `compare_companies`

| Input | Required | Example |
|---|---|---|
| `company_names` | Yes | `["Infosys", "Wipro"]`, from two to five names |
| `comparison_criteria` | No | `["employees", "revenue"]`. Everything is compared if this is left out |

The criteria are `overview`, `products_and_services`, `target_markets`, `geographic_presence`, `group_structure`, `employees`, `revenue`, `positioning`, `pricing` and `strengths_and_weaknesses`. Target markets, pricing, and strengths and weaknesses are always `unknown`, because no connected source covers them. The result warns when figures are from different years or currencies, and never names a winner.

### `analyse_market`

| Input | Required | Example |
|---|---|---|
| `industry` | Yes | `airline` |
| `country` | Yes | `Germany` or `DE` |
| `research_question` | No | Kept alongside the evidence, but not answered |

Returns up to eight World Bank indicators, with the IMF as a fallback, and up to ten companies listed in Wikidata, most widely known first. Companies that Wikipedia describes in the past tense are moved to `left_out`, because they have probably closed or merged. It does not provide market size, trends or opportunities, and says so in the result.

### `find_competitors`

| Input | Required | Example |
|---|---|---|
| `company_name` | Yes | `Tesco` |
| `industry` | No | `food delivery`. Useful when the results are poor |
| `country` | No | `India`. The market to look in. The company's own country is used if this is left out |

Returns up to ten companies, and only those with evidence. Being alike is not enough:

- `high`: Wikipedia says the two companies compete. The sentence is quoted and linked
- `medium`: they do the same kind of business, and Wikipedia links or groups them together
- `low`: weaker signs. Mostly shown when there is hardly anything better

Companies in the same ownership group are not listed as competitors (on staging only for now). MarketMind follows parent, subsidiary and owner links in Wikidata, and ownership sentences in Wikipedia, up to four levels. For Matutano, PepsiCo and Lay's are left out, with the chain Matutano → Frito-Lay → PepsiCo as the reason. Each link says whether it is verified (a Wikidata statement) or inferred (a Wikipedia sentence). Separate brands of other groups are kept as separate competitors.

The rest of the answer explains what was not counted:

- `similar_companies_elsewhere`: companies that do the same thing but were not found to work in the same country. They are not competitors
- `left_out`: companies that have probably closed, belong to the same group, or are the parent of a company already listed. For example, Eternal Limited owns Zomato, so only Zomato is listed
- `owned_by`: the owner, where Wikipedia names one
- `wikidata_id`: each company's Wikidata id, which stays the same when names differ
- `completeness`: `complete` when every source answered. `incomplete` when one failed, so a short list may be missing competitors; `search_details.sources_failed` names the source. Asking again a minute later usually helps
- `search_details`: when the search ran, the Wikidata ids it used, and its limits (10 competitors, 500 companies per category search and so on)

The same data always gives the same list in the same order. Equal scores are ordered by Wikidata id.

### `generate_research_report`

| Input | Required | Example |
|---|---|---|
| `research_topic` | Yes | `Infosys` or `airline`. One company or one industry, not a full question |
| `country` | For market reports | `Germany` or `DE` |
| `report_type` | No | `company` or `market`. Worked out from the topic if this is left out |

Returns a ten-section report as readable text and as structured data. It is assembled by fixed rules, without an AI model. Opportunities and business risks are not assessed, and the recommendations are research steps, not business advice.

## Data sources

| Source | Used for | Login |
|---|---|---|
| IMF, World Bank | Country figures | None |
| Eurostat | Industry turnover and jobs in Europe | None |
| ILOSTAT | Jobs by industry, earnings and national inflation | None |
| UN Comtrade | Imports and exports | None |
| SEC EDGAR | Company filings | None |
| World Bank Enterprise Surveys, OpenAlex, GDELT | Surveys, papers and headlines to read. Never used as evidence | None |
| Wikidata, Wikipedia | Who a company is and who it competes with | None |
| US Census Bureau, Companies House | US industries and UK companies. **Not tested yet** | Free key |

Licences, limits and test results are in [the source registry](MARKETMIND_DATA_SOURCE_REGISTRY.md). UAE government data sites refuse automated access, so UAE figures come from the international sources.

## Run it on your computer

You need [Node.js](https://nodejs.org/) and Git. The project is pinned to Node 26.15.0 LTS (`.nvmrc`, `.node-version`; `engines` in `package.json` allows 26.15 up to, but not including, 27). Prerelease versions such as 27 alpha are not supported.

```sh
git clone https://github.com/sohaampatil/Marketmind.git
cd Marketmind
npm install
npm run dev
```

The MCP endpoint is then `http://localhost:8788/mcp`, using the Streamable HTTP transport. On Windows, use `npm.cmd` if PowerShell blocks `npm`.

### Run the checks

```sh
npm run typecheck   # looks for code mistakes
npm test            # automated tests using made-up replies
npm run test:live   # contacts the World Bank to check that it still works
```

With the server running in another window:

```sh
npm run benchmark   # asks 65 questions with known answers (about 10 minutes)
npm run report      # writes the accuracy report from saved results
npm run docs        # tests every connection and writes the source registry
```

Set `BENCHMARK_SET` to `fresh-1` or `fresh-2` to ask the other question sets. `npm run report` uses saved results for every set and for the older version, all in `benchmark/`.

### Try it by hand

1. Start the server with `npm run dev`.
2. In a second window, run `npx @modelcontextprotocol/inspector`. It opens a page in your browser.
3. Choose **Streamable HTTP**, enter `http://localhost:8788/mcp` and connect.
4. Open **Tools**, pick `research_question` and ask `What was Nike's revenue in 2024?`. The answer should be $51.362 billion, marked `VERIFIED`.

### Settings

All settings are optional. Copy `.env.example` to `.dev.vars` and fill in what you have. For the online version, use `npx wrangler secret put NAME`.

## How it works

The server understands the question, picks sources, collects and compares figures, and returns claims. It has no AI model and no database.

- [Architecture](MARKETMIND_ARCHITECTURE.md): how the code is organised
- [Research methodology](MARKETMIND_RESEARCH_METHODOLOGY.md): statuses, tolerances and rules
- [Accuracy report](MARKETMIND_ACCURACY_REPORT.md): measured results and weaknesses
- [System audit](MARKETMIND_SYSTEM_AUDIT.md): what was wrong in version 0.1.0
- [Performance report](MARKETMIND_PERFORMANCE_REPORT.md): processing time, requests and caching, measured before and after
- [Extraction test](MARKETMIND_EXTRACTION_TEST.md): reading less data for competitor research, measured and reverted
- [Performance investigation](MARKETMIND_PERFORMANCE_INVESTIGATION.md): where Cloudflare's processing time goes, and why competitor lists changed between runs
- [Final audit](MARKETMIND_FINAL_AUDIT.md), [accuracy](MARKETMIND_FINAL_ACCURACY_REPORT.md), [tests](MARKETMIND_FINAL_TEST_REPORT.md), [performance](MARKETMIND_FINAL_PERFORMANCE_REPORT.md) and [security](MARKETMIND_FINAL_SECURITY_REPORT.md) reports from the stabilisation work
- [Entity resolution](MARKETMIND_ENTITY_RESOLUTION.md): how parents, subsidiaries and brands are told apart
- [Stored Wikidata replies](MARKETMIND_WIKIDATA_STORE.md): why and how Wikidata replies are kept, the fallbacks when Wikidata fails, how competitor-list changes are explained, and the checks
- [Deployment readiness](MARKETMIND_DEPLOYMENT_READINESS.md): what is deployed where, the production release checks, and how to go back to the previous version

Every answer starts with `evidence_completeness`: COMPLETE, PARTIAL, INCOMPLETE, STALE, CONFLICTING, UNVERIFIED or NO_RELIABLE_DATA, with each failed provider and operation, any operation recovered by a second route, any stale stored copy used (with its fetch time), and whether data was fetched now or reused. An error reply with no answer says UNAVAILABLE. (STALE, recovered operations and UNAVAILABLE are on staging only for now.)

## Limitations

- Wikidata is edited by volunteers, so details can be wrong, outdated or missing. Smaller companies are often not listed.
- `VERIFIED` means that an official source says it. It does not mean that an independent source confirmed it.
- The connected AI app writes the final answer, and can still make mistakes or ignore the rules it is given.
- Market share, prices, customer opinions, and the accounts of most private companies are not available from any connected source.
- Questions are read by fixed rules, so an unusual wording can be missed. Naming the company, country or industry in its own field is more reliable.
- Each question is about one company and one country.
- Competitor lists are incomplete, and some listed companies are not real rivals. See the [accuracy report](MARKETMIND_ACCURACY_REPORT.md). Quoted statements can be old, so check their dates.
- Closed companies are spotted from the wording of Wikipedia's introduction. Some will be missed, and a renamed company may be left out by mistake.
- Past facts, such as a subsidiary that has been sold, are only left out where Wikidata records an end date.
- Industry lists depend on how Wikidata classifies each company, so major companies can be missing. They are ordered by how widely known a company is, not by size.
- The company filter can occasionally miss a company or include something that is not one.
- Data sources limit how often they can be called, so requests may sometimes be refused.
- The World Bank can be slow. Figures that do not arrive in time are reported as failed.

## Security

- All tools are read-only.
- The server only contacts a fixed list of approved hosts and does not follow redirects.
- Requests, replies and waiting times are limited.
- Text from outside sources is cleaned and should be treated as data, never as instructions.
- Logs record the tool name, outcome and duration, but not what was searched for.
- Private settings belong in `.dev.vars`, which Git ignores.

## Deployment

The server runs on the Cloudflare Workers free plan. There are two separate servers, each with its own settings and secrets:

| Server | Name on Cloudflare | Command |
|---|---|---|
| Test (staging) | `marketmind-mcp-staging` | `npm run deploy:staging` |
| Live (production) | `marketmind-mcp` | `npm run deploy:production` |

Sign in first with `npx wrangler login`. A plain `wrangler deploy` goes to staging, so the live server is only replaced on purpose.

Cloudflare shows the address when it finishes. Add `/mcp` to the end.

- The free plan allows 100,000 requests a day and 10 ms of processing time per request. In testing, research requests used about 20 to 100 ms and were still answered, but Cloudflare may refuse them when the server is busy.
- Anyone with the address can use it, up to 60 requests a minute each. To require a token, run `npx wrangler secret put MARKETMIND_ACCESS_TOKEN`. Add `--env production` for the live server. The staging server requires one.
- `npx wrangler tail` shows live logs, and `npx wrangler delete` takes the staging server offline. Both act on staging unless you add `--env production`.

## License

No license has been chosen yet, so all rights are reserved. Data from each source remains under that source's own terms.
