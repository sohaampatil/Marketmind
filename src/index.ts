import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";
import { refuse } from "./utils/access";
import { BodyTooLargeError, readLimitedText } from "./utils/http";

const MAX_REQUEST_BYTES = 64 * 1024;

// Handles MCP messages sent to /mcp using the Streamable HTTP transport.
const handleMcp = createMcpHandler(createServer, { route: "/mcp" });

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== "/mcp") {
      return new Response("Not found. The MCP endpoint is /mcp.\n", { status: 404 });
    }
    const refusal = await refuse(request, env.REQUEST_LIMIT);
    if (refusal) return refusal;
    if (request.method !== "POST") return handleMcp(request, env, ctx);

    try {
      const body = await readLimitedText(request.body, MAX_REQUEST_BYTES);
      return await handleMcp(
        new Request(request.url, { method: "POST", headers: request.headers, body, signal: request.signal }),
        env,
        ctx,
      );
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        return new Response("Request is too large.\n", { status: 413 });
      }
      throw error;
    }
  },
} satisfies ExportedHandler<Env>;
