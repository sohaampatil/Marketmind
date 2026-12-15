import { InputError, ProviderError, toSafeMessage } from "./errors";

/**
 * Runs a tool and turns the outcome into an MCP reply. Logs only the tool name,
 * outcome and duration, never what the user searched for.
 */
export async function runTool(tool: string, work: () => Promise<object> | object) {
  const startedAt = Date.now();
  try {
    const data = await work();
    console.log(JSON.stringify({ tool, outcome: "ok", ms: Date.now() - startedAt }));
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
      structuredContent: data as Record<string, unknown>,
    };
  } catch (error) {
    const outcome =
      error instanceof ProviderError ? error.kind : error instanceof InputError ? "invalid_input" : "internal_error";
    console.error(JSON.stringify({ tool, outcome, ms: Date.now() - startedAt }));
    return {
      content: [{ type: "text" as const, text: toSafeMessage(error) }],
      isError: true,
    };
  }
}
