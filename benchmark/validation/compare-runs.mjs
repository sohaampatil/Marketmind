/**
 * Compares two validation runs question by question. Each run is one or more run folders, oldest first; a question
 * asked again in a later folder replaces the earlier attempt.
 *   node benchmark/validation/compare-runs.mjs <before folders, comma-separated> <after folders> [output.json]
 * Folder names as in benchmark/validation/runs/.
 */
import { readFileSync, writeFileSync } from "node:fs";

const [beforeArg, afterArg, outFile] = process.argv.slice(2);
if (!beforeArg || !afterArg) throw new Error("Usage: compare-runs.mjs <before folders> <after folders> [output.json]");

function load(folders) {
  const byKey = new Map();
  for (const folder of folders.split(",")) {
    const { records } = JSON.parse(readFileSync(new URL(`./runs/${folder}/results.json`, import.meta.url), "utf8"));
    for (const record of records) {
      // A question is in a later folder only because it was asked again (the first attempt failed on this computer,
      // or was held up by its standby), so the later attempt replaces the earlier one.
      byKey.set(`${record.id}|${record.pass}`, record);
    }
  }
  return byKey;
}
const before = load(beforeArg);
const after = load(afterArg);

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? null : sorted[Math.floor((sorted.length - 1) / 2)];
};
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
function totals(records, pass) {
  const chosen = [...records.values()].filter((record) => record.pass === pass);
  const states = {};
  for (const { state } of chosen) states[state ?? "none"] = (states[state ?? "none"] ?? 0) + 1;
  const times = chosen.map(({ ms }) => ms);
  return {
    questions: chosen.length,
    no_answer_from_staging: chosen.filter(({ http }) => http === null).length,
    error_replies: chosen.filter(({ is_error }) => is_error).length,
    states,
    median_ms: median(times),
    p95_ms: percentile(times, 95),
    max_ms: Math.max(...times),
    citations: chosen.reduce((sum, { citation_count }) => sum + (citation_count ?? 0), 0),
    claims: chosen.reduce((sum, { claims }) => sum + (claims ?? 0), 0),
    claims_with_source: chosen.reduce((sum, { claims_with_source }) => sum + (claims_with_source ?? 0), 0),
    left_out_entries: chosen.reduce((sum, { left_out }) => sum + (Array.isArray(left_out) ? left_out.length : (left_out ?? 0)), 0),
    flags: chosen.flatMap(({ id, flags }) => (flags ?? []).map((flag) => `${id}: ${flag}`)),
  };
}

const lists = [];
for (const [key, now] of after) {
  if (!key.endsWith("|first") || !now.list) continue;
  const was = before.get(key);
  const strip = (name) => name.replace(/ \[[a-z_]+\]$/, "");
  const beforeNames = (was?.list ?? []).map(strip);
  const afterNames = now.list.map(strip);
  lists.push({
    id: now.id,
    state: { before: was?.state ?? null, after: now.state },
    same_entries: JSON.stringify([...beforeNames].sort()) === JSON.stringify([...afterNames].sort()),
    same_order: JSON.stringify(beforeNames) === JSON.stringify(afterNames),
    added: afterNames.filter((name) => !beforeNames.includes(name)),
    removed: beforeNames.filter((name) => !afterNames.includes(name)),
    marked: now.list.filter((name) => / \[[a-z_]+\]$/.test(name)),
  });
}
const states = [];
for (const [key, now] of after) {
  const was = before.get(key);
  if (key.endsWith("|first") && was && was.state !== now.state) states.push({ id: now.id, before: was.state, after: now.state });
}

const report = {
  before: { folders: beforeArg, first: totals(before, "first"), repeat: totals(before, "repeat") },
  after: { folders: afterArg, first: totals(after, "first"), repeat: totals(after, "repeat") },
  state_changes_first_ask: states,
  lists_first_ask: lists,
};
console.log(JSON.stringify(report, null, 2));
if (outFile) writeFileSync(outFile, JSON.stringify(report, null, 2));
