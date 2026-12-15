import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";

// Handles MCP messages sent to /mcp using the Streamable HTTP transport.
const handleMcp = createMcpHandler(createServer, { route: "/mcp" });

export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname === "/mcp") {
      return handleMcp(request, env, ctx);
    }
    return new Response("Not found. The MCP endpoint is /mcp.\n", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
