import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server";
import { refuse } from "./utils/access";
import { BodyTooLargeError, readLimitedText } from "./utils/http";
import { withStore } from "./utils/store";
import { mark, timed, timingSummary, withTimeline } from "./utils/timing";

const MAX_REQUEST_BYTES = 64 * 1024;

// Handles MCP messages sent to /mcp using the Streamable HTTP transport.
const handleMcp = createMcpHandler(() => timed("server_setup", createServer), { route: "/mcp" });

/** The kind of MCP message, such as "tools/call", for the timing log. Nothing else from the request is logged. */
const methodOf = (body: string) => /"method"\s*:\s*"([\w/]{1,40})"/.exec(body)?.[1] ?? "unknown";

/** Logs the timing of each phase once the whole reply has been sent. */
function logWhenSent(response: Response, method: string): Response {
  if (!response.body) {
    console.log(JSON.stringify({ request_timing: { method, ...timingSummary() } }));
    return response;
  }
  const done = new TransformStream<Uint8Array, Uint8Array>({
    flush: () => console.log(JSON.stringify({ request_timing: { method, ...timingSummary() } })),
  });
  return new Response(response.body.pipeThrough(done), response);
}

export default {
  fetch(request, env, ctx) {
    // Staging has a KV store for Wikidata replies. Without one, every request goes to the source.
    const store = env.WIKIDATA_STORE ? { kv: env.WIKIDATA_STORE, waitUntil: (work: Promise<unknown>) => ctx.waitUntil(work) } : null;
    return withStore(store, () => withTimeline(async () => {
      if (new URL(request.url).pathname !== "/mcp") {
        return new Response("Not found. The MCP endpoint is /mcp.\n", { status: 404 });
      }
      const refusal = await refuse(request, env.REQUEST_LIMIT);
      mark("access_checked");
      if (refusal) return refusal;
      if (request.method !== "POST") return handleMcp(request, env, ctx);

      try {
        const body = await readLimitedText(request.body, MAX_REQUEST_BYTES);
        mark("request_read");
        const response = await handleMcp(
          new Request(request.url, { method: "POST", headers: request.headers, body, signal: request.signal }),
          env,
          ctx,
        );
        return logWhenSent(response, methodOf(body));
      } catch (error) {
        if (error instanceof BodyTooLargeError) {
          return new Response("Request is too large.\n", { status: 413 });
        }
        throw error;
      }
    }));
  },
} satisfies ExportedHandler<Env>;
