import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { healthReport } from "../data-sources/health";
import { getSource, isReady, SOURCES, type SourceId } from "../data-sources/registry";
import { toSafeMessage } from "../utils/errors";
import { fetchJson } from "../utils/http";
import { runTool } from "../utils/tool-result";

/** One small request for each source that works without a key. */
const PROBES: Partial<Record<SourceId, string>> = {
  world_bank: "https://api.worldbank.org/v2/country/AE/indicator/SP.POP.TOTL?format=json&mrnev=1",
  imf: "https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.RES/WEO/+/ARE.LP.A",
  un_comtrade: "https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=784&period=2022&partnerCode=0&partner2Code=0&cmdCode=64&flowCode=M&customsCode=C00&motCode=0",
  eurostat: "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/sbs_ovw_act?format=JSON&lang=EN&geo=DE&nace_r2=G47&indic_sbs=NETTUR_MEUR&sinceTimePeriod=2022",
  ilostat: "https://rplumber.ilo.org/data/indicator/?id=UNE_DEAP_SEX_AGE_RT_A&ref_area=DEU&sex=SEX_T&timefrom=2023&timeto=2023&format=.json",
  enterprise_surveys: "https://microdata.worldbank.org/index.php/api/catalog/search?collection%5B%5D=enterprise_surveys&country=IND&ps=1&format=json",
  sec_edgar: "https://data.sec.gov/api/xbrl/companyconcept/CIK0000320193/us-gaap/Assets.json",
  openalex: "https://api.openalex.org/works?per-page=1&select=id",
  gdelt: "https://api.gdeltproject.org/api/v2/doc/doc?query=retail%20sourcelang:english&mode=artlist&maxrecords=1&timespan=1d&format=json",
  wikidata: "https://www.wikidata.org/w/api.php?action=wbsearchentities&search=Infosys&language=en&limit=1&format=json",
  wikipedia: "https://en.wikipedia.org/w/api.php?action=query&titles=Infosys&format=json",
};

export interface Probe {
  source: string;
  works: boolean;
  ms: number;
  problem: string | null;
}

/** Contacts each source that is ready, once. */
export const testConnections = (): Promise<Probe[]> =>
  Promise.all(
    SOURCES.filter((source) => isReady(source) && PROBES[source.id]).map(async ({ id, name }): Promise<Probe> => {
      const startedAt = Date.now();
      try {
        await fetchJson(new URL(PROBES[id]!), { provider: name, timeoutMs: 20_000, maxBytes: 700_000 });
        return { source: name, works: true, ms: Date.now() - startedAt, problem: null };
      } catch (error) {
        return { source: name, works: false, ms: Date.now() - startedAt, problem: toSafeMessage(error) };
      }
    }),
  );

export function registerDataSources(server: McpServer): void {
  server.registerTool(
    "list_data_sources",
    {
      title: "List data sources",
      description:
        "List every data source with what it covers, its licence, its limits and whether it is connected. " +
        "Set test_connections to true to contact each one now, which takes up to 20 seconds.",
      inputSchema: z.object({ test_connections: z.boolean().optional().describe("Contact each source now. False if left out") }),
      outputSchema: z.object({
        sources: z.array(z.looseObject({ id: z.string(), name: z.string(), integration: z.string(), health: z.string() })),
        connection_test: z.array(z.object({ source: z.string(), works: z.boolean(), ms: z.number(), problem: z.string().nullable() })).nullable(),
        note: z.string(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ test_connections }) =>
      runTool("list_data_sources", async () => {
        const connection_test = test_connections ? await testConnections() : null;
        return {
          sources: healthReport().map(({ id, ...health }) => {
            // Website addresses that the server may contact are an internal detail.
            const { hosts: _, ...source } = getSource(id);
            return { ...source, ...health };
          }),
          connection_test,
          note: "Health covers this server since it last restarted, which can be minutes ago.",
        };
      }),
  );
}
