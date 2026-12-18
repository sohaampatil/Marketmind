/** Writes MARKETMIND_ACCURACY_REPORT.md from the saved benchmark results. Every number in it comes from those files. */
import { readFileSync, writeFileSync } from "node:fs";

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const now = load("./results.json");
const before = load("./results-v1.json");
const notes = readFileSync(new URL("./notes.md", import.meta.url), "utf8").trim();
const fresh = { 1: load("./results-fresh-1-first-run.json"), 2: load("./results-fresh-2-first-run.json") };
const again = { 1: load("./results-fresh-1.json"), 2: load("./results-fresh-2.json") };
const NAMES = {
  company_figures: "Company figures", country_figures: "Country figures", freshness: "Data freshness", true_claims: "True claims accepted",
  false_claims: "False claims not accepted", competitors: "Competitors", unanswerable: "Missing information admitted", calculations: "Calculations",
};
const share = (part, whole) => (whole ? `${part} of ${whole} (${Math.round((100 * part) / whole)}%)` : "none");
const row = (cells) => `| ${cells.map((cell) => String(cell).replaceAll("|", "\\|").replace(/\s+/g, " ")).join(" | ")} |`;
const table = (head, rows) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const short = (text, length = 220) => (text.length > length ? `${text.slice(0, length)}…` : text);
const { summary, results } = now;
const firstMain = load("./results-first-run.json").summary;
const { total } = summary;
const missed = fresh[2].results.filter(({ outcome }) => outcome !== "correct");
const unseen = fresh[2].summary;
const sample = ["company_figures", "country_figures", "false_claims", "unanswerable"].flatMap((category) =>
  results.filter((result) => result.category === category && result.outcome === "correct").slice(0, 2),
);
const COMPARED = ["company_figures", "country_figures", "competitors"];
const staging = { main: load("./results-staging-main.json"), 1: load("./results-staging-fresh-1.json"), 2: load("./results-staging-fresh-2.json") };
const cutOff = load("./staging-cut-off.json");
const brands = { before: load("./brand-check-before.json"), after: load("./brand-check-after.json") };
const passed = (list) => `${list.filter(({ ok }) => ok).length} of ${list.length}`;
const stagingRow = (label, { summary: { total } }, cut) => [label, total.questions, total.correct, total.wrong, total.not_answered, cut];

const page = `# MarketMind accuracy report

This file is written by \`npm run report\` from saved benchmark results. All questions were put to real sources on ${unseen.run_at.slice(0, 10)}.

## Result

**Of the questions it had never seen, MarketMind answered ${share(unseen.total.correct, unseen.total.questions)} correctly. ${unseen.total.wrong} answers were wrong and ${unseen.total.not_answered} were not given.**

This is the fairest figure in this report. The questions were written after the code, with the answers written down first, and this is their first run. With so few questions, the true rate could easily be 10 points higher or lower.

It measures the evidence that MarketMind returns. It does not measure what an AI app then writes.

${table(
  ["Area", "Questions", "Correct", "Wrong", "Not answered"],
  Object.entries(unseen.by_category).map(([category, { questions, correct, wrong, not_answered }]) => [NAMES[category], questions, correct, wrong, not_answered]),
)}

## All runs

${table(
  ["Question set", "First run", "Now, after fixes"],
  [
    ["Development set. Used while building, so its score is too high to count", `${share(firstMain.total.correct, firstMain.total.questions)}`, share(total.correct, total.questions)],
    ["First unseen set", share(fresh[1].summary.total.correct, fresh[1].summary.total.questions), share(again[1].summary.total.correct, again[1].summary.total.questions)],
    ["Second unseen set, written after fixing what the first one found", share(unseen.total.correct, unseen.total.questions), share(again[2].summary.total.correct, again[2].summary.total.questions)],
  ],
)}

Only the "First run" column for the unseen sets says how MarketMind does on new questions. The last column shows that the faults found were fixed, and not how accurate it is. The latest fixes have not been measured on new questions.

## Staging server, ${staging[2].summary.run_at.slice(0, 10)}

All three sets were put again to the staging server after the fixes for brand names and question wording. Cloudflare cut off some replies, because the free plan limits processing time (see the system audit). A cut-off reply arrives empty and counts as not answered.

${table(
  ["Question set", "Questions", "Correct", "Wrong", "Not answered", "Of these, cut off by Cloudflare"],
  [stagingRow("Development set", staging.main, cutOff.main), stagingRow("First unseen set", staging[1], cutOff["fresh-1"]), stagingRow("Second unseen set", staging[2], cutOff["fresh-2"])],
)}

These sets had already been used to find and fix faults, so they show that nothing broke, and not how accurate MarketMind is on new questions.

${(() => {
  const wrong = [staging.main, staging[1], staging[2]].flatMap(({ results }) => results.filter(({ outcome }) => outcome === "wrong"));
  return wrong.length === 0
    ? "No answer was wrong."
    : `Wrong answers:\n\n${table(["Question", "Expected", "Returned"], wrong.map(({ question, expected, detail }) => [question, [expected ?? "Supported"].flat().join(", ").slice(0, 90), short(detail)]))}`;
})()}

${cutOff.note}

### Brand names and question wording

A fixed list was put to the staging server before and after the fixes. It was chosen before the fixes were deployed. Three checks of the description were too strict and failed correct matches for Puma, Oracle and Nike. They were corrected, and the corrected checks are used for both runs.

${table(
  ["Check", "Before", "After"],
  [
    ["Well-known brands found as the right company", passed(brands.before.brands), passed(brands.after.brands)],
    ["Made-up company names correctly not found", passed(brands.before.fake), passed(brands.after.fake)],
    ["Questions about news, papers and industries handled", passed(brands.before.questions), passed(brands.after.questions)],
  ],
)}

${table(
  ["Brand", "Before", "After"],
  brands.before.brands
    .map((old, index) => [old, brands.after.brands[index]])
    .filter(([old, now]) => !old.ok || !now.ok)
    .map(([old, now]) => [old.name, short(old.found, 90), short(now.found, 90)]),
)}

## Before and after

The development set was also put to version 0.1.0, which is the version online now. It has no tool for questions, so it was given the company or country name directly. That made its task easier.

${table(
  ["Area", "0.1.0 correct", "0.1.0 wrong", "0.1.0 not answered", "0.2.0 correct", "0.2.0 wrong", "0.2.0 not answered"],
  COMPARED.map((category) => {
    const [old, current] = [before.summary.by_category[category], summary.by_category[category]];
    return [NAMES[category], old.correct, old.wrong, old.not_answered, current.correct, current.wrong, current.not_answered];
  }),
)}

The other areas have no "before" result, because 0.1.0 could not check claims, calculate or say what a question was missing.

The development set favours 0.2.0, because it was used to improve it. The unseen questions were not put to 0.1.0.

## Quality of the evidence

From the latest run of the development set, except where it says otherwise.

${table(
  ["Measure", "Result"],
  [
    ["Factual claims with a source and quoted evidence", share(summary.factual_claims_with_source_and_evidence, summary.factual_claims)],
    ["Figures that match their quoted evidence", share(summary.figures_found_in_their_evidence, summary.claims_with_a_figure)],
    ["Figures with a reporting period", share(summary.figures_with_a_period, summary.claims_with_a_figure)],
    ["Competitors in the first three places that were expected, second unseen set", share(unseen.first_three_competitors.expected, unseen.first_three_competitors.listed)],
    ["Same, development set", share(summary.first_three_competitors.expected, summary.first_three_competitors.listed)],
    ["Same, development set with version 0.1.0", share(before.summary.first_three_competitors.expected, before.summary.first_three_competitors.listed)],
    ["Claims marked INFERRED", share(summary.inferred_claims, summary.claims)],
    ["Questions asked again because a source was busy", share(summary.retried, total.questions)],
    ["Typical time for an answer", `${(summary.median_ms / 1000).toFixed(1)} seconds, slowest ${(summary.slowest_ms / 1000).toFixed(1)} seconds`],
  ],
)}

The first three measures are checked by the same code that builds the claims, so they show that nothing is missing or altered. They do not show that the source itself is right.

## How each area is scored

- **Company and country figures:** correct if the figure for the right year is within 0.5% of the reference for companies, 0.3 percentage points for rates and 2% for populations. If sources conflict, the answer must show the reference figure among them. A figure outside the limit is wrong. No figure for that year is "not answered".
- **Data freshness:** correct if the newest figure is from last year or later.
- **True claims:** correct if \`verify_claims\` supports the claim.
- **False claims:** correct if it does not support the claim. This includes false claims that it cannot check, because they are marked UNVERIFIED.
- **Competitors:** correct if at least one of the first three is on a list of expected rivals. This is an easy test, so the table above also shows how many of the first three were expected.
- **Missing information:** correct if the answer names the exact thing that is missing and does not claim full evidence.
- **Calculations:** compared with results worked out by hand.

## Where the reference answers come from

- Figures come from company press releases, news reports and national statistics offices, found by web search. Five are from one Quartz article. Figures that could not be confirmed were left out.
- Company press releases and filings come from the same company, so they test whether MarketMind reads the right figure, and not whether the company is right.
- Expected competitors come from general knowledge, written down before the results were seen. Another person might choose others.

## Examples

${table(["Question", "Result"], sample.map(({ question, detail }) => [question, short(detail)]))}

## Unseen questions that were not answered correctly

From the first run of the second unseen set.

${missed.length === 0 ? "None in this run." : table(["Question", "Expected", "Outcome", "What was returned"], missed.map(({ question, expected, outcome, detail }) => [question, short([expected ?? "Supported"].flat().join(", "), 90), outcome.replace("_", " "), short(detail)]))}

${notes}
`;
writeFileSync(new URL("../MARKETMIND_ACCURACY_REPORT.md", import.meta.url), page);
console.log("Report written.");
