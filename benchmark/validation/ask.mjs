/**
 * Ask staging one question, save the whole answer as evidence, and add a line to the log.
 *
 *   node benchmark/validation/ask.mjs find_competitors company_name="Tesco"
 *   node benchmark/validation/ask.mjs analyse_market industry=airline country=AE
 *   node benchmark/validation/ask.mjs research_question question="How big is the coffee market in Kenya?" country=KE
 *   node benchmark/validation/ask.mjs compare_companies --json "{\"company_names\":[\"Uber\",\"Lyft\"]}"
 *
 * Saves benchmark/validation/my-questions/<time>-<tool>.json and adds a row to my-questions/log.csv.
 * Read-only: it only asks a question.
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { call, csvRow, CSV_COLUMNS, summarise } from "./lib.mjs";

const [tool, ...rest] = process.argv.slice(2);
if (!tool) {
  console.log("Usage: node benchmark/validation/ask.mjs <tool> key=value ...   (or --json '{...}')");
  process.exit(1);
}
let args = {};
if (rest[0] === "--json") args = JSON.parse(rest[1]);
else for (const pair of rest) {
  const at = pair.indexOf("=");
  if (at < 1) throw new Error(`Write each input as key=value, not "${pair}".`);
  args[pair.slice(0, at)] = pair.slice(at + 1);
}

const reply = await call(tool, args);
const stamp = reply.started_at.replace(/[:.]/g, "-");
const folder = new URL("./my-questions/", import.meta.url);
mkdirSync(folder, { recursive: true });
const file = `${stamp}-${tool}.json`;
const record = summarise({ id: file.replace(/\.json$/, ""), category: "manual", tool, args }, "manual", reply);
writeFileSync(new URL(file, folder), JSON.stringify({ tool, args, reply }, null, 1));
const log = new URL("log.csv", folder);
if (!existsSync(log)) writeFileSync(log, CSV_COLUMNS.join(",") + "\n");
appendFileSync(log, csvRow(record) + "\n");

console.log(`Saved: benchmark/validation/my-questions/${file}`);
console.log(`Time: ${record.ms} ms   Completeness: ${record.state}   Status: ${record.status ?? "-"}`);
if (record.error) console.log(`Error: ${record.error}`);
// A connection that failed before any reply is tried again (lib.mjs); each failed try is shown with its cause code.
for (const failure of reply.earlier_failures ?? []) console.log(`Try ${failure.attempt} failed after ${failure.after_ms} ms: ${failure.code} (${failure.detail})`);
if (record.failed.length) console.log(`Failed: ${record.failed.join("; ")}`);
if (record.recovered.length) console.log(`Recovered: ${record.recovered.join("; ")}`);
if (record.stale.length) console.log(`Stale copy used: ${record.stale.join("; ")}`);
console.log(`Sources: ${record.sources.join(", ") || "none"} (${record.citation_count} citations)`);
if (record.list) console.log(`List: ${record.list.join(", ") || "(empty)"}`);
if (record.left_out.length) console.log(`Left out: ${record.left_out.join(" | ")}`);
if (record.flags.length) console.log(`Check these: ${record.flags.join(", ")}`);
console.log(`\nText answer:\n${reply.result?.content?.[0]?.text?.slice(0, 1500) ?? ""}`);
