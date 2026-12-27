import { type EvidenceCompleteness, evidenceCompleteness } from "./completeness";
import { requestStats, requestsUsed, type SourceFailure, sourceFailures, withRequestScope } from "./request-scope";
import { InputError, ProviderError, toSafeMessage } from "./errors";
import { mark, timed } from "./timing";

type WithCompleteness<T> = { evidence_completeness: EvidenceCompleteness } & T;

/**
 * Runs a tool and turns the outcome into an MCP reply. Every answer starts with how complete its evidence is,
 * which provider and operation failed, and whether data was reused from memory. Logs only the tool name,
 * outcome and duration, never what the user searched for.
 */
export async function runTool<T extends object>(
  tool: string,
  work: () => Promise<T> | T,
  /** How to show the result as text. Plain JSON is used if this is left out. */
  toText?: (data: T) => string,
) {
  const startedAt = Date.now();
  mark("tool_started");
  /** What failed on the way, kept so that an error reply can name every provider and operation. */
  let failures: SourceFailure[] = [];
  try {
    let stats = {};
    const data: WithCompleteness<T> = await withRequestScope(async () => {
      let result: T;
      try {
        result = await work();
      } finally {
        failures = sourceFailures();
      }
      stats = { requests: requestsUsed(), ...requestStats() };
      return { evidence_completeness: evidenceCompleteness(tool, result as Record<string, unknown>), ...result };
    });
    mark("research_done");
    console.log(JSON.stringify({ tool, outcome: "ok", ms: Date.now() - startedAt, ...stats }));
    const text = timed("format", () => (toText ? withSummary(data.evidence_completeness, toText(data)) : JSON.stringify(data, null, 2)));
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
      content: [{ type: "text" as const, text: withFailures(toSafeMessage(error), failures) }],
      isError: true,
    };
  }
}

/** Puts the completeness of the evidence at the top of an answer written as text. */
function withSummary({ state, reason, failed_operations, recovered_operations }: EvidenceCompleteness, text: string): string {
  const failed = failed_operations.map(({ provider, operation, message }) => `- ${provider}, ${operation}: ${message}`);
  const recovered = recovered_operations.map(({ provider, operation, recovered_by }) => `- ${provider}, ${operation} failed, and the same data was fetched live from ${recovered_by}.`);
  return [`**Evidence completeness: ${state}.** ${reason}`, ...failed, ...recovered, "", text].join("\n");
}

/** Adds every provider and operation that failed to an error message, so the user can see what went wrong where. */
function withFailures(message: string, failures: SourceFailure[]): string {
  if (failures.length === 0) return message;
  const lines = failures.map(({ provider, operation, message: detail }) => `- ${provider}, ${operation}: ${detail}`);
  // No answer at all: the data is unavailable, which does not show that none exists.
  return [message, "", "Evidence completeness: UNAVAILABLE. No answer could be given because these sources failed, so this does not show that no data exists:", ...lines].join("\n");
}
