# MarketMind MCP Server

MarketMind gives AI apps tools for researching companies and markets using free public data. Every research result includes its source, the date it was retrieved, and a list of what could not be found.

It is an [MCP](https://modelcontextprotocol.io/) server written in TypeScript for Cloudflare Workers.

> **This is an early prototype.** It is online for testing, but it is not ready for production use.

The public MCP endpoint is `https://marketmind-mcp.marketmind-mcp.workers.dev/mcp`. It uses Streamable HTTP and needs no login.

## Tools

| Tool | Status | What it does |
|---|---|---|
| `status` | Available | Confirms that the server is running |
| `search_company` | Available | Finds a company's website, industry, headquarters and other listed details |
| `analyse_market` | Available | Collects economic indicators for a country and lists companies in an industry |
| `analyse_company` | Available | Builds a structured company profile, with unknown details clearly marked |
| `find_competitors` | Available | Finds competitors, with evidence, a confidence level and a source for each |
| `compare_companies` | Available | Puts two to five companies side by side |
| `generate_research_report` | Available | Combines the evidence into a report with numbered references |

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

Returns a short Wikipedia summary, an overview, products, locations, group structure, employees and revenue. Each section links to the exact Wikidata statements behind it. Business model and target customers are always `unknown`, because no connected source covers them.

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

Returns up to eight World Bank indicators and up to ten companies listed in Wikidata, most widely known first. Companies that Wikipedia describes in the past tense are moved to `left_out`, because they have probably closed or merged. It does not provide market size, trends or opportunities, and says so in the result.

### `find_competitors`

| Input | Required | Example |
|---|---|---|
| `company_name` | Yes | `Tesco` |
| `industry` | No | `food delivery`. Useful when the results are poor |
| `country` | No | `India`. The company's own country is used if this is left out |

Returns up to ten companies, and only those with evidence. Being alike is not enough:

- `high`: Wikipedia says the two companies compete. The sentence is quoted and linked
- `medium`: they do the same kind of business, and Wikipedia links or groups them together
- `low`: weaker signs. Mostly shown when there is hardly anything better

The rest of the answer explains what was not counted:

- `similar_companies_elsewhere`: companies that do the same thing but were not found to work in the same country. They are not competitors
- `left_out`: companies that have probably closed, belong to the same group, or are the parent of a company already listed. For example, Eternal Limited owns Zomato, so only Zomato is listed
- `owned_by`: the owner, where Wikipedia names one

### `generate_research_report`

| Input | Required | Example |
|---|---|---|
| `research_topic` | Yes | `Infosys` or `airline`. One company or one industry, not a full question |
| `country` | For market reports | `Germany` or `DE` |
| `report_type` | No | `company` or `market`. Worked out from the topic if this is left out |

Returns a ten-section report as readable text and as structured data. It is assembled by fixed rules, without an AI model. Opportunities and business risks are not assessed, and the recommendations are research steps, not business advice.

## Data sources

| Source | Used for | Status |
|---|---|---|
| [Wikidata](https://www.wikidata.org/) | Company details and industry lists | In use (CC0) |
| [Wikipedia](https://en.wikipedia.org/) | Short company summaries, finding similar companies, and spotting companies that have closed | In use (CC BY-SA 4.0) |
| [World Bank Open Data](https://data.worldbank.org/) | Country-level economic indicators | In use (CC BY 4.0) |
| [SEC EDGAR](https://www.sec.gov/edgar) | US company filings | Planned |

No API keys are needed.

## Run it on your computer

You need [Node.js](https://nodejs.org/) 22.23 or later (24 or 26 LTS recommended) and Git.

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

## How it works

```
AI app → /mcp → tool → data provider → public API
```

| Folder | Contents |
|---|---|
| `src/index.ts` | Receives web requests |
| `src/server.ts` | Creates the MCP server and adds its tools |
| `src/tools/` | One file for each tool |
| `src/providers/` | One file for each data source |
| `src/utils/` | Shared code for validation, errors, caching and safe web requests |

The server keeps no database. It remembers recent results for a short time to avoid repeat requests.

## Limitations

- Wikidata is edited by volunteers, so details can be wrong, outdated or missing. Smaller companies are often not listed.
- Results are labelled `source_derived` or `estimate`. Nothing is independently verified.
- Competitor lists are not complete or fully accurate. In a check of 30 well-known companies in December 2026, all 29 that loaded had an expected rival in the top five, and between half and two thirds of the expected rivals were found. A few listed companies were not real rivals. Results can change between runs when a source is slow, and quoted statements can be old, so check their dates.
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

The server runs on the Cloudflare Workers free plan. To deploy your own copy:

```sh
npx wrangler login
npm run deploy
```

Cloudflare shows the address when it finishes. Add `/mcp` to the end.

- The free plan allows 100,000 requests a day and 10 ms of processing time per request. In testing, research requests used about 20 to 100 ms and were still answered, but Cloudflare may refuse them when the server is busy.
- Anyone with the address can use it, and everyone shares the same limits.
- `npx wrangler tail` shows live logs, and `npx wrangler delete` takes the server offline.

## License

No license has been chosen yet, so all rights are reserved. Data from each source remains under that source's own terms.
