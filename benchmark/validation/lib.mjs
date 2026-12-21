/**
 * Shared by run.mjs and ask.mjs: calls the staging server and turns each answer into one record.
 * The access token is read from MARKETMIND_STAGING_TOKEN, or from the git-ignored .dev.vars.staging file.
 * It is sent only to the staging address and is never printed or written to a file.
 */
import { existsSync, readFileSync } from "node:fs";

export const STAGING_URL = "https://marketmind-mcp-staging.marketmind-mcp.workers.dev/mcp";
export const URL_ = process.env.MARKETMIND_URL ?? STAGING_URL;

function token() {
  if (process.env.MARKETMIND_STAGING_TOKEN) return process.env.MARKETMIND_STAGING_TOKEN;
  const file = new URL("../../.dev.vars.staging", import.meta.url);
  if (!existsSync(file)) throw new Error("No access token: set MARKETMIND_STAGING_TOKEN or create .dev.vars.staging.");
  const found = readFileSync(file, "utf8").match(/TOKEN=(\S+)/);
  if (!found) throw new Error(".dev.vars.staging has no TOKEN= line.");
  return found[1];
}

/** One MCP tool call. Never throws for an answer; a failed call is returned with its error text. */
export async function call(tool, args) {
  const startedAt = new Date();
  const started = performance.now();
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" };
  if (new URL(URL_).host === new URL(STAGING_URL).host) headers.Authorization = `Bearer ${token()}`;
  try {
    const response = await fetch(URL_, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
      signal: AbortSignal.timeout(120_000),
    });
    const text = await response.text();
    const ms = Math.round(performance.now() - started);
    const line = text.split("\n").filter((part) => part.startsWith("data:")).pop();
    let body;
    try {
      body = JSON.parse(line ? line.slice(5) : text);
    } catch {
      return { started_at: startedAt.toISOString(), ms, http: response.status, transport_error: text.slice(0, 300), result: null };
    }
    return { started_at: startedAt.toISOString(), ms, http: response.status, transport_error: body.error?.message ?? null, result: body.result ?? null };
  } catch (error) {
    return { started_at: startedAt.toISOString(), ms: Math.round(performance.now() - started), http: null, transport_error: String(error?.message ?? error), result: null };
  }
}

const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Every cited source in an answer, wherever it sits: objects with source_name/source_url or source/url. */
function citations(data) {
  const found = [];
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== "object") return;
    // Source snapshots and change-history entries are fingerprints of data combined from many pages, not citations.
    if ("fingerprint" in value || ("before" in value && "after" in value)) return;
    if (typeof value.source_name === "string" || (typeof value.source === "string" && "url" in value) || (typeof value.name === "string" && "url" in value && "attribution" in value)) {
      found.push({ name: value.source_name ?? value.source ?? value.name, url: value.source_url ?? value.url ?? null, retrieved_at: value.retrieved_at ?? null });
    }
    Object.values(value).forEach(walk);
  };
  walk(data);
  return found;
}

/** The ranked list an answer gives, if any: competitors, or companies in a market. */
function listOf(data) {
  if (!data) return null;
  if (Array.isArray(data.potential_competitors)) return data.potential_competitors.map((item) => ({ name: item.name, id: item.wikidata_id ?? null, role: item.ownership?.role ?? null, description: item.description ?? null }));
  // analyse_market: the companies Wikidata lists for the industry and country, most widely known first.
  if (Array.isArray(data.industry_context?.companies)) {
    return data.industry_context.companies.map((item) => ({ name: item.name, id: item.source?.source_url?.match(/Q\d+$/)?.[0] ?? null, role: null, description: item.description ?? null }));
  }
  return null;
}

/** One flat record per answer. `flags` are rule-based warnings for a person to check, not verdicts. */
export function summarise(question, pass, reply) {
  const result = reply.result;
  const data = result?.structuredContent ?? null;
  const text = result?.content?.[0]?.text ?? "";
  const ec = data?.evidence_completeness;
  const isError = Boolean(result?.isError) || Boolean(reply.transport_error);
  const cites = citations(data);
  const list = listOf(data);
  const claims = Array.isArray(data?.claims) ? data.claims : Array.isArray(data?.results) && data.results[0]?.verification ? data.results : [];
  const flags = [];
  if (isError) flags.push("error");
  if (!isError && cites.length === 0) flags.push("no_citations");
  if (cites.some(({ url }) => !url)) flags.push("citation_without_url");
  // research_question gives each claim a source; verify_claims gives the sources under evidence.
  const hasSource = (claim) => Boolean(claim.source?.url || claim.sources?.length || claim.evidence?.some?.((item) => item.source?.url));
  if (claims.some((claim) => !["NOT_AVAILABLE", "UNVERIFIED"].includes(claim.verification) && !hasSource(claim))) flags.push("claim_without_source");
  if (list) {
    const ids = list.map(({ id }) => id).filter(Boolean);
    const names = list.map(({ name }) => plain(name));
    if (new Set(ids).size !== ids.length || new Set(names).size !== names.length) flags.push("duplicate_entity");
    // A minority stake ("minority_stake") or shares that disagree ("ownership_unclear") are not the company's own group.
    if (list.some(({ role }) => role && !["independent_company", "minority_stake", "ownership_unclear"].includes(role))) flags.push("same_group_listed");
    const leftOut = new Set((data.left_out ?? []).map(({ name }) => plain(name)));
    if (names.some((name) => leftOut.has(name))) flags.push("listed_and_left_out");
    if ((data.left_out ?? []).some(({ reason }) => !reason || reason.trim().length < 10)) flags.push("left_out_without_reason");
    if (list.some(({ description }) => /\b(airport|list of|wikimedia|disambiguation|human|person|city|country)\b/i.test(description ?? ""))) flags.push("check_non_company");
  }
  if ((ec?.stale_operations ?? []).length > 0) flags.push("stale_copy_used");
  if ((ec?.failed_operations ?? []).length > 0) flags.push("source_failed");
  return {
    id: question.id,
    category: question.category,
    pass,
    tool: question.tool,
    query: question.args,
    country: question.country ?? null,
    industry: question.industry ?? null,
    started_at: reply.started_at,
    ms: reply.ms,
    http: reply.http,
    is_error: isError,
    error: reply.transport_error ?? (result?.isError ? text.slice(0, 400) : null),
    state: ec?.state ?? (text.match(/completeness: (\w+)/)?.[1] ?? null),
    status: data?.status ?? null,
    failed: (ec?.failed_operations ?? []).map((item) => `${item.provider}: ${item.operation} (${item.failure ?? item.reason ?? ""})`),
    recovered: (ec?.recovered_operations ?? []).map((item) => `${item.provider}: ${item.operation} -> ${item.recovered_by}`),
    stale: (ec?.stale_operations ?? []).map((item) => `${item.provider}: ${item.operation} (fetched ${item.fetched_at})`),
    freshness: (ec?.data_freshness ?? []).map((item) => `${item.provider}: ${item.state}`),
    sources: [...new Set(cites.map(({ name }) => name))],
    citation_count: cites.length,
    citation_urls: [...new Set(cites.map(({ url }) => url).filter(Boolean))].length,
    claims: claims.length,
    claims_with_source: claims.filter(hasSource).length,
    list: list?.map(({ name, role }) => (role && role !== "independent_company" ? `${name} [${role}]` : name)) ?? null,
    list_ids: list?.map(({ id }) => id) ?? null,
    left_out: (data?.left_out ?? []).map(({ name, reason }) => `${name}: ${String(reason ?? "").slice(0, 120)}`),
    change: data?.changes_since_previous_answer?.verdict ?? null,
    flags,
  };
}

const cell = (value) => {
  const text = Array.isArray(value) ? value.join("; ") : value && typeof value === "object" ? JSON.stringify(value) : String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const CSV_COLUMNS = ["id", "category", "pass", "tool", "query", "started_at", "ms", "state", "status", "is_error", "error", "failed", "recovered", "stale", "sources", "citation_count", "claims", "claims_with_source", "list", "change", "flags"];
export const csvRow = (record) => CSV_COLUMNS.map((column) => cell(record[column])).join(",");
