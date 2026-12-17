import { readSetting } from "../data-sources/registry";

const encoder = new TextEncoder();

/** Compares two texts without giving away, through timing, how much of a guess was right. */
async function isSame(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all(
    [a, b].map(async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)))),
  );
  return first!.reduce((difference, byte, index) => difference | (byte ^ second![index]!), 0) === 0;
}

interface Limiter {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
}

/**
 * Returns a refusal, or null if the request may go ahead. The server is open unless MARKETMIND_ACCESS_TOKEN is set,
 * because it only reads public data. The limit on requests always applies where Cloudflare provides it.
 */
export async function refuse(request: Request, limiter: Limiter | undefined): Promise<Response | null> {
  const token = readSetting("MARKETMIND_ACCESS_TOKEN");
  if (token) {
    const given = /^Bearer (.+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1] ?? "";
    if (!(await isSame(given, token))) {
      return new Response("An access token is required.\n", { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
    }
  }
  if (limiter) {
    const { success } = await limiter.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
    if (!success) return new Response("Too many requests. Try again in a minute.\n", { status: 429, headers: { "Retry-After": "60" } });
  }
  return null;
}
