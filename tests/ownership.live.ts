import fs from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { SAME_GROUP_ROLES } from "../src/research/ownership";
import { findCompetitors } from "../src/tools/find-competitors";
import { runTool } from "../src/utils/tool-result";

// Live: PepsiCo, Frito-Lay and Matutano, through the real tool. Writes what it saw to benchmark/investigation.
const evidence: Record<string, unknown> = {};
afterAll(() => fs.writeFileSync("benchmark/investigation/ownership-live.json", JSON.stringify({ run_at: new Date().toISOString(), evidence }, null, 2)));
const ask = async (company_name: string) => (await runTool("find_competitors", () => findCompetitors({ company_name }))).structuredContent as any;

describe("ownership chains (live)", () => {
  it("PepsiCo: Matutano is not listed as a competitor; if it is a candidate, it is left out with the chain through Frito-Lay", { timeout: 180_000 }, async () => {
    const data = await ask("PepsiCo");
    const names = data.potential_competitors.map((item: any) => item.name);
    const left = data.left_out.filter((item: any) => /Matutano|Walkers|Lay|Frito/.test(item.name));
    evidence.PepsiCo = { state: data.evidence_completeness?.state, competitors: data.potential_competitors.map((item: any) => ({ name: item.name, role: item.ownership?.role, top_owner: item.ownership?.ultimate_parent?.label ?? null })), left_out_for_ownership: left };
    console.log(JSON.stringify(evidence.PepsiCo, null, 1));
    expect(names).not.toContain("Matutano");
    // No listed company belongs to PepsiCo's group. A minority stake held by the group is shown, but is not the group.
    for (const item of data.potential_competitors) expect(SAME_GROUP_ROLES.has(item.ownership?.role ?? "independent_company")).toBe(false);
    const matutano = data.left_out.find((item: any) => item.name === "Matutano");
    if (matutano) expect(matutano.reason).toMatch(/Frito/);
  });

  it("Matutano: its own chain runs to Frito-Lay (Wikipedia, inferred) and on to PepsiCo (Wikidata, verified)", { timeout: 180_000 }, async () => {
    const data = await ask("Matutano");
    const chain = data.matched_company?.ownership_chain;
    evidence.Matutano = { state: data.evidence_completeness?.state, ownership_chain: chain, left_out: data.left_out.map((item: any) => ({ name: item.name, reason: item.reason })), competitors: data.potential_competitors.map((item: any) => ({ name: item.name, role: item.ownership?.role, top_owner: item.ownership?.ultimate_parent?.label ?? null })) };
    console.log(JSON.stringify(evidence.Matutano, null, 1));
    expect(chain.chain.map((step: any) => step.to.label)).toEqual(["Frito-Lay", "PepsiCo"]);
    expect(chain.chain.map((step: any) => step.basis)).toEqual(["inferred", "verified"]);
    expect(chain.top_owner_found.id).toBe("Q334800");
  });
});
