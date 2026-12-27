// Checks MarketMind's copy of Wikidata's country codes (src/providers/wikidata-iso-codes.ts) against Wikidata, by two
// independent routes, and with --write replaces it.
//   Route A, the query service: entries with a best-rank P297 statement. This is what the live facts query reads.
//   Route B, the search servers: every entry with a P297 statement (the search index keeps every rank).
// The copy is written only from route A, because route B can include codes Wikidata has marked as outdated. If route A
// fails, the script reports route B's differences and leaves the copy alone. Usage:
//   node scripts/refresh-iso-codes.mjs            check only; exits 1 if the copy differs from route A
//   node scripts/refresh-iso-codes.mjs --write    also rewrite the copy from route A
import fs from "node:fs";

const FILE = new URL("../src/providers/wikidata-iso-codes.ts", import.meta.url);
const HEADERS = { "User-Agent": "MarketMind-MCP-bot/0.2 (https://github.com/sohaampatil/Marketmind)", Accept: "application/json" };
const QUERY = "SELECT ?c ?iso WHERE { ?c p:P297 ?s . ?s ps:P297 ?iso ; a wikibase:BestRank . }";

async function routeA() {
  const response = await fetch("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: { ...HEADERS, Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ query: QUERY }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`query service: HTTP ${response.status}`);
  const codes = {};
  for (const row of (await response.json()).results.bindings) {
    const id = row.c.value.split("/").pop();
    if (/^Q\d+$/.test(id) && /^[A-Z]{2}$/.test(row.iso.value)) codes[id] = row.iso.value;
  }
  return codes;
}

async function routeB() {
  const api = (params) => fetch(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ ...params, format: "json", formatversion: "2" })}`, { headers: HEADERS, signal: AbortSignal.timeout(30_000) }).then((r) => {
    if (!r.ok) throw new Error(`search servers: HTTP ${r.status}`);
    return r.json();
  });
  const search = await api({ action: "query", list: "search", srsearch: "haswbstatement:P297", srnamespace: "0", srlimit: "500", srprop: "" });
  const ids = search.query.search.map(({ title }) => title);
  if (search.query.searchinfo.totalhits > ids.length) throw new Error("search servers: more than 500 entries");
  const codes = {};
  for (let start = 0; start < ids.length; start += 50) {
    const docs = await api({ action: "query", prop: "cirrusdoc", titles: ids.slice(start, start + 50).join("|"), cdincludes: "statement_keywords" });
    for (const page of docs.query.pages) {
      const found = (page.cirrusdoc?.[0]?.source?.statement_keywords ?? []).filter((k) => /^P297=[A-Z]{2}$/.test(k)).map((k) => k.slice(5));
      if (found.length > 0) codes[page.title] = found.sort().join("|");
    }
  }
  return codes;
}

function readCopy() {
  const text = fs.readFileSync(FILE, "utf8");
  const body = text.slice(text.indexOf("ISO_CODES_BY_ENTITY"), text.indexOf("};", text.indexOf("ISO_CODES_BY_ENTITY")));
  return { text, codes: Object.fromEntries([...body.matchAll(/(Q\d+): "([A-Z]{2})"/g)].map((m) => [m[1], m[2]])) };
}

function differences(copy, live) {
  const ids = [...new Set([...Object.keys(copy), ...Object.keys(live)])].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  return ids.filter((id) => copy[id] !== live[id]).map((id) => ({ id, copy: copy[id] ?? null, live: live[id] ?? null }));
}

const write = process.argv.includes("--write");
const { text, codes: copy } = readCopy();
const today = new Date().toISOString().slice(0, 10);
const report = { checked_on: today, copy_entries: Object.keys(copy).length };
let a = null;
try {
  a = await routeA();
  report.route_a = { entries: Object.keys(a).length, differences: differences(copy, a) };
} catch (error) {
  report.route_a = { failed: String(error.message ?? error) };
}
try {
  const b = await routeB();
  // Route B can hold more than one code for an entry (every rank); it agrees if the copy's code is among them.
  const disagree = Object.keys({ ...copy, ...b }).filter((id) => !(b[id] ?? "").split("|").includes(copy[id] ?? "-"));
  report.route_b = { entries: Object.keys(b).length, disagreeing_with_copy: disagree.map((id) => ({ id, copy: copy[id] ?? null, search_index: b[id] ?? null })) };
} catch (error) {
  report.route_b = { failed: String(error.message ?? error) };
}
console.log(JSON.stringify(report, null, 2));

if (write) {
  if (!a) {
    console.error("Not written: the query service (route A) failed, and route B alone is not trusted to replace the copy.");
    process.exit(2);
  }
  if (Object.keys(a).length < 200) {
    console.error("Not written: route A returned too few entries to be a full list.");
    process.exit(2);
  }
  const ids = Object.keys(a).sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));
  const lines = [];
  for (let i = 0; i < ids.length; i += 8) lines.push(`  ${ids.slice(i, i + 8).map((id) => `${id}: "${a[id]}"`).join(", ")},`);
  const start = text.indexOf("export const ISO_CODES_BY_ENTITY");
  const end = text.indexOf("};", start) + 2;
  const header = text
    .slice(0, start)
    .replace(/ISO_CODES_TAKEN_ON = "\d{4}-\d\d-\d\d"/, `ISO_CODES_TAKEN_ON = "${today}"`)
    .replace(/\d+ entries, fetched from/, `${ids.length} entries, fetched from`)
    .replace(/query service on \d{4}-\d\d-\d\d/, `query service on ${today}`);
  const updated = `${header}export const ISO_CODES_BY_ENTITY: Readonly<Record<string, string>> = {\n${lines.join("\n")}\n};${text.slice(end)}`;
  fs.writeFileSync(FILE, updated);
  console.error(`Written: ${ids.length} entries, taken on ${today}.`);
}
process.exit(report.route_a.differences?.length ? 1 : 0);
