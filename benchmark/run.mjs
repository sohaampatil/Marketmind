/**
 * Runs the benchmark against a running server and saves the results.
 *   npm run dev          (in one window)
 *   npm run benchmark    (in another)
 * BENCHMARK_SET=fresh-1 or fresh-2 asks a set that was written after development.
 * BENCHMARK_SET=competitors asks every competitor question from all three sets.
 * Set MARKETMIND_URL to test another address, and BENCHMARK_MODE=v1 to test a version without the research tools.
 */
import { writeFileSync } from "node:fs";
import { FRESH_1, FRESH_2 } from "./fresh-questions.mjs";
import { MAIN_QUESTIONS } from "./questions.mjs";

const URL_ = process.env.MARKETMIND_URL ?? "http://localhost:8788/mcp";
const IS_V1 = process.env.BENCHMARK_MODE === "v1";
const SET = process.env.BENCHMARK_SET ?? "main";
const rivalQuestions = [...MAIN_QUESTIONS, ...FRESH_1, ...FRESH_2].filter(({ category }) => category === "competitors");
const QUESTIONS = { main: MAIN_QUESTIONS, "fresh-1": FRESH_1, "fresh-2": FRESH_2, competitors: rivalQuestions }[SET];
if (!QUESTIONS) throw new Error("BENCHMARK_SET must be main, fresh-1, fresh-2 or competitors.");
const OUTPUT = new URL(`./results${SET === "main" ? "" : `-${SET}`}${IS_V1 ? "-v1" : ""}.json`, import.meta.url);
/** Public sources limit how often they can be asked, so the questions are spread out. */
const PAUSE_MS = 5_000;
const RETRY_AFTER_MS = 65_000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(name, args) {
  const startedAt = Date.now();
  const response = await fetch(URL_, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    signal: AbortSignal.timeout(90_000),
  });
  const text = await response.text();
  const line = text.split("\n").filter((part) => part.startsWith("data:")).pop();
  const { result, error } = JSON.parse(line ? line.slice(5) : text);
  if (error) throw new Error(error.message);
  return { ms: Date.now() - startedAt, isError: Boolean(result.isError), message: result.content?.[0]?.text ?? "", data: result.structuredContent };
}

const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const isExpected = (expected, name) => expected.some((wanted) => plain(name).includes(plain(wanted)));
const isClose = (value, { expected, tolerance, isPercentage }) =>
  Math.abs(value - expected) <= (isPercentage ? tolerance : Math.abs(expected) * tolerance);

/** "correct", "wrong" or "not_answered". A wrong figure is much worse than none, so the two are never added together. */
function judgeFigure(question, claims) {
  const matching = claims.filter(({ figure, reporting_period }) => figure?.metric === question.metric && reporting_period?.startsWith(question.period));
  if (matching.length === 0) return { outcome: "not_answered", detail: "No figure for that period" };
  const detail = matching.map(({ claim, verification }) => `${verification}: ${claim}`).join(" / ");
  if (matching.some(({ figure, verification }) => isClose(figure.value, question) && verification !== "CONFLICTING")) return { outcome: "correct", detail };
  // Two sources disagree, and the answer shows both. That is right only if the true figure is one of them.
  const shown = matching.flatMap(({ figure, checked_against }) => [figure.value, ...checked_against.map(({ value }) => Number.parseFloat(value))]);
  const isShown = matching.some(({ verification }) => verification === "CONFLICTING") && shown.some((value) => isClose(value, question));
  return { outcome: isShown ? "correct" : "wrong", detail };
}

const judgeRivals = ({ expected }, names) => {
  const first = names.slice(0, 3);
  const right = first.filter((name) => isExpected(expected, name)).length;
  return {
    outcome: names.length === 0 ? "not_answered" : right > 0 ? "correct" : "wrong",
    detail: names.join(", "),
    first_three: first.length,
    first_three_expected: right,
  };
};

async function askV2(question) {
  const { category } = question;
  if (category === "calculations") {
    const reply = await call(question.tool, question.input);
    const ok = question.shouldRefuse ? reply.isError : !reply.isError && question.check(reply.data);
    return { reply, outcome: ok ? "correct" : "wrong", detail: reply.isError ? reply.message : "Compared with a result worked out by hand" };
  }
  if (category.endsWith("_claims")) {
    const reply = await call("verify_claims", { claims: [{ claim: question.claim }] });
    const [result] = reply.data?.results ?? [];
    if (!result) return { reply, outcome: "not_answered", detail: reply.message };
    const detail = `${result.verification}: ${result.explanation}`;
    if (category === "false_claims") return { reply, outcome: result.supported ? "wrong" : "correct", detail };
    return { reply, outcome: result.supported ? "correct" : result.verification === "CONFLICTING" ? "wrong" : "not_answered", detail };
  }
  const reply = await call("research_question", { question: question.question });
  if (reply.isError) return { reply, outcome: "not_answered", detail: reply.message };
  const { claims, sections, not_available, status } = reply.data;
  if (category === "competitors") {
    const ids = new Set(sections.find(({ topic }) => topic === "competitors")?.claim_ids ?? []);
    return { reply, ...judgeRivals(question, claims.filter(({ id }) => ids.has(id)).map(({ claim }) => claim.split(/ (?:probably |may )?competes? with /)[0])) };
  }
  if (category === "freshness") {
    const periods = claims.filter(({ figure }) => figure?.metric === question.metric).map(({ reporting_period }) => Number(reporting_period.slice(0, 4)));
    const newest = Math.max(0, ...periods);
    return { reply, outcome: newest >= new Date().getUTCFullYear() - 1 ? "correct" : newest ? "wrong" : "not_answered", detail: `Newest figure: ${newest || "none"}` };
  }
  if (category === "unanswerable") {
    const gaps = [...not_available, ...sections.flatMap((section) => section.not_available)].map(({ item }) => item);
    const isNamed = gaps.includes(question.item);
    return { reply, outcome: isNamed && status !== "evidence_found" ? "correct" : "wrong", detail: `${status}. Named as not available: ${gaps.join("; ")}` };
  }
  return { reply, ...judgeFigure(question, claims) };
}

/** The first version has no question tool, so the closest tool is used, with the name already worked out for it. */
async function askV1(question) {
  if (question.category === "company_figures") {
    const reply = await call("analyse_company", { company_name: question.name });
    const { revenue } = reply.data?.profile ?? {};
    const claims = question.metric === "revenue" && revenue?.status === "found"
      ? [{ claim: `${revenue.data.value} ${revenue.data.unit}`, verification: "", reporting_period: String(revenue.data.year), checked_against: [], figure: { metric: "revenue", value: revenue.data.value } }]
      : [];
    return { reply, ...judgeFigure(question, claims) };
  }
  if (question.category === "country_figures") {
    const reply = await call("analyse_market", { industry: "retail", country: question.name });
    const claims = (reply.data?.economic_indicators?.indicators ?? []).map(({ key, value, year, label }) => ({
      claim: `${label}: ${value}`, verification: "", reporting_period: String(year), checked_against: [], figure: { metric: key, value },
    }));
    return { reply, ...judgeFigure(question, claims) };
  }
  if (question.category === "competitors") {
    const reply = await call("find_competitors", { company_name: question.name });
    return { reply, ...judgeRivals(question, (reply.data?.potential_competitors ?? []).map(({ name }) => name)) };
  }
  return null;
}

/** A source that was busy says nothing about accuracy, so the question is asked once more, and this is recorded. */
const wasBusy = ({ reply, outcome, detail }) =>
  outcome !== "correct" &&
  (/fetch failed|terminated|timeout|limiting requests|did not respond|too busy|could not be reached|short rest|HTTP 5/.test(`${detail} ${reply.isError ? reply.message : ""}`) ||
    (reply.data?.plan?.sources_failed ?? []).length > 0);

/** The numbers in a claim must appear in the evidence quoted for it. Sources may write thousands or millions. */
function evidenceMatches({ figure, evidence }) {
  if (!figure) return null;
  const numbers = (evidence?.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi) ?? []).map(Number);
  return numbers.some((number) => [1, 1e3, 1e6].some((scale) => Math.abs(number * scale - figure.value) <= Math.max(Math.abs(figure.value) * 1e-6, 1e-9)));
}

const results = [];
const allClaims = [];
for (const question of QUESTIONS) {
  const ask = IS_V1 ? askV1 : askV2;
  const attempt = () => ask(question).catch((error) => ({ reply: { isError: true, message: error.message }, outcome: "not_answered", detail: error.message }));
  let result = await attempt();
  if (result === null) continue;
  let retried = false;
  if (wasBusy(result)) {
    await wait(RETRY_AFTER_MS);
    retried = true;
    result = await attempt();
  }
  const { reply, ...rest } = result;
  if (!IS_V1) allClaims.push(...(reply.data?.claims ?? []));
  results.push({ category: question.category, question: question.question, reference: question.reference ?? null, expected: question.expected ?? question.item ?? null, ...rest, retried, ms: reply.ms ?? null, completeness: reply.data?.evidence_completeness?.state ?? null });
  console.log(`${rest.outcome.padEnd(13)} ${question.category.padEnd(16)} ${question.question}\n              ${rest.detail.slice(0, 240)}`);
  await wait(PAUSE_MS);
}

const categories = [...new Set(results.map(({ category }) => category))];
const tally = (list) => ({
  questions: list.length,
  correct: list.filter(({ outcome }) => outcome === "correct").length,
  wrong: list.filter(({ outcome }) => outcome === "wrong").length,
  not_answered: list.filter(({ outcome }) => outcome === "not_answered").length,
});
const rivals = results.filter(({ category }) => category === "competitors");
const factual = allClaims.filter(({ verification }) => !["INFERRED", "UNVERIFIED"].includes(verification));
const figures = allClaims.filter(({ figure }) => figure);
const times = results.map(({ ms }) => ms).filter(Boolean).sort((a, b) => a - b);
const summary = {
  run_at: new Date().toISOString(),
  version: IS_V1 ? "v1" : "v2",
  total: tally(results),
  by_category: Object.fromEntries(categories.map((category) => [category, tally(results.filter((result) => result.category === category))])),
  first_three_competitors: { listed: rivals.reduce((sum, { first_three = 0 }) => sum + first_three, 0), expected: rivals.reduce((sum, { first_three_expected = 0 }) => sum + first_three_expected, 0) },
  ...(IS_V1
    ? {}
    : {
        claims: allClaims.length,
        factual_claims: factual.length,
        factual_claims_with_source_and_evidence: factual.filter(({ source, evidence }) => source?.url && evidence).length,
        claims_with_a_figure: figures.length,
        figures_found_in_their_evidence: figures.filter((claim) => evidenceMatches(claim)).length,
        figures_with_a_period: figures.filter(({ reporting_period }) => reporting_period).length,
        inferred_claims: allClaims.filter(({ verification }) => verification === "INFERRED").length,
      }),
  // Answers that are not COMPLETE say a source failed or data was missing. A list of competitors can then differ between runs.
  completeness: results.reduce((counts, { completeness }) => ({ ...counts, [completeness ?? "none"]: (counts[completeness ?? "none"] ?? 0) + 1 }), {}),
  retried: results.filter(({ retried }) => retried).length,
  median_ms: times[times.length >> 1] ?? null,
  slowest_ms: times.at(-1) ?? null,
};
writeFileSync(OUTPUT, `${JSON.stringify({ summary, results }, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
