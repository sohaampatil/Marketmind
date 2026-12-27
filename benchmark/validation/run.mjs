/**
 * Asks the staging validation set (questions.mjs) and records every answer.
 *   node benchmark/validation/run.mjs            all 37 questions, each asked twice (first, then repeat)
 *   node benchmark/validation/run.mjs rivals-    only questions whose id starts with "rivals-" (several: rivals-,market-)
 *   node benchmark/validation/run.mjs --rescore <run folder name>   recount a finished run from its saved answers
 * Writes benchmark/validation/runs/<time>/results.json, results.csv and raw/<id>-<pass>.json,
 * then compares overlapping questions with the 65-question benchmark run on the same staging version.
 * Read-only: it only asks questions. It never deploys anything.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { call, csvRow, CSV_COLUMNS, summarise, URL_ } from "./lib.mjs";
import { VALIDATION_QUESTIONS } from "./questions.mjs";

const rescore = process.argv[2] === "--rescore" ? process.argv[3] : null;
const prefix = rescore ? "" : (process.argv[2] ?? "");
const prefixes = prefix.split(",");
const questions = VALIDATION_QUESTIONS.filter(({ id }) => prefixes.some((start) => id.startsWith(start)));
if (questions.length === 0) throw new Error(`No question id starts with "${prefix}".`);
/** Public sources limit how often they can be asked, so questions are spread out. */
const PAUSE_MS = 5_000;
const REPEAT_AFTER_MS = 2_000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const stamp = rescore ?? new Date().toISOString().replace(/[:.]/g, "-");
const folder = new URL(`./runs/${stamp}/`, import.meta.url);
mkdirSync(new URL("raw/", folder), { recursive: true });
if (!rescore) console.log(`Asking ${questions.length} questions at ${URL_}, each twice. Results: benchmark/validation/runs/${stamp}/`);

const records = [];
for (const question of questions) {
  for (const pass of ["first", "repeat"]) {
    const saved = new URL(`raw/${question.id}-${pass}.json`, folder);
    if (rescore && !existsSync(saved)) continue;
    const reply = rescore ? JSON.parse(readFileSync(saved, "utf8")).reply : await call(question.tool, question.args);
    if (!rescore) writeFileSync(saved, JSON.stringify({ question, reply }, null, 1));
    const record = summarise(question, pass, reply);
    records.push(record);
    console.log(`${record.id.padEnd(26)} ${pass.padEnd(6)} ${String(record.ms).padStart(6)} ms  ${String(record.state).padEnd(16)} ${record.flags.join(",")}`);
    if (!rescore) await wait(pass === "first" ? REPEAT_AFTER_MS : PAUSE_MS);
  }
}

// The same question asked twice in a row should give the same list.
for (const first of records.filter(({ pass }) => pass === "first")) {
  const repeat = records.find(({ id, pass }) => id === first.id && pass === "repeat");
  if (first.list && repeat?.list && JSON.stringify(first.list) !== JSON.stringify(repeat.list)) repeat.flags.push("repeat_list_differs");
}

// Overlapping questions against the benchmark run on the same staging version (final-pass run 2).
const benchmark = JSON.parse(readFileSync(new URL("../investigation/final-pass-results-staging-2.json", import.meta.url), "utf8"));
const benchmarkRows = Array.isArray(benchmark) ? benchmark : benchmark.results;
const overlap = questions.filter(({ overlap }) => overlap).map((question) => {
  const mine = records.find(({ id, pass }) => id === question.id && pass === "first");
  const theirs = benchmarkRows.find(({ question: text }) => text === question.overlap);
  const mineList = mine.list?.map((name) => name.replace(/ \[.*\]$/, "")).join(", ") ?? null;
  return {
    id: question.id,
    benchmark_question: question.overlap,
    benchmark_state: theirs?.completeness ?? null,
    benchmark_detail: theirs?.detail ?? null,
    state: mine.state,
    list: mineList,
    same_list: mineList !== null && theirs ? mineList === theirs.detail : null,
  };
});

const firsts = records.filter(({ pass }) => pass === "first");
const repeats = records.filter(({ pass }) => pass === "repeat");
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
};
const timing = (rows) => ({ median_ms: percentile(rows.map(({ ms }) => ms), 0.5), p95_ms: percentile(rows.map(({ ms }) => ms), 0.95), max_ms: Math.max(...rows.map(({ ms }) => ms)) });
const count = (rows, key) => rows.reduce((totals, row) => ((totals[row[key] ?? "none"] = (totals[row[key] ?? "none"] ?? 0) + 1), totals), {});
const summary = {
  run_at: new Date().toISOString(),
  url: URL_,
  ...(rescore ? { rescored_from_saved_answers: true } : {}),
  questions: questions.length,
  first: { ...timing(firsts), states: count(firsts, "state"), errors: firsts.filter(({ is_error }) => is_error).length },
  repeat: { ...timing(repeats), states: count(repeats, "state"), errors: repeats.filter(({ is_error }) => is_error).length },
  flags: records.flatMap(({ id, pass, flags }) => flags.map((flag) => `${id} ${pass}: ${flag}`)),
  failed_operations: records.flatMap(({ id, pass, failed }) => failed.map((item) => `${id} ${pass}: ${item}`)),
  recovered_operations: records.flatMap(({ id, pass, recovered }) => recovered.map((item) => `${id} ${pass}: ${item}`)),
  overlap_with_benchmark: overlap,
};
writeFileSync(new URL("results.json", folder), JSON.stringify({ summary, records }, null, 1));
writeFileSync(new URL("results.csv", folder), [CSV_COLUMNS.join(","), ...records.map(csvRow)].join("\n") + "\n");
console.log(JSON.stringify(summary, null, 1));
