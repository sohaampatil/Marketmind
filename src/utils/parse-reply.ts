import { z } from "zod";
import { ProviderError } from "./errors";
import { noteFailure } from "./request-scope";

const apiErrorSchema = z.object({ error: z.object({ code: z.string() }) });

/**
 * Checks that a reply has the expected shape. Logs where a problem was found, but not the reply itself.
 * Wikidata can report an error inside an otherwise successful reply, so that is checked too.
 * A successful reply that cannot be used is a failure of that source, so it is recorded for the answer.
 */
export function parseReply<T>(provider: string, schema: z.ZodType<T>, data: unknown, operation = "reading the reply"): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  try {
    return rejectReply(provider, result.error.issues, data);
  } catch (error) {
    if (error instanceof ProviderError) noteFailure({ provider, operation, failure: error.kind, message: error.message });
    throw error;
  }
}

function rejectReply(provider: string, issues: z.core.$ZodIssue[], data: unknown): never {
  const apiError = apiErrorSchema.safeParse(data);
  if (apiError.success) {
    const { code } = apiError.data.error;
    console.error(JSON.stringify({ provider, api_error: code.slice(0, 80) }));
    if (code === "ratelimited") {
      throw new ProviderError(provider, "rate_limited", `${provider} is limiting requests. Try again later.`);
    }
    throw new ProviderError(provider, "unavailable", `${provider} could not complete the request. Try again later.`);
  }

  const places = issues.slice(0, 3).map((issue) => `${issue.path.join(".")}: ${issue.code}`);
  console.error(JSON.stringify({ provider, unexpected_format: places }));
  throw new ProviderError(provider, "invalid_response", `${provider} returned data in an unexpected format.`);
}
