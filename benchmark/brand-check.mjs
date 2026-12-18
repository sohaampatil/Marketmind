/**
 * Checks brand names that share a common word, made-up names, and questions about news, papers and industries.
 * The list was fixed before the fixes of 18 December 2026 were deployed, and run before and after them.
 *   node benchmark/brand-check.mjs <label>     saves brand-check-<label>.json
 * Set MARKETMIND_URL for another server, and MARKETMIND_ACCESS_TOKEN if it needs one.
 */
import { writeFileSync } from "node:fs";
const U = process.env.MARKETMIND_URL ?? "http://localhost:8788/mcp";
const token = process.env.MARKETMIND_ACCESS_TOKEN;
const call = async (n, a) => { const r = await fetch(U, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: n, arguments: a } }), signal: AbortSignal.timeout(90000) }); const t = await r.text(); return JSON.parse(t.split("\n").filter((l) => l.startsWith("data:")).pop().slice(5)).result; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// [name, words that must appear in the matched company's name or description]
const BRANDS = [["Zara", /retail|cloth|fashion/i], ["Gap", /gap inc|cloth|retail/i], ["Shell", /oil|energy|petrol|gas/i], ["Mango", /cloth|fashion|retail/i], ["Dove", /unilever|soap|personal care|brand/i], ["Target", /retail|target corp/i], ["Apple", /technology|apple inc/i], ["Orange", /telecom/i], ["Puma", /sport|shoe|footwear|apparel|german multinational corporation/i], ["Amazon", /e-?commerce|technology|amazon\.com|online/i], ["Oracle", /software|technology|database|computer/i], ["Corona", /beer|brew/i], ["Subway", /restaurant|sandwich|fast/i], ["Nike", /sport|shoe|footwear|apparel|athletic/i], ["Gucci", /fashion|luxury/i], ["Uber", /ride|transport|technology/i], ["Lego", /toy/i], ["Chanel", /fashion|luxury|perfume/i], ["Rolex", /watch/i], ["Ikea", /furniture|retail/i]];
const FAKE = ["Glimmerwick Foods", "Zomblewick Textiles", "Qzxvplo Nonexistent Ltd"];
const out = { brands: [], fake: [], questions: [] };
for (const [name, want] of BRANDS) {
  let r; for (let i = 0; i < 2; i++) { r = await call("analyse_company", { company_name: name }); if (!r.isError) break; await wait(20000); }
  const d = r.structuredContent ?? {}; const c = d.company; const desc = d.profile?.business_overview?.data?.description ?? "";
  const ok = Boolean(c) && want.test(`${c.name} ${desc}`);
  out.brands.push({ name, ok, found: c ? `${c.name} — ${desc}` : (r.isError ? "ERROR " + r.content[0].text : d.status) });
  console.log(ok ? "OK  " : "MISS", name.padEnd(8), out.brands.at(-1).found.slice(0, 100)); await wait(3500);
}
for (const name of FAKE) { const d = (await call("analyse_company", { company_name: name })).structuredContent ?? {}; out.fake.push({ name, ok: !d.company, status: d.status, found: d.company?.name }); console.log(!d.company ? "OK  " : "WRONG", name, d.status, d.company?.name ?? ""); await wait(3500); }
const Q = [
  ["What do customers think of Zara and how well known is the brand?", (d) => d.understood_as?.company && /zara/i.test(d.understood_as.company)],
  ["Who owns Zara and where is it based?", (d) => d.claims?.some((c) => /Inditex/.test(c.claim))],
  ["Find recent news and academic papers about electric vehicle batteries", (d) => d && !d.not_available?.some((g) => /^(Recent|Find)$/.test(g.item))],
  ["Recent academic research on electric vehicles in India", (d) => d.plan?.sources_used.some((s) => s.source === "OpenAlex") && !d.not_available.some((g) => g.item === "Recent")],
  ["Academic studies about the airline industry in Brazil", (d) => d.plan?.sources_used.some((s) => s.source === "OpenAlex")],
  ["Latest trends in the cosmetics industry", (d) => Boolean(d.understood_as?.industry)],
];
for (const [question, check] of Q) {
  const r = await call("research_question", { question }); const d = r.isError ? null : r.structuredContent; let ok = false; try { ok = Boolean(d && check(d)); } catch {}
  out.questions.push({ question, ok, result: r.isError ? "ERROR " + r.content[0].text : `${d.status}; company ${d.understood_as.company}; industry ${d.understood_as.industry}; papers ${d.further_reading.papers.length}; failed ${JSON.stringify(d.plan.sources_failed.map((f) => f.source))}; gaps ${d.not_available.map((g) => g.item).join(" / ")}` });
  console.log(ok ? "OK  " : "MISS", question, "\n     ", out.questions.at(-1).result.slice(0, 260)); await wait(3500);
}
const n = (a) => `${a.filter((x) => x.ok).length}/${a.length}`;
console.log(`\nSUMMARY ${process.argv[2]}: brands ${n(out.brands)}, made-up names refused ${n(out.fake)}, questions ${n(out.questions)}`);
writeFileSync(new URL(`./brand-check-${process.argv[2] ?? "latest"}.json`, import.meta.url), JSON.stringify(out, null, 2));
