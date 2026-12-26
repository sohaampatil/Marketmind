// Types for lib.mjs, so that the TypeScript tests can check how they call it. Only what the tests use is declared.

export interface TransportCause {
  code: string;
  detail: string;
  retryable: boolean;
}

export interface CallReply {
  started_at: string;
  ms: number;
  http: number | null;
  transport_error: string | null;
  transport_cause?: TransportCause;
  attempts: number;
  earlier_failures?: { attempt: number; after_ms: number; code: string; detail: string }[];
  result: Record<string, unknown> | null;
}

export const STAGING_URL: string;
export const URL_: string;
export const MAX_ATTEMPTS: number;
export function transportCause(error: unknown): TransportCause;
export function retryDelay(attempt: number, random?: () => number): number;
export function call(
  tool: string,
  args: Record<string, unknown>,
  options?: { fetchImpl?: (input: string, init: RequestInit) => Promise<Response>; sleep?: (ms: number) => Promise<void> },
): Promise<CallReply>;
