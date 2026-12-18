/**
 * Works out speed and quality measures from one benchmark run and Cloudflare's log of the same run.
 *   npx wrangler tail marketmind-mcp-staging --format json > tail.json     (while the benchmark runs)
 *   node benchmark/performance.mjs <results.json> <tail.json> <label>      saves performance-<label>.json
 * Processing time comes from Cloudflare, so it is what the free plan's limit is measured against.
 */
import { readFileSync, writeFileSync } from "node:fs";

const [resultsFile, tailFile, label = "latest"] = process.argv.slice(2);
const run = JSON.parse(readFileSync(resultsFile, "utf8"));
const raw = readFileSync(tailFile, "utf8").trim();
// The log is a list of indented JSON objects, one after another.
const events = raw ? JSON.parse(`[${raw.replace(/\n}\s*\n{/g, "\n},\n{")}]`) : [];

const sorted = (values) => [...values].sort((a, b) => a - b);
const percentile = (values, share) => {
  const list = sorted(values);
  return list.length ? list[Math.min(list.length - 1, Math.ceil(share * list.length) - 1)] : null;
};
const mean = (values) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null);
const spread = (values) => ({ mean: mean(values), median: percentile(values, 0.5), p95: percentile(values, 0.95), max: sorted(values).at(-1) ?? null });

const calls = events
  .filter(({ event }) => event?.request?.method === "POST")
  .map(({ cpuTime, wallTime, outcome, logs }) => {
    const line = logs.map(({ message }) => message.join(" ")).find((text) => text.startsWith('{"tool"'));
    return { cpuTime, wallTime, outcome, ...(line ? JSON.parse(line) : {}) };
  });
const tools = calls.filter(({ tool }) => tool);
const sum = (key) => tools.reduce((total, call) => total + (call[key] ?? 0), 0);
const hosts = {};
for (const call of tools) for (const [host, count] of Object.entries(call.hosts ?? {})) hosts[host] = (hosts[host] ?? 0) + count;

const { summary, results } = run;
const answered = results.filter(({ outcome }) => outcome !== "not_answered").length;
const report = {
  label,
  run_at: summary.run_at,
  accuracy: {
    questions: summary.total.questions,
    correct: summary.total.correct,
    wrong: summary.total.wrong,
    not_answered: summary.total.not_answered,
    answered,
  },
  citations: {
    factual_claims: summary.factual_claims,
    // Coverage: every factual claim names a source and quotes its evidence.
    coverage: summary.factual_claims ? summary.factual_claims_with_source_and_evidence / summary.factual_claims : null,
    // Precision: every figure can be found in the evidence it cites.
    precision: summary.claims_with_a_figure ? summary.figures_found_in_their_evidence / summary.claims_with_a_figure : null,
    unsupported_claims: summary.factual_claims - summary.factual_claims_with_source_and_evidence,
    figures_with_a_period: `${summary.figures_with_a_period} of ${summary.claims_with_a_figure}`,
  },
  time_per_question_ms: spread(results.map(({ ms }) => ms).filter((ms) => typeof ms === "number")),
  cloudflare: {
    tool_calls: calls.length,
    cut_off: calls.filter(({ outcome }) => outcome === "exceededCpu").length,
    processing_ms: spread(calls.map(({ cpuTime }) => cpuTime)),
    wall_ms: spread(calls.map(({ wallTime }) => wallTime)),
  },
  requests: {
    per_tool_call: spread(tools.map(({ requests }) => requests ?? 0)),
    total: sum("requests"),
    by_host: hosts,
    kilobytes_per_tool_call: tools.length ? Math.round(sum("bytes") / tools.length / 1024) : null,
  },
  cache: {
    hits: sum("cache_hits"),
    misses: sum("cache_misses"),
    hit_rate: sum("cache_hits") + sum("cache_misses") ? sum("cache_hits") / (sum("cache_hits") + sum("cache_misses")) : null,
  },
};
writeFileSync(new URL(`./performance-${label}.json`, import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
