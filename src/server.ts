import { McpServer } from "@modelcontextprotocol/server";

export const SERVER_NAME = "marketmind-mcp";
export const SERVER_VERSION = "0.1.0";

/**
 * Builds a new MCP server. This runs for every request, so nothing is shared
 * between different users. Tools will be registered here.
 */
export function createServer(): McpServer {
  return new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
}
