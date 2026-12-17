import type { McpServer } from "@modelcontextprotocol/server";
import { isReady, readSetting, SOURCES } from "../data-sources/registry";
import { runTool } from "../utils/tool-result";

export function registerStatus(server: McpServer, info: { name: string; version: string }): void {
  server.registerTool(
    "status",
    {
      title: "Server status",
      description: "Check that the MarketMind server is running. Does not check outside data sources.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      runTool("status", () => ({
        status: "ok",
        server: info.name,
        version: info.version,
        stage: "prototype",
        environment: readSetting("MARKETMIND_ENVIRONMENT") ?? "unknown",
        checked_at: new Date().toISOString(),
        configured_data_sources: SOURCES.filter(isReady).map(({ name }) => name),
      })),
  );
}
