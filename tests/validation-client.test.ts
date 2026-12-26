import { beforeAll, describe, expect, it, vi } from "vitest";

// Mocked: the validation client (benchmark/validation/lib.mjs) with a fake fetch and no waiting. Defect 7: four calls
// on 2026-12-21 failed with "fetch failed" 81 to 141 ms after the start, and the next try worked each time.
let lib: typeof import("../benchmark/validation/lib.mjs");
beforeAll(async () => {
  // Not the staging address, so no token is needed or read.
  vi.stubEnv("MARKETMIND_URL", "https://localhost.invalid/mcp");
  lib = await import("../benchmark/validation/lib.mjs");
});

/** What Node's fetch throws when a connection fails: a TypeError whose cause carries the code. */
const fetchFailed = (code: string, message = "getaddrinfo failed") => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(message), { code }) });
const reply = (result: unknown) => new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result })}\n\n`, { status: 200 });

describe("validation client: connection failures (defect 7)", () => {
  it("reads the cause code that Node hides behind 'fetch failed', and says which failures are worth another try", () => {
    expect(lib.transportCause(fetchFailed("ENOTFOUND"))).toMatchObject({ code: "ENOTFOUND", retryable: true });
    expect(lib.transportCause(fetchFailed("ECONNRESET", "socket hang up")).detail).toContain("socket hang up");
    // Several addresses tried in turn (Happy Eyeballs): the codes are inside an AggregateError.
    const aggregate = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new AggregateError([Object.assign(new Error("a"), { code: "ECONNREFUSED" })]), { code: undefined }) });
    expect(lib.transportCause(aggregate)).toMatchObject({ code: "ECONNREFUSED", retryable: true });
    // A timeout is not tried again: the server may still be working on the question.
    expect(lib.transportCause(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }))).toMatchObject({ code: "timeout", retryable: false });
    expect(lib.transportCause(new Error("something else")).retryable).toBe(false);
  });

  it("tries again after a connection failure, and records the earlier failure with its code", async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(fetchFailed("EAI_AGAIN")).mockResolvedValueOnce(reply({ content: [{ type: "text", text: "ok" }] }));
    const sleep = vi.fn(async () => {});
    const answer = await lib.call("status", {}, { fetchImpl, sleep });
    expect(answer.transport_error).toBeNull();
    expect(answer.result).toMatchObject({ content: [{ text: "ok" }] });
    expect(answer.attempts).toBe(2);
    expect(answer.earlier_failures).toEqual([expect.objectContaining({ attempt: 1, code: "EAI_AGAIN" })]);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("stops after 3 tries in all, and reports the code, so a server that is down is not hammered", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(fetchFailed("ECONNREFUSED", "connect ECONNREFUSED"));
    const sleep = vi.fn(async () => {});
    const answer = await lib.call("status", {}, { fetchImpl, sleep });
    expect(fetchImpl).toHaveBeenCalledTimes(lib.MAX_ATTEMPTS);
    expect(sleep).toHaveBeenCalledTimes(lib.MAX_ATTEMPTS - 1);
    expect(answer.result).toBeNull();
    expect(answer.transport_error).toBe("fetch failed (ECONNREFUSED, after 3 tries)");
    expect(answer.earlier_failures).toHaveLength(2);
  });

  it("does not try again after a timeout or an HTTP error", async () => {
    const timedOut = vi.fn().mockRejectedValue(Object.assign(new Error("aborted"), { name: "TimeoutError" }));
    expect((await lib.call("status", {}, { fetchImpl: timedOut, sleep: async () => {} })).transport_error).toBe("aborted (timeout)");
    expect(timedOut).toHaveBeenCalledTimes(1);
    const refused = vi.fn().mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const answer = await lib.call("status", {}, { fetchImpl: refused, sleep: async () => {} });
    expect(refused).toHaveBeenCalledTimes(1);
    expect(answer).toMatchObject({ http: 401, attempts: 1 });
  });

  it("waits about 1 s, then 2 s, with some randomness", () => {
    expect(lib.retryDelay(1, () => 0)).toBe(1000);
    expect(lib.retryDelay(1, () => 1)).toBe(1500);
    expect(lib.retryDelay(2, () => 0)).toBe(2000);
  });
});
