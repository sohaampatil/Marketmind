import { McpServer } from "@modelcontextprotocol/server";
import { registerAnalyseCompany } from "./tools/analyse-company";
import { registerAnalyseMarket } from "./tools/analyse-market";
import { registerCompareCompanies } from "./tools/compare-companies";
import { registerFindCompetitors } from "./tools/find-competitors";
import { registerGenerateReport } from "./tools/generate-report";
import { registerSearchCompany } from "./tools/search-company";
import { registerStatus } from "./tools/status";

const SERVER_INFO = { name: "marketmind-mcp", version: "0.1.0" };

/**
 * Builds a new MCP server. This runs for every request, so nothing is shared
 * between different users. Each tool lives in its own file and is added here.
 */
export function createServer(): McpServer {
  const server = new McpServer(SERVER_INFO);
  registerStatus(server, SERVER_INFO);
  registerSearchCompany(server);
  registerAnalyseCompany(server);
  registerAnalyseMarket(server);
  registerFindCompetitors(server);
  registerCompareCompanies(server);
  registerGenerateReport(server);
  return server;
}
