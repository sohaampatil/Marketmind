# MarketMind architecture

MarketMind is one Cloudflare Worker that speaks MCP over Streamable HTTP. It has no database and no AI model. It collects and checks evidence, and the connected AI app writes the answer.

```text
AI app (Claude and others)
   |  POST /mcp
   v
index.ts            size limit, optional access token, limit on requests
   v
server.ts           rules for the AI app, 12 tools
   v
tools/              input checks, output shapes, safe error messages
   v
research/           plan -> collect -> compare -> calculate -> claims
   v
data-sources/       registry, health, one file for each source
providers/          Wikidata, Wikipedia, World Bank
   v
utils/http.ts       approved hosts only, turns, time and size limits, retries
   v
Official and public data services
```

## Folders

| Folder | Purpose |
| --- | --- |
| `src/tools` | One file for each tool or group of tools |
| `src/research` | `plan` (understands the question, picks sources), `research` (runs the plan), `company`, `country` and `growth` (topics), `claims` (statuses), `inflation` (separates price indexes), `calculate` (arithmetic), `verify` (checks claims) |
| `src/data-sources` | `registry` (every source and its details), `health`, `load` (fetch, check and cache), and one connector for each source |
| `src/providers` | The original three connectors |
| `src/utils` | Requests, caching, names, countries, errors and access |
| `tests` | Automated tests with made-up data |
| `benchmark` | Questions with known answers, run against real sources |

## Tools

| Tool | Purpose |
| --- | --- |
| `research_question` | Main tool. Researches a question and returns claims with statuses |
| `verify_claims` | Checks up to eight statements |
| `company_financials` | Yearly figures from US company filings |
| `calculate_market_size` | TAM, SAM and SOM |
| `list_data_sources` | Source details, health and a connection test |
| `search_company`, `analyse_company`, `compare_companies` | Company profiles |
| `find_competitors` | Competitors with evidence |
| `analyse_market` | Country indicators and listed companies |
| `generate_research_report` | Ten-section report written by fixed rules |
| `status` | Shows that the server is running |

The five research tools have output schemas, which the MCP library checks before a reply is sent.

## Decisions

| Decision | Reason |
| --- | --- |
| No AI model in the server | It would need a paid key, and fixed rules can be tested. Claude Pro does not include API use |
| No database | Figures change a few times a year, so 12 hours in memory is enough. A database could keep health history later |
| One registry for all sources | It is also the list of websites the server may contact, so nothing can be added by accident |
| Stages are functions and not separate AI agents | Planning, checking and arithmetic need exact rules |
| Limit of 46 requests a question | Cloudflare's free plan stops at 50 |
| Failures are part of the answer | A missing source is reported, and the rest of the answer still arrives |

## Security

- Only `https` addresses on the registry's host list are contacted, and redirects are not followed. Local addresses and cloud metadata services cannot be reached.
- No tool accepts an address to open.
- Keys are read from settings. They never appear in code, logs, cached addresses or replies.
- Logs contain the tool, the outcome and the time taken, and never the question.
- Outside text is shortened and cleaned, and text that looks like instructions to an AI is removed. This catches common wording only.
- Each address may send 60 requests a minute. If `MARKETMIND_ACCESS_TOKEN` is set, requests without it are refused.

## Adding a source

1. Try the service by hand and read its terms.
2. Add it to `src/data-sources/registry.ts`.
3. Write a connector that checks the reply's shape and returns `Figure` objects.
4. Add it to `planSources` with the number of requests it needs.
5. Add tests and at least one benchmark question.
