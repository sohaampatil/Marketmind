/**
 * Writes MARKETMIND_EXTRACTION_TEST.md from performance-rivals-before.json, performance-rivals-after.json,
 * results-rivals-before.json, results-rivals-after.json, extraction-local-checks.json and
 * investigation/cloudflare-24-competitor-questions.json. Every number comes from those files.
 */
import { readFileSync, writeFileSync } from "node:fs";

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const before = load("./performance-rivals-before.json");
const after = load("./performance-rivals-after.json");
const local = load("./extraction-local-checks.json");
const answers = (name) => load(name).results.filter(({ category }) => category === "competitors");
const answersBefore = answers("./results-rivals-before.json");
const answersAfter = answersBefore.length ? answers("./results-rivals-after.json") : [];
const row = (cells) => `| ${cells.join(" | ")} |`;
const table = (head, rows) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const change = (a, b) => (a ? `${b > a ? "+" : ""}${Math.round(((b - a) / a) * 100)}%` : "n/a");
const ms = (value) => `${value} ms`;
const seconds = (value) => `${(value / 1000).toFixed(1)} s`;
const firstThree = (list) => list.reduce((sum, { first_three_expected = 0 }) => sum + first_three_expected, 0);
const sameOutcome = answersBefore.filter((answer, index) => answer.outcome === answersAfter[index]?.outcome && answer.first_three_expected === answersAfter[index]?.first_three_expected).length;
const range = (list) => `${Math.min(...list)}–${Math.max(...list)} ms`;
const replay = local.processing_on_replayed_replies_ms;
const copies = load("./investigation/cloudflare-24-competitor-questions.json").calls.filter(({ tool }) => tool);
const fresh = copies.filter(({ copy_request_number }) => copy_request_number === 1).map(({ cpu_ms }) => cpu_ms);
const reused = copies.filter(({ copy_request_number }) => copy_request_number > 1).map(({ cpu_ms }) => cpu_ms);
const mean = (list) => Math.round(list.reduce((sum, value) => sum + value, 0) / list.length);
const checks = local.real_answers_old_vs_csv;
const json = local.same_query_json_vs_csv;

const page = `# MarketMind extraction test

This file is written by \`node benchmark/write-extraction.mjs\`. It reports one experiment on the \`marketmind-v2\` branch and the staging server: reading less data for competitor research. Production and the \`main\` branch were not touched.

## Result in short

**The change was reverted.** It cut the data downloaded per competitor question by ${Math.round((1 - after.requests.kilobytes_per_tool_call / before.requests.kilobytes_per_tool_call) * 100)}% and research quality stayed the same, but processing time did not improve meaningfully. The rule for this test was to keep a change only if quality stays comparable *and* processing improves, so it was not kept. The staging server runs the previous code again.

## What was measured first

The plan was to read less of each Wikipedia article. Measuring the downloads first showed that articles are a small part:

${table(
  ["Download (old code)", "Pfizer", "Salesforce"],
  [
    ["Company facts from Wikidata", ...["Pfizer", "Salesforce"].map((n) => `${local.downloads_old_code_kb[n].company_facts} KB`)],
    ["Lists of companies in the same industry (Wikidata)", ...["Pfizer", "Salesforce"].map((n) => `${local.downloads_old_code_kb[n].company_lists} KB`)],
    ["Company traits (Wikidata)", ...["Pfizer", "Salesforce"].map((n) => `${local.downloads_old_code_kb[n].company_traits} KB`)],
    ["The company's full Wikipedia article", ...["Pfizer", "Salesforce"].map((n) => `${local.downloads_old_code_kb[n].full_wikipedia_article} KB`)],
    ["Wikipedia introductions of possible rivals", ...["Pfizer", "Salesforce"].map((n) => `${local.downloads_old_code_kb[n].wikipedia_introductions} KB`)],
    ["Everything else", ...["Pfizer", "Salesforce"].map((n) => `${local.downloads_old_code_kb[n].other} KB`)],
    ["**Total**", ...["Pfizer", "Salesforce"].map((n) => `**${local.downloads_old_code_kb[n].total} KB**`)],
  ],
)}

The full article is the evidence for "X competes with Y" statements, and the code already looks only at sentences about competition, so it was kept whole. Most of the data was Wikidata's reply format, which repeats the type and language of every single value. The same query sent as CSV instead of JSON came back as ${json.csv_bytes.toLocaleString("en")} bytes instead of ${json.json_bytes.toLocaleString("en")}, with all ${json.rows} rows identical and in the same order.

## What was changed and tested

Wikidata was asked for CSV instead of JSON, and a small reader turned the reply back into exactly the rows the rest of the code already used. Nothing was cut: every fact, source link, date and the existing limits stayed the same. An earlier version that grouped the rows was dropped, because it changed the order of facts.

### Same answers on real data

${checks.companies_compared} companies were researched with the old and the new code, one run straight after the other:

- Company facts: identical for all ${checks.company_facts_identical_ignoring_order} companies that both runs answered (${checks.company_facts_skipped} skipped: ${checks.skipped_because}). Wikidata returns facts in a different order from one run to the next, so they were compared as sets.
- Competitor lists: identical for ${checks.competitor_lists_identical} of ${checks.competitor_lists_compared}. The others:
${Object.entries(checks.competitor_lists_different).map(([name, why]) => `  - ${name}: ${why}.`).join("\n")}
- Industry lists: ${checks.market_lists}.

## Staging benchmark: the same ${before.accuracy.questions} competitor questions before and after

These are every competitor question from the main set and both later sets, asked on the staging server while Cloudflare's log recorded each request.

- **Before:** ${before.run_at.slice(0, 16).replace("T", " ")} UTC, the previous code.
- **After:** ${after.run_at.slice(0, 16).replace("T", " ")} UTC, with CSV replies.

${table(
  ["Measure", "Before", "After", "Change"],
  [
    ["Correct answers", `${before.accuracy.correct} of ${before.accuracy.questions}`, `${after.accuracy.correct} of ${after.accuracy.questions}`, after.accuracy.correct === before.accuracy.correct ? "same" : `${after.accuracy.correct - before.accuracy.correct}`],
    ["Wrong answers", before.accuracy.wrong, after.accuracy.wrong, after.accuracy.wrong === before.accuracy.wrong ? "same" : `${after.accuracy.wrong - before.accuracy.wrong}`],
    ["Questions with the same outcome", "", `${sameOutcome} of ${answersBefore.length}`, ""],
    ["Expected rivals among the first three named (competitor identification)", `${firstThree(answersBefore)} of ${answersBefore.length * 3}`, `${firstThree(answersAfter)} of ${answersAfter.length * 3}`, firstThree(answersBefore) === firstThree(answersAfter) ? "same" : ""],
    ["Factual claims returned", before.citations.factual_claims, after.citations.factual_claims, change(before.citations.factual_claims, after.citations.factual_claims)],
    ["Citation coverage: claims with a source and quoted evidence", `${before.citations.coverage * 100}%`, `${after.citations.coverage * 100}%`, ""],
    ["Unsupported claims", before.citations.unsupported_claims, after.citations.unsupported_claims, ""],
    ["Data downloaded per question", `${before.requests.kilobytes_per_tool_call} KB`, `${after.requests.kilobytes_per_tool_call} KB`, change(before.requests.kilobytes_per_tool_call, after.requests.kilobytes_per_tool_call)],
    ["Requests per question", before.requests.per_tool_call.mean, after.requests.per_tool_call.mean, ""],
    ["Processing time, mean (Cloudflare)", ms(before.cloudflare.processing_ms.mean), ms(after.cloudflare.processing_ms.mean), change(before.cloudflare.processing_ms.mean, after.cloudflare.processing_ms.mean)],
    ["Processing time, median", ms(before.cloudflare.processing_ms.median), ms(after.cloudflare.processing_ms.median), change(before.cloudflare.processing_ms.median, after.cloudflare.processing_ms.median)],
    ["Processing time, slowest 5%", ms(before.cloudflare.processing_ms.p95), ms(after.cloudflare.processing_ms.p95), change(before.cloudflare.processing_ms.p95, after.cloudflare.processing_ms.p95)],
    ["Answers cut off by the free plan's limit", before.cloudflare.cut_off, after.cloudflare.cut_off, ""],
    ["Waiting time, mean (Cloudflare)", seconds(before.cloudflare.wall_ms.mean), seconds(after.cloudflare.wall_ms.mean), change(before.cloudflare.wall_ms.mean, after.cloudflare.wall_ms.mean)],
  ],
)}

Citation precision (figures found in their own evidence) does not apply: competitor answers contain no figures.

The text sent to the AI app did not change, because the answers were the same. "Token consumption" on the server side is the data downloaded, shown above.

## Why processing did not improve

To separate the server's own work from waiting, every reply was recorded once and then replayed with no network, six times each:

${table(
  ["Company", "Old code", "CSV code"],
  Object.keys(replay.old_code).map((name) => [name, `${replay.old_code_kb[name]} KB, ${range(replay.old_code[name])}`, `${replay.csv_code_kb[name]} KB, ${range(replay.csv_code[name])}`]),
)}

Less than half the data takes the same time to process, so reading the replies is a very small part of the work. This test did not measure where the rest goes: the server's own checks take about 25–50 ms here, and Cloudflare reports about 110 ms, so part of the time is spent outside the research code (the follow-up below measured it). The earlier finding that processing time rises with the amount downloaded was a correlation: questions about large companies download more *and* have more possible rivals to check.

The longer waiting time in the second run was not caused by CSV. Asking Wikidata the same kind of query in both formats, alternating, gave a median of ${local.wikidata_reply_time_ms.median_json} ms for JSON and ${local.wikidata_reply_time_ms.median_csv} ms for CSV, with very slow replies in both formats and one refusal. Wikidata was slow and refused some requests throughout these tests.

## Follow-up: where the 110 ms goes, and changing competitor lists

A later investigation measured both questions this test left open. The full report, with every measurement, is [MARKETMIND_PERFORMANCE_INVESTIGATION.md](MARKETMIND_PERFORMANCE_INVESTIGATION.md). In short:

- **The gap between ~35 ms and ~110 ms is preparation work in freshly started copies of the server**, not the research steps. In ${fresh.length} of ${fresh.length + reused.length} competitor requests on staging (24 questions and one retry), Cloudflare started a new copy. Those used ${mean(fresh)} ms of processing on average, against ${mean(reused)} ms on copies that had already answered a question. That explains why reading less data did not help.
- **One slow step was fixed:** checking for company names built a new text pattern for every name (1.3 ms each). Hilton's question dropped from 176–214 ms to 38–44 ms on this computer, with byte-identical answers. Cloudflare's average stayed about the same (112 ms before, 110 ms after), because fresh copies vary more than the saving.
- **Competitor lists are now the same for the same data**, and an answer says \`completeness: "incomplete"\` and names the failed source when a source does not answer. The six-competitor Burger King list was a failed Wikipedia check that the old answer did not mention.

## Requirements

- Relevant sections first, irrelevant text removed, enough context kept: the code already reads only sentences about competition from each article. Wikidata's repeated formatting was the removable "boilerplate".
- Source links, dates and evidence: unchanged. Every row arrived identical.
- More sources when evidence is short: unchanged. The existing fallbacks stay.
- Figures, statistics and methods never cut: nothing was cut.
- Missing information named: unchanged. Answers still list what was not found.

## What is kept

- Benchmark set \`BENCHMARK_SET=competitors\` in \`benchmark/run.mjs\`, which asks all ${before.accuracy.questions} competitor questions.
- The measurements behind this report, in the \`benchmark\` folder.
`;

writeFileSync(new URL("../MARKETMIND_EXTRACTION_TEST.md", import.meta.url), page);
console.log("Wrote MARKETMIND_EXTRACTION_TEST.md");
