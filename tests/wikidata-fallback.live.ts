import { describe, expect, it } from "vitest";
import { FACT_PROPERTIES, factsQuery } from "../src/providers/wikidata";
import { type FactBinding, fetchFactsFromEntities } from "../src/providers/wikidata-entities";
import { fetchJson } from "../src/utils/http";
import { withRequestScope } from "../src/utils/request-scope";

// Live: asks the Wikidata query service and the Wikidata entity API for the same entries, and compares the rows.
// The entity API is the fallback used when the query service fails, so it must give the same facts.

const NAMES = ["Emirates", "FedEx", "Vodafone", "Ryanair", "BMW", "Zomato", "Netflix", "Carrefour", "Toyota", "Subaru Corporation", "Condor Flugdienst"];

const asText = (row: FactBinding) =>
  [row.item.value.split("/").pop(), row.prop.value.split("/").pop(), row.value.value, row.valueLabel.value, row.iso?.value ?? "", row.pages?.value ?? "", row.share?.value ?? "", row.shareUnit?.value ?? ""].join(" | ");

async function idsFor(name: string): Promise<string[]> {
  const url = new URL("https://www.wikidata.org/w/api.php");
  url.search = new URLSearchParams({ action: "wbsearchentities", search: name, language: "en", type: "item", limit: "10", format: "json", formatversion: "2" }).toString();
  const reply = (await fetchJson(url, { provider: "Wikidata" })) as { search: { id: string }[] };
  return reply.search.map(({ id }) => id);
}

describe("company facts: entity API fallback against the query service (live)", () => {
  for (const name of NAMES) {
    it(`gives the same rows as the query service for "${name}"`, { timeout: 120_000 }, async () => {
      const { sparql, entities } = await withRequestScope(async () => {
        const ids = await idsFor(name);
        const sparqlReply = (await fetchJson(new URL("https://query.wikidata.org/sparql"), {
          provider: "Wikidata",
          timeoutMs: 45_000,
          init: { method: "POST", headers: { Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ query: factsQuery(ids) }).toString() },
        })) as { results: { bindings: FactBinding[] } };
        const fallback = await fetchFactsFromEntities(ids, FACT_PROPERTIES);
        return { sparql: sparqlReply.results.bindings.map(asText).sort(), entities: fallback.results.bindings.map(asText).sort() };
      });
      const onlySparql = sparql.filter((row) => !entities.includes(row));
      const onlyEntities = entities.filter((row) => !sparql.includes(row));
      console.log(JSON.stringify({ name, sparql_rows: sparql.length, entity_rows: entities.length, only_sparql: onlySparql, only_entity_api: onlyEntities }));
      expect({ onlySparql, onlyEntities }).toEqual({ onlySparql: [], onlyEntities: [] });
    });
  }
});
