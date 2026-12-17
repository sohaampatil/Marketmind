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

- Replies are kept in memory for up to 12 hours (a day for World Bank figures).
- Each reply is checked against the expected shape before it is used.
- A dropped connection or server error is tried once more. After a "too many requests" reply, that happens only if the source says it will be ready within three seconds.
- A source that fails repeatedly rests for 30 seconds.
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
