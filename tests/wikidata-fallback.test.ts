import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache, searchWikidata } from "../src/providers/wikidata";
import { type Entity, normaliseTime, rowsFromEntities } from "../src/providers/wikidata-entities";
import { clearHealth } from "../src/data-sources/health";
import { evidenceCompleteness } from "../src/utils/completeness";
import { withRequestScope } from "../src/utils/request-scope";

// Mocked: no outside service is used. Entries and names are made up.

const item = (id: string) => ({ snaktype: "value", datavalue: { type: "wikibase-entityid", value: { id } } });
const time = (value: string) => ({ snaktype: "value", datavalue: { type: "time", value: { time: value, precision: 11 } } });
const text = (value: string) => ({ snaktype: "value", datavalue: { type: "string", value } });
type Snak = { snaktype: string; datavalue?: { type: string; value: unknown } };
const statement = (rank: string, mainsnak: Snak, qualifiers?: Record<string, Snak[]>) => ({ rank, mainsnak, ...(qualifiers ? { qualifiers } : {}) });

const NOW = Date.parse("2026-12-20T00:00:00Z");

describe("company facts from the entity API (mocked)", () => {
  const entities: Record<string, Entity> = {
    Q100: {
      id: "Q100",
      sitelinks: { enwiki: {}, dewiki: {}, frwiki: {} },
      claims: {
        // Preferred beats normal; deprecated never counts.
        P31: [statement("normal", item("Q4830453")), statement("preferred", item("Q46970")), statement("deprecated", item("Q5"))],
        // A listing that ended in the past is left out; one ending in the future stays.
        P414: [
          statement("normal", item("Q13677"), { P582: [time("+2019-06-30T00:00:00Z")] }),
          statement("normal", item("Q151139"), { P582: [time("+2030-01-01T00:00:00Z")] }),
        ],
        P17: [statement("normal", item("Q30")), statement("normal", item("Q55"))],
        // A founding year only is written as 1 January, as the query service writes it.
        P571: [statement("normal", time("+1985-00-00T00:00:00Z"))],
        P856: [statement("normal", text("https://example.com"))],
        // "Unknown value" gives no row.
        P127: [statement("normal", { snaktype: "somevalue" })],
      },
    },
    // Asked for as Q200, but it was merged into Q300: the query service gives nothing for Q200.
    Q200: { id: "Q300", claims: { P31: [statement("normal", item("Q4830453"))] } },
  };
  const labels = new Map<string, Record<string, { value: string }>>([
    ["Q46970", { en: { value: "airline" } }],
    ["Q151139", { mul: { value: "Example Exchange" } }],
    ["Q30", { en: { value: "United States" } }],
    ["Q55", { en: { value: "Netherlands" } }],
  ]);

  it("keeps only best-rank, unended statements, with the query service's labels, dates and country codes", () => {
    const rows = rowsFromEntities(["Q200", "Q100"], entities, ["P31", "P414", "P17", "P571", "P856", "P127"], labels, NOW)
      .map((row) => [row.prop.value.split("/").pop(), row.value.value.replace("http://www.wikidata.org/entity/", ""), row.valueLabel.value, row.iso?.value ?? null, row.pages?.value]);
    expect(rows).toEqual([
      ["P31", "Q46970", "airline", null, "3"],
      ["P414", "Q151139", "Example Exchange", null, "3"],
      ["P17", "Q30", "United States", "US", "3"],
      // Q55, the constituent country, has no ISO code on Wikidata, so none is given.
      ["P17", "Q55", "Netherlands", null, "3"],
      ["P571", "1985-01-01T00:00:00Z", "1985-01-01T00:00:00Z", null, "3"],
      ["P856", "https://example.com", "https://example.com", null, "3"],
    ]);
  });

  it("writes dates as the query service does", () => {
    expect(normaliseTime("+1985-03-25T00:00:00Z")).toBe("1985-03-25T00:00:00Z");
    expect(normaliseTime("+1985-03-00T00:00:00Z")).toBe("1985-03-01T00:00:00Z");
    expect(normaliseTime("+1985-00-00T00:00:00Z")).toBe("1985-01-01T00:00:00Z");
  });
});

describe("company facts when the query service fails (mocked)", () => {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  let entityApiWorks: boolean;
  beforeEach(() => {
    clearWikidataCache();
    clearHealth();
    entityApiWorks = true;
    vi.stubGlobal("fetch", vi.fn(async (input: URL) => {
      const url = new URL(input);
      if (url.hostname === "query.wikidata.org") return new Response("busy", { status: 504 });
      const params = url.searchParams;
      if (params.get("action") === "wbsearchentities") return json({ search: [{ id: "Q100", label: "Examplair", description: "airline" }] });
      if (!entityApiWorks) return new Response("down", { status: 503 });
      if (params.get("props") === "labels") return json({ entities: { Q46970: { labels: { en: { value: "airline" } } }, Q30: { labels: { en: { value: "United States" } } } } });
      if (params.get("action") === "wbgetentities") {
        return json({ entities: { Q100: { id: "Q100", sitelinks: { enwiki: {} }, claims: { P31: [statement("normal", item("Q46970"))], P17: [statement("normal", item("Q30"))] } } } });
      }
      return json({});
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("fetches the same facts from the entity API, and lists the query as recovered, not failed", async () => {
    const { search, completeness } = await withRequestScope(async () => {
      const result = await searchWikidata("Examplair");
      return { search: result, completeness: evidenceCompleteness("search_company", { status: "ok" }) };
    });
    const company = search.entities[0]!;
    expect(company.facts.types).toEqual(["airline"]);
    expect(company.facts.countries).toEqual(["United States"]);
    expect(company.countryCodes).toEqual(["US"]);
    expect(completeness.failed_operations).toEqual([]);
    expect(completeness.recovered_operations).toEqual([
      { provider: "Wikidata", operation: "company facts (SPARQL)", failure: "unavailable", recovered_by: "Wikidata entity API (www.wikidata.org)" },
    ]);
    expect(completeness.state).toBe("COMPLETE");
  }, 30_000);

  it("reports both failures, and gives no facts, when the entity API fails too", async () => {
    entityApiWorks = false;
    const outcome = await withRequestScope(async () => {
      const error = await searchWikidata("Examplair").then(() => null, (failure: Error) => failure);
      return { error, completeness: evidenceCompleteness("search_company", { status: "company_not_found" }) };
    });
    expect(outcome.error).toBeInstanceOf(Error);
    expect(outcome.completeness.state).toBe("INCOMPLETE");
    expect(outcome.completeness.recovered_operations).toEqual([]);
    expect(outcome.completeness.failed_operations.map(({ operation }) => operation)).toEqual(["company facts (entity API)", "company facts (SPARQL)"]);
  }, 60_000);
});
