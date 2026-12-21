/**
 * Compares two runs of the 65-question benchmark, question by question.
 *   node benchmark/validation/compare-benchmark.mjs <before.json> <after.json> [output.json]
 * Prints and saves: outcome, first-three competitors, completeness label and time, for each question that changed,
 * and the totals of both runs side by side. Nothing is judged here that the benchmark's own grader did not judge.
 */
import { readFileSync, writeFileSync } from "node:fs";

const [beforeFile, afterFile, outFile] = process.argv.slice(2);
if (!beforeFile || !afterFile) throw new Error("Usage: compare-benchmark.mjs <before.json> <after.json> [output.json]");
const before = JSON.parse(readFileSync(beforeFile, "utf8"));
const after = JSON.parse(readFileSync(afterFile, "utf8"));

const pick = (summary) => ({
  correct_wrong_not_answered: `${summary.total.correct} / ${summary.total.wrong} / ${summary.total.not_answered}`,
  factual_claims_with_source_and_evidence: `${summary.factual_claims_with_source_and_evidence} of ${summary.factual_claims}`,
  figures_found_in_evidence_and_with_period: `${summary.figures_found_in_their_evidence} / ${summary.figures_with_a_period} of ${summary.claims_with_a_figure}`,
  expected_competitors_in_first_three: `${summary.first_three_competitors.expected} of ${summary.first_three_competitors.listed}`,
  completeness: summary.completeness,
  median_ms: summary.median_ms,
  slowest_ms: summary.slowest_ms,
});
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

const changes = [];
after.results.forEach((now, index) => {
  const was = before.results.find(({ question }) => question === now.question) ?? before.results[index];
  const changed = ["outcome", "detail", "completeness"].filter((key) => JSON.stringify(was?.[key]) !== JSON.stringify(now[key]));
  if (changed.length > 0) {
    changes.push({
      category: now.category,
      question: now.question,
      changed,
      before: { outcome: was?.outcome, detail: was?.detail, completeness: was?.completeness, ms: was?.ms },
      after: { outcome: now.outcome, detail: now.detail, completeness: now.completeness, ms: now.ms },
    });
  }
});

const report = {
  before: { file: beforeFile, run_at: before.summary.run_at, ...pick(before.summary), p95_ms: percentile(before.results.map(({ ms }) => ms), 95) },
  after: { file: afterFile, run_at: after.summary.run_at, ...pick(after.summary), p95_ms: percentile(after.results.map(({ ms }) => ms), 95) },
  questions_changed: changes.length,
  changes,
};
console.log(JSON.stringify(report, null, 2));
if (outFile) writeFileSync(outFile, JSON.stringify(report, null, 2));
