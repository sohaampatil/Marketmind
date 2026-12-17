export type ProviderErrorKind =
  | "timeout"
  | "rate_limited"
  | "not_found"
  | "unavailable"
  | "invalid_response"
  | "too_large";

/** A failure from an outside data source, with a message that is safe to show users. */
export class ProviderError extends Error {
  constructor(
    readonly provider: string,
    readonly kind: ProviderErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/** The request itself needs correcting. The message is safe to show users. */
export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

/** Never reveals details of unexpected errors, because they could contain internal information. */
export function toSafeMessage(error: unknown): string {
  return error instanceof ProviderError || error instanceof InputError
    ? error.message
    : "An unexpected internal error occurred. No data was returned.";
}
