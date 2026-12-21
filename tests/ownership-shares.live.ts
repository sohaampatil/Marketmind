import fs from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { loadFacts, type WikidataEntity } from "../src/providers/wikidata";
import { findByName } from "../src/providers/wikipedia";
import { type EntityLink, type OwnershipNode, resolveOwnership, SAME_GROUP_ROLES } from "../src/research/ownership";
import { findCompetitors } from "../src/tools/find-competitors";
import { withRequestScope } from "../src/utils/request-scope";
import { runTool } from "../src/utils/tool-result";

// Live: the D1 and D2 cases against Wikidata as it is now, through the same facts and ownership step the tool uses.
// Writes what it saw to benchmark/investigation/ownership-shares-live.json.
const evidence: Record<string, unknown> = {};
afterAll(() => fs.writeFileSync("benchmark/investigation/ownership-shares-live.json", JSON.stringify({ run_at: new Date().toISOString(), evidence }, null, 2)));

const nodeOf = (entity: WikidataEntity): OwnershipNode => ({
  id: entity.id, name: entity.name, types: entity.facts.types ?? [], parents: entity.links.parent_organisations ?? [], owners: entity.links.owners ?? [], subsidiaries: entity.links.subsidiaries ?? [], shares: entity.shares ?? {},
});
const loaders = {
  facts: async (links: EntityLink[]) => (await loadFacts(links.map(({ id, label }) => ({ id, name: label, description: null })))).map(nodeOf),
  byName: async (names: string[]) => new Map([...(await findByName(names))].flatMap(([name, found]): [string, EntityLink][] => (found[0] ? [[name, { id: found[0].id, label: found[0].name }]] : []))),
};
const entry = (id: string, name: string) => ({ id, name, description: null });

/** The ownership step, as find_competitors runs it, for these candidates relative to one company. */
async function ownershipFor(company: { id: string; name: string }, candidates: { id: string; name: string }[]) {
  return withRequestScope(async () => {
    const [own, ...others] = await loadFacts([entry(company.id, company.name), ...candidates.map(({ id, name }) => entry(id, name))]);
    const { results, complete } = await resolveOwnership(nodeOf(own!), others.map(nodeOf), loaders);
    return {
      complete,
      results: Object.fromEntries(others.map((other) => {
        const owned = results.get(other.id)!;
        return [other.name, { role: owned.role, explanation: owned.explanation, stakes: owned.stakes.map(({ holder, held, share, evidence: { statement } }) => ({ holder: holder.label, held: held.label, share, statement })) }];
      })),
    };
  });
}

const ask = async (company_name: string) => (await runTool("find_competitors", () => findCompetitors({ company_name }))).structuredContent as any;

describe("ownership shares (live)", () => {
  it("D2: Toyota's minority stakes (Subaru Corporation 20%, Suzuki 4.94%, Mazda 5%) are stakes; Daihatsu and Hino are its group", { timeout: 180_000 }, async () => {
    const found = await ownershipFor({ id: "Q53268", name: "Toyota" }, [
      { id: "Q172741", name: "Subaru" },
      { id: "Q1051297", name: "Subaru Corporation" },
      { id: "Q181642", name: "Suzuki Motor Corporation" },
      { id: "Q35996", name: "Mazda" },
      { id: "Q27511", name: "Daihatsu" },
      { id: "Q867667", name: "Hino Motors" },
    ]);
    evidence.toyota_ownership_step = found;
    console.log(JSON.stringify(found, null, 1));
    expect(found.complete).toBe(true);
    for (const name of ["Subaru", "Subaru Corporation", "Suzuki Motor Corporation", "Mazda"]) {
      expect(found.results[name]!.role).toBe("minority_stake");
      expect(found.results[name]!.explanation).not.toMatch(/belongs to Toyota/);
    }
    expect(found.results["Subaru Corporation"]!.stakes).toEqual([expect.objectContaining({ holder: "Toyota", share: { kind: "minority", values: [0.2] } })]);
    expect(found.results["Suzuki Motor Corporation"]!.stakes).toEqual([expect.objectContaining({ holder: "Toyota", share: { kind: "minority", values: [0.0494] } })]);
    for (const name of ["Daihatsu", "Hino Motors"]) expect(SAME_GROUP_ROLES.has(found.results[name]!.role)).toBe(true);
  });

  it("D1: Condor's past owner Lufthansa does not make it part of Lufthansa's group", { timeout: 180_000 }, async () => {
    const found = await ownershipFor({ id: "Q9325", name: "Lufthansa" }, [{ id: "Q312517", name: "Condor Flugdienst" }, { id: "Q4015982", name: "Vodafone Italy" }]);
    evidence.lufthansa_ownership_step = found;
    console.log(JSON.stringify(found, null, 1));
    expect(found.results["Condor Flugdienst"]!.role).toBe("independent_company");
  });

  it("Toyota through the whole tool: no company is left out for a minority stake, and every left-out company has a reason", { timeout: 300_000 }, async () => {
    const data = await ask("Toyota");
    evidence.toyota_tool = {
      state: data.evidence_completeness?.state,
      listed: data.potential_competitors.map((item: any) => ({ name: item.name, role: item.ownership?.role, stakes: item.ownership?.stakes })),
      left_out: data.left_out.map((item: any) => ({ name: item.name, wikidata_id: item.wikidata_id, reason: item.reason })),
    };
    console.log(JSON.stringify(evidence.toyota_tool, null, 1));
    const leftOut = data.left_out.map((item: any) => item.wikidata_id);
    for (const id of ["Q172741", "Q1051297", "Q181642", "Q35996"]) expect(leftOut).not.toContain(id);
    for (const item of data.left_out) expect(item.reason.length).toBeGreaterThan(10);
    for (const item of data.potential_competitors) expect(SAME_GROUP_ROLES.has(item.ownership?.role ?? "independent_company")).toBe(false);
  });

  it("Lufthansa through the whole tool: Condor is not left out for its past owner", { timeout: 300_000 }, async () => {
    const data = await ask("Lufthansa");
    evidence.lufthansa_tool = {
      state: data.evidence_completeness?.state,
      listed: data.potential_competitors.map((item: any) => ({ name: item.name, role: item.ownership?.role })),
      left_out: data.left_out.map((item: any) => ({ name: item.name, wikidata_id: item.wikidata_id, reason: item.reason })),
    };
    console.log(JSON.stringify(evidence.lufthansa_tool, null, 1));
    expect(data.left_out.map((item: any) => item.wikidata_id)).not.toContain("Q312517");
    for (const item of data.left_out) expect(item.reason.length).toBeGreaterThan(10);
  });
});
