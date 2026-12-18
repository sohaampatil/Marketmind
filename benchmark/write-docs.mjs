/**
 * Writes MARKETMIND_DATA_SOURCE_REGISTRY.md from the code, so that the two cannot drift apart.
 * Tests each connection through a running server first: npm run dev, then npm run docs.
 */
import { writeFileSync } from "node:fs";
import { SOURCES } from "../src/data-sources/registry.ts";

const response = await fetch(process.env.MARKETMIND_URL ?? "http://localhost:8788/mcp", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_data_sources", arguments: { test_connections: true } } }),
});
const text = await response.text();
const line = text.split("\n").filter((part) => part.startsWith("data:")).pop();
const { connection_test } = JSON.parse(line ? line.slice(5) : text).result.structuredContent;
const tested = new Map(connection_test.map((probe) => [probe.source, probe]));

const LOGIN = { none: "None", free_key: "Free key", credentials: "Approved account" };
const result = ({ name, integration }) => {
  const probe = tested.get(name);
  if (probe) return probe.works ? `Working (${(probe.ms / 1000).toFixed(1)} s)` : `Failed: ${probe.problem}`;
  return integration === "needs_key" ? "Not tested, needs a key" : "Not available";
};
const row = (cells) => `| ${cells.map((cell) => String(cell).replaceAll("|", "\\|")).join(" | ")} |`;
const count = (state) => SOURCES.filter(({ integration }) => integration === state).length;

const page = `# MarketMind data source registry

This file is written by \`npm run docs\` from \`src/data-sources/registry.ts\`. Connections were tested on ${new Date().toISOString().slice(0, 10)}, with one request each.

${SOURCES.length} sources are registered: ${count("connected")} connected, ${count("needs_key")} waiting for a free key, and ${count("unavailable")} not available.

## Connection results

${row(["Source", "Category", "Login", "Test result"])}
${row(["---", "---", "---", "---"])}
${SOURCES.map((source) => row([source.name, source.category, LOGIN[source.authentication], result(source)])).join("\n")}

A failed test can be temporary. GDELT and the World Bank are often slow or busy, and answers say when a source failed.

## Details

${SOURCES.map((source) =>
  [
    `### ${source.name}`,
    "",
    `- **Website:** <${source.official_url}>`,
    `- **Endpoint:** ${source.api_endpoint ? `\`${source.api_endpoint}\`` : "None found"}`,
    `- **Type of evidence:** ${source.authority.replaceAll("_", " ")}`,
    `- **Data:** ${source.data_categories.join(", ")}`,
    `- **Coverage:** ${source.coverage}`,
    `- **Updates:** ${source.update_frequency}`,
    `- **Request limit:** ${source.rate_limit}`,
    `- **Licence:** ${source.licence}`,
    `- **Credit line:** ${source.attribution}`,
    ...(source.key_setting ? [`- **Setting for the key:** \`${source.key_setting}\`${source.integration === "connected" ? " (optional)" : ""}`] : []),
    `- **Notes:** ${source.notes}`,
  ].join("\n"),
).join("\n\n")}

## How requests are handled

- Replies are kept in memory for a fixed time, then fetched again. An expired copy is never used.

  | Data | Kept for |
  | --- | --- |
  | GDELT news | 15 minutes |
  | Wikidata and Wikipedia lookups | 1 hour (country lists of Wikidata categories: 24 hours) |
  | Statistics and filings loaded through the shared loader (IMF, Eurostat, ILOSTAT, Comtrade, Census, SEC, OpenAlex, Enterprise Surveys, Companies House) | 12 hours |
  | World Bank indicators | 24 hours |

- Every answer has \`evidence_completeness.data_freshness\`: for each provider, whether its data was fetched now (\`live\`), reused from memory (\`reused_from_memory\`) or both, with the time the reused copy was fetched.
- Each reply is checked against the expected shape before it is used. A reply that arrives (HTTP 200) but has the wrong shape counts as a failure of that provider (\`invalid_response\`), not as evidence.
- Retries: up to three attempts in all after a dropped connection or a server error, and two after a quick Wikidata or Wikipedia lookup that timed out (it has already waited 7 seconds). The wait grows each time (about 200–400 ms, then 400–800 ms; never more than 3 seconds), with random spread so that many requests do not retry at once. After a "too many requests" reply, a retry happens only if the source says it will be ready within three seconds. Refusals such as 404 or 400 are not retried.
- A source that fails 12 times in a row rests for 30 seconds. Each request counts once, after its retries.
- Every failure that remains is recorded with the **provider that failed** and the **operation** (for example "Wikidata, company traits (SPARQL)" or "Wikipedia, similar-article search"). Answers list these in \`evidence_completeness.failed_operations\`, and error replies list them too. The provider is taken from the host that failed, so a Wikidata lookup made while reading Wikipedia is reported as Wikidata.
- Two parts of one answer that need the same data share one request.
- Last success and last failure are shown by the \`list_data_sources\` tool. They are kept in memory only, so they start again when the server restarts.

## Looked at and not used

| Source | Reason |
| --- | --- |
| u.ae open data, uaestat.fcsc.gov.ae | Refuse automated access (HTTP 403). MarketMind does not work around blocks |
| bayanat.ae | Its data service no longer exists (HTTP 404) |
| dubai.ae | An information website. No open data service was found |
| SEC company search (www.sec.gov) | Refuses this server (HTTP 403). Company numbers come from Wikidata and a short checked list |
`;
writeFileSync(new URL("../MARKETMIND_DATA_SOURCE_REGISTRY.md", import.meta.url), page);
console.log(connection_test);
