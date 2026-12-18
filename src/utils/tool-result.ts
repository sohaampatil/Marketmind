import { requestStats, requestsUsed, withRequestScope } from "./request-scope";
import { InputError, ProviderError, toSafeMessage } from "./errors";
import { mark, timed } from "./timing";

/**
 * Runs a tool and turns the outcome into an MCP reply. Logs only the tool name,
 * outcome and duration, never what the user searched for.
 */
export async function runTool<T extends object>(
  tool: string,
  work: () => Promise<T> | T,
  /** How to show the result as text. Plain JSON is used if this is left out. */
  toText: (data: T) => string = (data) => JSON.stringify(data, null, 2),
) {
  const startedAt = Date.now();
  mark("tool_started");
  try {
    let stats = {};
    const data = await withRequestScope(async () => {
      const result = await work();
      stats = { requests: requestsUsed(), ...requestStats() };
      return result;
    });
    mark("research_done");
    console.log(JSON.stringify({ tool, outcome: "ok", ms: Date.now() - startedAt, ...stats }));
    const text = timed("format", () => toText(data));
    mark("tool_done");
    return {
      content: [{ type: "text" as const, text }],
      structuredContent: data as Record<string, unknown>,
    };
  } catch (error) {
    const outcome =
      error instanceof ProviderError ? error.kind : error instanceof InputError ? "invalid_input" : "internal_error";
    console.error(JSON.stringify({ tool, outcome, ms: Date.now() - startedAt }));
    mark("research_done");
    mark("tool_done");
    return {
      content: [{ type: "text" as const, text: toSafeMessage(error) }],
      isError: true,
    };
  }
}
