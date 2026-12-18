/** Writes MARKETMIND_PERFORMANCE_REPORT.md from performance-before.json and performance-after.json. Every number comes from those files. */
import { readFileSync, writeFileSync } from "node:fs";

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const before = load("./performance-before.json");
const after = load("./performance-after.json");
const row = (cells) => `| ${cells.join(" | ")} |`;
const table = (head, rows) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const pct = (value) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);
const change = (a, b) => (a && b !== null ? `${b > a ? "+" : ""}${Math.round(((b - a) / a) * 100)}%` : "n/a");
const line = (label, a, b, format = (value) => value) => [label, format(a), format(b), change(a, b)];
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const plainMs = (ms) => `${ms} ms`;
const accuracy = ({ accuracy: { correct, questions } }) => `${correct} of ${questions}`;

const page = `# MarketMind performance report

This file is written by \`node benchmark/write-performance.mjs\` from two measured runs. Both put the same ${before.accuracy.questions} questions to the staging server on Cloudflare's free plan, each starting with a freshly deployed server, while Cloudflare's own log recorded every request.

- **Before:** ${before.run_at.slice(0, 16).replace("T", " ")} UTC, the version with brand fixes and request counters only.
- **After:** ${after.run_at.slice(0, 16).replace("T", " ")} UTC, with the changes listed below.

Outside sources answer at different speeds from one hour to the next, so waiting times vary between runs even without any change. Processing time is measured by Cloudflare and is what the free plan's limit of 10 ms applies to.

## Accuracy and evidence

${table(
  ["Measure", "Before", "After", "Change"],
  [
    ["Correct answers", accuracy(before), accuracy(after), after.accuracy.correct === before.accuracy.correct ? "same" : `${after.accuracy.correct - before.accuracy.correct}`],
    ["Wrong answers", before.accuracy.wrong, after.accuracy.wrong, after.accuracy.wrong === before.accuracy.wrong ? "same" : `${after.accuracy.wrong - before.accuracy.wrong}`],
    ["Not answered", before.accuracy.not_answered, after.accuracy.not_answered, after.accuracy.not_answered === before.accuracy.not_answered ? "same" : `${after.accuracy.not_answered - before.accuracy.not_answered}`],
    ["Factual claims returned", before.citations.factual_claims, after.citations.factual_claims, change(before.citations.factual_claims, after.citations.factual_claims)],
    ["Citation coverage: claims with a source and quoted evidence", pct(before.citations.coverage), pct(after.citations.coverage), ""],
    ["Citation precision: figures found in their own evidence", pct(before.citations.precision), pct(after.citations.precision), ""],
    ["Unsupported claims", before.citations.unsupported_claims, after.citations.unsupported_claims, ""],
    ["Figures with a reporting period", before.citations.figures_with_a_period, after.citations.figures_with_a_period, ""],
  ],
)}

## Speed

${table(
  ["Measure", "Before", "After", "Change"],
  [
    line("Processing time per request, mean", before.cloudflare.processing_ms.mean, after.cloudflare.processing_ms.mean, plainMs),
    line("Processing time per request, median", before.cloudflare.processing_ms.median, after.cloudflare.processing_ms.median, plainMs),
    line("Processing time per request, 95th percentile", before.cloudflare.processing_ms.p95, after.cloudflare.processing_ms.p95, plainMs),
    line("Processing time per request, highest", before.cloudflare.processing_ms.max, after.cloudflare.processing_ms.max, plainMs),
    line("Replies cut off by Cloudflare", before.cloudflare.cut_off, after.cloudflare.cut_off),
    line("Time to answer a question, mean", before.time_per_question_ms.mean, after.time_per_question_ms.mean, seconds),
    line("Time to answer a question, median", before.time_per_question_ms.median, after.time_per_question_ms.median, seconds),
    line("Time to answer a question, 95th percentile", before.time_per_question_ms.p95, after.time_per_question_ms.p95, seconds),
  ],
)}

## Requests and memory

${table(
  ["Measure", "Before", "After", "Change"],
  [
    line("Outside requests per question, mean", before.requests.per_tool_call.mean, after.requests.per_tool_call.mean),
    line("Outside requests per question, 95th percentile", before.requests.per_tool_call.p95, after.requests.per_tool_call.p95),
    line("Outside requests in total", before.requests.total, after.requests.total),
    line("Data downloaded per question", before.requests.kilobytes_per_tool_call, after.requests.kilobytes_per_tool_call, (kb) => `${kb} KB`),
    ["Memory reuse: lookups answered from memory", pct(before.cache.hit_rate), pct(after.cache.hit_rate), ""],
  ],
)}

${table(
  ["Source", "Requests before", "Requests after"],
  [...new Set([...Object.keys(before.requests.by_host), ...Object.keys(after.requests.by_host)])].map((host) => [host, before.requests.by_host[host] ?? 0, after.requests.by_host[host] ?? 0]),
)}

${readFileSync(new URL("./performance-notes.md", import.meta.url), "utf8").trim()}
`;
writeFileSync(new URL("../MARKETMIND_PERFORMANCE_REPORT.md", import.meta.url), page);
console.log("Performance report written.");
