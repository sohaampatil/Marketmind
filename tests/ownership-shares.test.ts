import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { type Entity, rowsFromEntities } from "../src/providers/wikidata-entities";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { clearWikipediaCache } from "../src/providers/wikipedia";
import { isControl, type OwnershipNode, resolveOwnership, shareOf } from "../src/research/ownership";
import { earlySuspects, findCompetitors } from "../src/tools/find-competitors";
import { evidenceCompleteness } from "../src/utils/completeness";
import { withRequestScope } from "../src/utils/request-scope";

// Regression tests for two defects found in staging validation on 20 December 2026:
// D1: an owner value from the second traits route (Wikidata's search index, which keeps past, lower-rank and deprecated
//     statements) silently removed Condor from Lufthansa's competitors, because Lufthansa owned Condor until 2009.
// D2: Toyota's 20% stake in Subaru Corporation was treated as ownership, so Subaru was left out of Toyota's competitors.
// Unless marked "constructed", the ids and statements are Wikidata's own, as fetched on 21 December 2026.

const link = (id: string, label: string) => ({ id, label });
const node = (id: string, name: string, extra: Partial<OwnershipNode> = {}): OwnershipNode => ({ id, name, types: [], parents: [], owners: [], subsidiaries: [], ...extra });
const noLookups = { facts: async () => [], byName: async () => new Map() };

const TOYOTA = link("Q53268", "Toyota");
const toyota = node("Q53268", "Toyota", { types: ["automobile manufacturer"], subsidiaries: [link("Q27511", "Daihatsu")] });
// Subaru Corporation (Q1051297): owned by (P127) Toyota, share (P1107) 0.20, beside three other holders of about 1-5%.
const subaruCorporation = node("Q1051297", "Subaru Corporation", {
  owners: [TOYOTA, link("Q6157874", "Japan Trustee Services Bank"), link("Q2882956", "Master Trust Bank of Japan"), link("Q17995863", "State Street")],
  shares: { owners: { Q53268: [0.2], Q6157874: [0.0533], Q2882956: [0.0131], Q17995863: [0.0127] } },
});
// Subaru (Q172741): parent organisation (P749) and owner (P127) Subaru Corporation, no share stated.
const subaru = node("Q172741", "Subaru", { parents: [link("Q1051297", "Subaru Corporation")], owners: [link("Q1051297", "Subaru Corporation")] });
// Mazda (Q35996): Toyota holds 5% (P127 with P1107 0.05).
const mazda = node("Q35996", "Mazda", { owners: [link("Q6157881", "Japan Trustee Services Bank"), TOYOTA], shares: { owners: { Q6157881: [0.063], Q53268: [0.05] } } });
// Daihatsu (Q27511): parent organisation (P749) and owner (P127) Toyota, no share stated; Toyota lists it as a subsidiary (P355).
const daihatsu = node("Q27511", "Daihatsu", { parents: [TOYOTA], owners: [TOYOTA] });
// Hino Motors (Q867667): parent organisation (P749) Toyota.
const hino = node("Q867667", "Hino Motors", { parents: [TOYOTA, link("Q136917918", "ARCHION")] });

describe("ownership shares", () => {
  it("reads full, majority, half, minority, missing and conflicting shares", () => {
    expect(shareOf([1])).toEqual({ kind: "full", values: [1] });
    expect(shareOf([0.955])).toEqual({ kind: "majority", values: [0.955] });
    expect(shareOf([0.51, 1])).toEqual({ kind: "majority", values: [0.51, 1] });
    expect(shareOf([0.5])).toEqual({ kind: "half", values: [0.5] });
    expect(shareOf([0.2])).toEqual({ kind: "minority", values: [0.2] });
    expect(shareOf([0.2, 0.25])).toEqual({ kind: "minority", values: [0.2, 0.25] });
    expect(shareOf(undefined)).toEqual({ kind: "not_stated", values: [] });
    expect(shareOf([])).toEqual({ kind: "not_stated", values: [] });
    expect(shareOf([0.3, 0.6])).toEqual({ kind: "conflicting", values: [0.3, 0.6] });
    expect(shareOf([0.5, 0.8])).toEqual({ kind: "conflicting", values: [0.5, 0.8] });
  });

  it("counts a share above 50% as control, 50% only with a subsidiary statement, and never a minority or conflicting share", () => {
    expect(isControl(shareOf([1]), "P127")).toBe(true);
    expect(isControl(shareOf([0.51]), "P127")).toBe(true);
    expect(isControl(shareOf(undefined), "P127")).toBe(true);
    expect(isControl(shareOf([0.5]), "P127")).toBe(false);
    expect(isControl(shareOf([0.5]), "P355")).toBe(true);
    expect(isControl(shareOf([0.2]), "P127")).toBe(false);
    expect(isControl(shareOf([0.2]), "P355")).toBe(false);
    expect(isControl(shareOf([0.3, 0.6]), "P127")).toBe(false);
  });
});

describe("D2: a minority stake is not ownership", () => {
  it("Toyota's 20% of Subaru Corporation does not make Subaru part of Toyota's group", async () => {
    const { results } = await resolveOwnership(toyota, [subaru, subaruCorporation], noLookups);
    for (const id of ["Q172741", "Q1051297"]) {
      const owned = results.get(id)!;
      expect(owned.role).toBe("minority_stake");
      expect(owned.explanation).not.toMatch(/belongs to Toyota/);
      expect(owned.explanation).toContain("Toyota holds 20% of Subaru Corporation");
      expect(owned.explanation).toContain("Subaru Corporation: owned by (P127) Toyota, share (P1107) 20%");
      expect(owned.stakes).toEqual([
        {
          holder: TOYOTA,
          held: link("Q1051297", "Subaru Corporation"),
          share: { kind: "minority", values: [0.2] },
          evidence: { source: "Wikidata", url: "https://www.wikidata.org/wiki/Q1051297", statement: "Subaru Corporation: owned by (P127) Toyota, share (P1107) 20%" },
        },
      ]);
    }
    // The chain up to Subaru Corporation is still shown, with its evidence.
    expect(results.get("Q172741")!.chain).toEqual([
      expect.objectContaining({ from: link("Q172741", "Subaru"), to: link("Q1051297", "Subaru Corporation"), basis: "verified" }),
    ]);
  });

  it("other minority stakes: Toyota's 5% of Mazda", async () => {
    const owned = (await resolveOwnership(toyota, [mazda], noLookups)).results.get("Q35996")!;
    expect(owned.role).toBe("minority_stake");
    expect(owned.stakes[0]!.share).toEqual({ kind: "minority", values: [0.05] });
  });

  it("majority ownership is control, and keeps its share", async () => {
    // Condor's owner since 2021 holds 51% (Wikidata: Condor Flugdienst, owned by (P127) Q124661869, share 0.51, preferred).
    const attestor = node("Q124661869", "Attestor");
    const condor = node("Q312517", "Condor", { owners: [link("Q124661869", "Attestor")], shares: { owners: { Q124661869: [0.51] } } });
    const owned = (await resolveOwnership(attestor, [condor], noLookups)).results.get("Q312517")!;
    expect(owned.role).toBe("subsidiary");
    expect(owned.chain[0]).toMatchObject({ share: { kind: "majority", values: [0.51] }, evidence: { statement: "Condor: owned by (P127) Attestor, share (P1107) 51%" } });
  });

  it("full ownership is control: Swisscom holds 100% of Vodafone Italy", async () => {
    const swisscom = node("Q499342", "Swisscom");
    const vodafoneItaly = node("Q4015982", "Vodafone Italy", { owners: [link("Q499342", "Swisscom")], shares: { owners: { Q499342: [1] } } });
    const owned = (await resolveOwnership(swisscom, [vodafoneItaly], noLookups)).results.get("Q4015982")!;
    expect(owned.role).toBe("subsidiary");
    expect(owned.chain[0]!.share).toEqual({ kind: "full", values: [1] });
  });

  it("an owner with no share stated still counts as owner, and the answer says the share is not stated", async () => {
    const { results } = await resolveOwnership(toyota, [daihatsu, hino], noLookups);
    expect(results.get("Q27511")!.role).toBe("subsidiary");
    expect(results.get("Q867667")!.role).toBe("subsidiary");
    // Constructed: an owner statement with no share, and no parent or subsidiary statement.
    const ownedOnly = node("Q900001", "Owned Only", { owners: [TOYOTA] });
    const owned = (await resolveOwnership(toyota, [ownedOnly], noLookups)).results.get("Q900001")!;
    expect(owned.role).toBe("subsidiary");
    expect(owned.chain[0]).toMatchObject({ share: { kind: "not_stated", values: [] }, evidence: { statement: "Owned Only: owned by (P127) Toyota, share not stated" } });
  });

  it("50% is not control on its own, but is with a parent-organisation or subsidiary statement (constructed)", async () => {
    const honda = node("Q9584", "Honda");
    const half = node("Q900002", "Joint Venture", { owners: [link("Q9584", "Honda")], shares: { owners: { Q9584: [0.5] } } });
    expect((await resolveOwnership(honda, [half], noLookups)).results.get("Q900002")).toMatchObject({ role: "minority_stake", stakes: [{ share: { kind: "half" } }] });
    const withParent = { ...half, parents: [link("Q9584", "Honda")] };
    expect((await resolveOwnership(honda, [withParent], noLookups)).results.get("Q900002")!.role).toBe("subsidiary");
    const listing = node("Q9584", "Honda", { subsidiaries: [link("Q900002", "Joint Venture")], shares: { subsidiaries: { Q900002: [0.5] } } });
    expect((await resolveOwnership(listing, [half], noLookups)).results.get("Q900002")!.role).toBe("subsidiary");
  });

  it("a subsidiary statement recorded with a minority share is a stake, not a subsidiary (constructed)", async () => {
    const listing = node("Q53268", "Toyota", { subsidiaries: [link("Q900003", "Affiliate")], shares: { subsidiaries: { Q900003: [0.2] } } });
    const owned = (await resolveOwnership(listing, [node("Q900003", "Affiliate")], noLookups)).results.get("Q900003")!;
    expect(owned.role).toBe("minority_stake");
    expect(owned.stakes[0]!.evidence.statement).toBe("Toyota: subsidiary (P355) Affiliate, share (P1107) 20%");
  });

  it("shares that disagree make ownership unclear, and are not used to leave a company out (constructed)", async () => {
    const unclear = node("Q900004", "Unclear", { owners: [TOYOTA], shares: { owners: { Q53268: [0.3, 0.6] } } });
    const owned = (await resolveOwnership(toyota, [unclear], noLookups)).results.get("Q900004")!;
    expect(owned.role).toBe("ownership_unclear");
    expect(owned.explanation).toContain("30% and 60%, which conflict");
  });
});

/** A statement as the entity API returns it. */
const time = (value: string) => ({ snaktype: "value", datavalue: { type: "time", value: { time: value } } });
const quantity = (amount: string, unit = "1") => ({ snaktype: "value", datavalue: { type: "quantity", value: { amount, unit } } });
const PERCENT = "http://www.wikidata.org/entity/Q11229";
const item = (id: string) => ({ snaktype: "value", datavalue: { type: "wikibase-entityid", value: { id } } });
type Snak = { snaktype: string; datavalue?: { type: string; value: unknown } };
const statement = (rank: string, value: string, qualifiers: Record<string, Snak[]> = {}) => ({ rank, mainsnak: item(value), qualifiers });

describe("D1: past and lower-rank owners never reach the facts used for ownership", () => {
  // Condor Flugdienst (Q312517), as recorded: Lufthansa owned it until 1997 (95.5%) and again until 2009 (24.9%).
  const condor: Entity = {
    id: "Q312517",
    claims: {
      P127: [
        statement("preferred", "Q124661869", { P1107: [quantity("+0.51")], P580: [time("+2021-07-00T00:00:00Z")] }),
        statement("normal", "Q9325", { P1107: [quantity("+0.955")], P580: [time("+1959-00-00T00:00:00Z")], P582: [time("+1997-00-00T00:00:00Z")] }),
        statement("normal", "Q2141800", { P580: [{ snaktype: "somevalue" }], P582: [{ snaktype: "somevalue" }] }),
        statement("normal", "Q9325", { P582: [time("+2009-00-00T00:00:00Z")], P1107: [quantity("+0.249")] }),
      ],
      P749: [statement("normal", "Q124661869")],
    },
  };
  // Vodafone Italy (Q4015982): Vodafone's statements are deprecated and ended in 2024; Swisscom holds 100% since 2024.
  const vodafoneItaly: Entity = {
    id: "Q4015982",
    claims: {
      P127: [
        statement("deprecated", "Q27963467", { P1107: [quantity("+1.0000")], P582: [time("+2024-00-00T00:00:00Z")] }),
        statement("normal", "Q499342", { P1107: [quantity("+1.0000")], P580: [time("+2024-00-00T00:00:00Z")] }),
      ],
      P749: [statement("deprecated", "Q122141", { P582: [time("+2024-00-00T00:00:00Z")] }), statement("normal", "Q644324", { P580: [time("+2024-00-00T00:00:00Z")] })],
    },
  };
  const owners = (entity: Entity) =>
    rowsFromEntities([entity.id!], { [entity.id!]: entity }, ["P127", "P749"], new Map(), Date.now()).map((row) => [
      row.prop.value.split("/").pop(),
      row.value.value.split("/").pop(),
      row.share ? `${row.share.value} ${row.shareUnit?.value.split("/").pop()}` : null,
    ]);

  it("Condor: only its current owner, with its 51% share; Lufthansa's ended statements are not there", () => {
    expect(owners(condor)).toEqual([["P127", "Q124661869", "0.51 Q199"], ["P749", "Q124661869", null]]);
  });

  it("Vodafone Italy: deprecated owner and parent statements are not there", () => {
    expect(owners(vodafoneItaly)).toEqual([["P127", "Q499342", "1 Q199"], ["P749", "Q644324", null]]);
  });

  it("Suzuki: a share recorded in percent keeps its unit, so 4.94 is read as 4.94%, not as 494%", () => {
    // Suzuki Motor Corporation (Q181642): owned by (P127) Toyota, share (P1107) 4.94, unit percent (Q11229).
    const suzuki: Entity = { id: "Q181642", claims: { P127: [statement("normal", "Q53268", { P1107: [quantity("+4.94", PERCENT)] })] } };
    expect(owners(suzuki)).toEqual([["P127", "Q53268", "4.94 Q11229"]]);
  });
});

// The whole tool, with Wikidata and Wikipedia replies made up from the statements above.
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));
const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });
/** A facts row. A share is a fraction (unit Q199, the number one) unless a unit is given. */
const fact = (id: string, prop: string, valueId: string, label: string, share?: string, unit = "Q199") => ({
  item: entity(id),
  prop: { value: `http://www.wikidata.org/prop/direct/${prop}` },
  value: entity(valueId),
  valueLabel: { value: label },
  ...(share ? { share: { value: share }, shareUnit: entity(unit) } : {}),
});
const trait = (id: string, prop: string, ids: string, labels?: string) => ({
  item: entity(id),
  prop: { value: `http://www.wikidata.org/prop/direct/${prop}` },
  ids: { value: ids },
  ...(labels ? { labels: { value: labels } } : {}),
});
const described = (id: string, name: string, kindId: string, kind: string, links: number) => ({
  prop: { value: "http://www.wikidata.org/prop/direct/P31" },
  industry: entity(kindId),
  item: entity(id),
  itemLabel: { value: name },
  industryLabel: { value: kind },
  links: { value: String(links) },
});

interface World {
  name: string;
  id: string;
  facts: object[];
  companies?: object[];
  found?: string[];
  similar?: { id: string; title: string }[];
  traits?: object[];
}

function mockWorld(world: World) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "query.wikidata.org") {
      const query = new URLSearchParams(String(init?.body)).get("query") ?? "";
      if (query.includes("?itemDescription")) return json({ results: { bindings: world.companies ?? [] } });
      if (query.includes("GROUP_CONCAT")) return json({ results: { bindings: world.traits ?? [] } });
      return json({ results: { bindings: world.facts } });
    }
    if (url.searchParams.get("action") === "wbgetentities") {
      const ids = (url.searchParams.get("ids") ?? "").split("|");
      return json({ entities: Object.fromEntries(ids.map((id) => [id, id === world.id ? { sitelinks: { enwiki: { title: world.name } } } : {}])) });
    }
    if (url.searchParams.get("action") === "wbsearchentities") {
      return json({ search: url.searchParams.get("search") === world.name ? [{ id: world.id, label: world.name }] : [] });
    }
    if (url.hostname === "en.wikipedia.org") {
      if (url.searchParams.get("gsrsearch")?.startsWith("morelike:")) {
        return json({ query: { pages: (world.similar ?? []).map(({ id, title }, index) => ({ title, index: index + 1, pageprops: { wikibase_item: id } })) } });
      }
      return json({});
    }
    const ids = url.searchParams.get("srsearch")?.includes("P297=") ? ["Q183"] : (world.found ?? []);
    return json({ query: { searchinfo: { totalhits: ids.length }, search: ids.map((title) => ({ title })) } });
  });
}

beforeEach(() => {
  clearWikidataCache();
  clearIndustryCache();
  clearWikipediaCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const ask = (input: Parameters<typeof findCompetitors>[0]) =>
  withRequestScope(async () => {
    const result = await findCompetitors(input);
    return { result, completeness: evidenceCompleteness("find_competitors", result as unknown as Record<string, unknown>) };
  });

describe("find_competitors regressions (mocked from recorded statements)", () => {
  const LUFTHANSA = [
    fact("Q9325", "P31", "Q46970", "airline"),
    fact("Q9325", "P17", "Q183", "Germany"),
    fact("Q9325", "P749", "Q62589018", "Lufthansa Group"),
    // Condor's current facts, best rank and not ended: only its 51% owner.
    fact("Q312517", "P31", "Q46970", "airline"),
    fact("Q312517", "P17", "Q183", "Germany"),
    fact("Q312517", "P127", "Q124661869", "Attestor", "0.51"),
    fact("Q312517", "P749", "Q124661869", "Attestor"),
  ];
  // What the search index gives as Condor's traits: every owner statement, ended ones included, so Lufthansa is there.
  const CONDOR_TRAITS_FROM_INDEX = [
    trait("Q312517", "P31", "Q46970", "airline"),
    trait("Q312517", "P17", "Q183"),
    trait("Q312517", "P127", "Q124661869 Q2141800 Q9325"),
    trait("Q312517", "P749", "Q124661869"),
    trait("Q312517", "P1454", "Q460178"),
  ];

  it("D1: Condor is not removed from Lufthansa's competitors because Lufthansa owned it until 2009", async () => {
    mockWorld({ name: "Lufthansa", id: "Q9325", facts: LUFTHANSA, found: ["Q9325"], similar: [{ id: "Q312517", title: "Condor (airline)" }], traits: CONDOR_TRAITS_FROM_INDEX });
    const { result } = await ask({ company_name: "Lufthansa" });
    const condor = result.potential_competitors.find(({ wikidata_id }) => wikidata_id === "Q312517");
    expect(condor).toMatchObject({ name: "Condor", ownership: { role: "independent_company" } });
    expect((result.left_out ?? []).map(({ name }) => name)).not.toContain("Condor");
  });

  it("D1: a company that the current facts show the group controls is left out, with the reason and the statement", async () => {
    const facts = [...LUFTHANSA.slice(0, 3), fact("Q312517", "P31", "Q46970", "airline"), fact("Q312517", "P127", "Q9325", "Lufthansa", "0.955")];
    mockWorld({ name: "Lufthansa", id: "Q9325", facts, found: ["Q9325"], similar: [{ id: "Q312517", title: "Condor (airline)" }], traits: CONDOR_TRAITS_FROM_INDEX });
    const { result } = await ask({ company_name: "Lufthansa" });
    expect(result.potential_competitors.map(({ name }) => name)).not.toContain("Condor");
    expect((result.left_out ?? [])).toContainEqual(
      expect.objectContaining({
        name: "Condor",
        wikidata_id: "Q312517",
        reason: "It belongs to Lufthansa: Condor → Lufthansa (Wikidata: Condor: owned by (P127) Lufthansa, share (P1107) 95.5%).",
        source: expect.objectContaining({ source_url: "https://www.wikidata.org/wiki/Q312517" }),
        ownership_chain: [expect.objectContaining({ share: { kind: "majority", values: [0.955] } })],
      }),
    );
  });

  const TOYOTA_FACTS = [
    fact("Q53268", "P31", "Q786820", "automobile manufacturer"),
    fact("Q53268", "P17", "Q17", "Japan"),
    fact("Q53268", "P355", "Q27511", "Daihatsu"),
    fact("Q1051297", "P31", "Q786820", "automobile manufacturer"),
    fact("Q1051297", "P17", "Q17", "Japan"),
    fact("Q1051297", "P127", "Q53268", "Toyota", "0.20"),
    fact("Q1051297", "P127", "Q6157874", "Japan Trustee Services Bank", "0.0533"),
    fact("Q35996", "P31", "Q786820", "automobile manufacturer"),
    fact("Q35996", "P17", "Q17", "Japan"),
    fact("Q35996", "P127", "Q53268", "Toyota", "0.05"),
    fact("Q867667", "P31", "Q786820", "automobile manufacturer"),
    fact("Q867667", "P17", "Q17", "Japan"),
    fact("Q867667", "P749", "Q53268", "Toyota"),
    // Suzuki records its holders in percent (unit Q11229): Toyota 4.94.
    fact("Q181642", "P31", "Q786820", "automobile manufacturer"),
    fact("Q181642", "P17", "Q17", "Japan"),
    fact("Q181642", "P127", "Q53268", "Toyota", "4.94", "Q11229"),
  ];
  const TOYOTA_LIST = [
    described("Q1051297", "Subaru Corporation", "Q786820", "automobile manufacturer", 60),
    described("Q35996", "Mazda", "Q786820", "automobile manufacturer", 90),
    described("Q867667", "Hino Motors", "Q786820", "automobile manufacturer", 40),
    described("Q27511", "Daihatsu", "Q786820", "automobile manufacturer", 50),
    described("Q181642", "Suzuki Motor Corporation", "Q786820", "automobile manufacturer", 70),
    described("Q53268", "Toyota", "Q786820", "automobile manufacturer", 99),
  ];
  const toyotaWorld = (facts: object[]): World => ({ name: "Toyota", id: "Q53268", facts, companies: TOYOTA_LIST, found: ["Q1051297", "Q35996", "Q867667", "Q27511", "Q181642", "Q53268"] });

  it("D2: Subaru Corporation is listed as Toyota's competitor, with Toyota's 20% shown as a minority stake", async () => {
    mockWorld(toyotaWorld(TOYOTA_FACTS));
    const { result, completeness } = await ask({ company_name: "Toyota" });
    const subaru = result.potential_competitors.find(({ wikidata_id }) => wikidata_id === "Q1051297");
    expect(subaru?.ownership).toMatchObject({ role: "minority_stake", stakes: [{ holder: TOYOTA, share: { kind: "minority", values: [0.2] } }] });
    expect(subaru?.ownership?.explanation).not.toMatch(/belongs to Toyota/);
    expect(result.potential_competitors.find(({ name }) => name === "Mazda")?.ownership?.role).toBe("minority_stake");
    // 4.94 in percent is 4.94%: a minority stake, so Suzuki is listed.
    expect(result.potential_competitors.find(({ name }) => name === "Suzuki Motor Corporation")?.ownership).toMatchObject({ role: "minority_stake", stakes: [{ share: { kind: "minority", values: [0.0494] } }] });
    // Toyota's controlled companies are left out, each with its reason.
    expect((result.left_out ?? [])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Daihatsu", reason: "Wikidata lists it as a subsidiary (P355) of Toyota." }),
        expect.objectContaining({ name: "Hino Motors", reason: expect.stringContaining("Hino Motors: parent organisation (P749) Toyota") }),
      ]),
    );
    expect((result.left_out ?? []).map(({ name }) => name)).not.toContain("Subaru Corporation");
    expect(completeness.state).toBe("COMPLETE");
  });

  it("every company of the right kind is either listed or left out with a reason", async () => {
    mockWorld(toyotaWorld(TOYOTA_FACTS));
    const { result } = await ask({ company_name: "Toyota" });
    const accounted = new Set([...result.potential_competitors.map(({ wikidata_id }) => wikidata_id), ...(result.left_out ?? []).map(({ wikidata_id }) => wikidata_id)]);
    for (const id of ["Q1051297", "Q35996", "Q867667", "Q27511", "Q181642"]) expect(accounted).toContain(id);
    for (const entry of (result.left_out ?? [])) {
      expect(entry.reason.length).toBeGreaterThan(10);
      expect(entry.source.source_url).toMatch(/^https:\/\//);
    }
  });

  it("conflicting shares keep the company listed, and the answer is CONFLICTING, not COMPLETE (constructed shares)", async () => {
    const facts = TOYOTA_FACTS.map((row) => row).concat([fact("Q1051297", "P127", "Q53268", "Toyota", "0.60")]);
    mockWorld(toyotaWorld(facts));
    const { result, completeness } = await ask({ company_name: "Toyota" });
    expect(result.potential_competitors.find(({ name }) => name === "Subaru Corporation")?.ownership?.role).toBe("ownership_unclear");
    expect(result.conflicts).toEqual([expect.objectContaining({ wikidata_id: "Q1051297", detail: expect.stringContaining("20% and 60%, which conflict") })]);
    expect(completeness.state).toBe("CONFLICTING");
  });

  it("when the company's own owners cannot be looked up, the answer is not COMPLETE", async () => {
    mockWorld({ ...toyotaWorld(TOYOTA_FACTS), facts: [...TOYOTA_FACTS, fact("Q53268", "P749", "Q900009", "Toyota Holding (constructed)")] });
    const working = fetchMock.getMockImplementation()!;
    let factsAsked = 0;
    fetchMock.mockImplementation(async (input, init) => {
      const query = new URLSearchParams(String(init?.body)).get("query") ?? "";
      // The facts of Toyota's parent fail on both routes.
      if (query.includes("wd:Q900009") || String(input).includes("Q900009")) return new Response("", { status: 500 });
      if (query.includes("BestRank")) factsAsked += 1;
      return working(input, init);
    });
    const { result, completeness } = await ask({ company_name: "Toyota" });
    expect(factsAsked).toBeGreaterThan(0);
    expect(result.completeness).toBe("incomplete");
    expect(completeness.state).not.toBe("COMPLETE");
  });

  it("candidates that name the company as owner are checked before the shortlist, and a failed check is not COMPLETE", async () => {
    mockWorld({ name: "Lufthansa", id: "Q9325", facts: LUFTHANSA, found: ["Q9325"], similar: [{ id: "Q312517", title: "Condor (airline)" }], traits: CONDOR_TRAITS_FROM_INDEX });
    const working = fetchMock.getMockImplementation()!;
    // Condor's facts fail on both routes, so its owner from the index can be neither confirmed nor ruled out.
    fetchMock.mockImplementation(async (input, init) => {
      const query = new URLSearchParams(String(init?.body)).get("query") ?? "";
      if ((query.includes("BestRank") && query.includes("wd:Q312517")) || (String(input).includes("wbgetentities") && String(input).includes("Q312517"))) return new Response("", { status: 500 });
      return working(input, init);
    });
    const { result, completeness } = await ask({ company_name: "Lufthansa" });
    // Not left out on the index's word alone.
    expect((result.left_out ?? []).map(({ name }) => name)).not.toContain("Condor");
    expect(result.search_details?.sources_failed).toContainEqual(expect.stringContaining("ownership of candidates that name Lufthansa or its parent as an owner"));
    expect(result.completeness).toBe("incomplete");
    expect(completeness.state).not.toBe("COMPLETE");
  });
});

describe("early ownership check: which candidates are checked before the shortlist", () => {
  const candidate = (id: string, ownerIds: string[] = []) => ({ id, ownerIds });
  it("takes those naming the company or its parent as owner, counting only the others toward the 45 checked", () => {
    const others = Array.from({ length: 50 }, (_, index) => candidate(`Q${1000 + index}`));
    // Brands spread through the ranking: the one after the 45th other candidate is outside the window and not checked.
    const sorted = [candidate("QA", ["Q1"]), ...others.slice(0, 20), candidate("QB", ["Q2"]), ...others.slice(20, 45), candidate("QC", ["Q1"]), ...others.slice(45)];
    expect(earlySuspects(sorted, ["Q1", "Q2"]).map(({ id }) => id)).toEqual(["QA", "QB"]);
    // Other owners, past or present, are not the company's group, so they are not suspects.
    expect(earlySuspects([candidate("QD", ["Q9"]), ...others], ["Q1"])).toEqual([]);
  });
  it("checks at most 15", () => {
    const brands = Array.from({ length: 20 }, (_, index) => candidate(`Q${2000 + index}`, ["Q1"]));
    expect(earlySuspects(brands, ["Q1"])).toHaveLength(15);
  });
});
