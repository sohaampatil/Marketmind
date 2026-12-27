import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { type Entity, rowsFromEntities } from "../src/providers/wikidata-entities";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { clearWikipediaCache } from "../src/providers/wikipedia";
import { withStore } from "../src/utils/store";
import { isControl, type OwnershipNode, resolveOwnership, SAME_GROUP_ROLES, shareOf } from "../src/research/ownership";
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

  it("counts a share above 50% as control, 50% only with a subsidiary statement, and never a minority, conflicting or missing share", () => {
    expect(isControl(shareOf([1]), "P127")).toBe(true);
    expect(isControl(shareOf([0.51]), "P127")).toBe(true);
    // Defect 1 (2026-12-21): a missing share was read as control, which left Suzuki out of Toyota's competitors.
    expect(isControl(shareOf(undefined), "P127")).toBe(false);
    expect(isControl(shareOf(undefined), "P355")).toBe(false);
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

  it("an owner statement with no share is not control unless the owned entry confirms it (defect 1)", async () => {
    const { results } = await resolveOwnership(toyota, [daihatsu, hino], noLookups);
    expect(results.get("Q27511")!.role).toBe("subsidiary");
    expect(results.get("Q867667")!.role).toBe("subsidiary");
    // Constructed: an owner statement with no share, and no parent or subsidiary statement. "Owned by" also lists
    // shareholders, so this is a holding of unknown size: listed, with the ownership marked unverified.
    const ownedOnly = node("Q900001", "Owned Only", { owners: [TOYOTA] });
    const owned = (await resolveOwnership(toyota, [ownedOnly], noLookups)).results.get("Q900001")!;
    expect(owned.role).toBe("ownership_unverified");
    expect(SAME_GROUP_ROLES.has(owned.role)).toBe(false);
    expect(owned.stakes).toEqual([expect.objectContaining({ holder: TOYOTA, share: { kind: "not_stated", values: [] }, evidence: expect.objectContaining({ statement: "Owned Only: owned by (P127) Toyota, share not stated" }) })]);
    expect(owned.explanation).toContain("control is not shown");
    // The same statement, confirmed by a parent-organisation statement on the owned entry: control.
    const confirmed = node("Q900004", "Owned And Parented", { owners: [TOYOTA], parents: [TOYOTA] });
    expect((await resolveOwnership(toyota, [confirmed], noLookups)).results.get("Q900004")!.role).toBe("subsidiary");
    // A brand is not held in part, so its owner statement is enough.
    const brand = node("Q900005", "A Brand", { owners: [TOYOTA], types: ["automobile brand"] });
    expect(SAME_GROUP_ROLES.has((await resolveOwnership(toyota, [brand], noLookups)).results.get("Q900005")!.role)).toBe(true);
  });

  it("a subsidiary statement with no share is unclear when the subsidiary names another parent (defect 5: ITA Airways)", async () => {
    // Recorded 2026-12-26: Lufthansa (Q9325) lists ITA Airways (Q108251249) as a subsidiary with no share; ITA's own
    // entry names the Government of Italy (Q3773971) as its parent. Lufthansa held 41% of ITA in December 2026.
    const lufthansa = node("Q9325", "Lufthansa", { subsidiaries: [link("Q108251249", "ITA Airways"), link("Q781770", "Austrian Airlines"), link("Q900006", "Silent Sub")] });
    const ita = node("Q108251249", "ITA Airways", { parents: [link("Q3773971", "Government of Italy")] });
    const austrian = node("Q781770", "Austrian Airlines", { parents: [link("Q9325", "Lufthansa")] });
    const silent = node("Q900006", "Silent Sub");
    const { results } = await resolveOwnership(lufthansa, [ita, austrian, silent], noLookups);
    expect(results.get("Q108251249")).toMatchObject({ role: "ownership_unclear", stakes: [{ holder: { id: "Q9325" }, share: { kind: "not_stated" } }] });
    expect(results.get("Q108251249")!.explanation).toContain("Government of Italy");
    expect(SAME_GROUP_ROLES.has(results.get("Q108251249")!.role)).toBe(false);
    expect(results.get("Q781770")!.role).toBe("subsidiary");
    // Recorded: SunExpress's own entry names Lufthansa as an owner with 49%, a joint venture: that contradicts a subsidiary
    // statement with no share, and does not confirm it.
    const listingSun = node("Q9325", "Lufthansa", { subsidiaries: [link("Q1137136", "SunExpress")] });
    const sun = node("Q1137136", "SunExpress", { owners: [link("Q9325", "Lufthansa"), link("Q4548", "Turkish Airlines")], shares: { owners: { Q9325: [0.49], Q4548: [0.499996] } } });
    const sunResult = (await resolveOwnership(listingSun, [sun], noLookups)).results.get("Q1137136")!;
    expect(sunResult.role).toBe("ownership_unclear");
    expect(sunResult.explanation).toContain("records Lufthansa's share as 49%");
    // As found on staging, 2026-12-26: its own entry also names Lufthansa Group, Lufthansa's own parent, as its parent.
    // The 49% still decides: it is a joint venture, not a subsidiary.
    const groupLufthansa = node("Q9325", "Lufthansa", { parents: [link("Q62589018", "Lufthansa Group")], subsidiaries: [link("Q1137136", "SunExpress")] });
    const sunInGroup = { ...sun, parents: [link("Q62589018", "Lufthansa Group")] };
    const sunInGroupResult = (await resolveOwnership(groupLufthansa, [sunInGroup], noLookups)).results.get("Q1137136")!;
    expect(sunInGroupResult.role).toBe("ownership_unclear");
    expect(sunInGroupResult.explanation).toContain("records Lufthansa's share as 49%");
    // A subsidiary statement that the subsidiary neither confirms nor contradicts stays control, and says so.
    expect(results.get("Q900006")).toMatchObject({ role: "subsidiary" });
    expect(results.get("Q900006")!.explanation).toContain("neither confirms nor contradicts");
  });

  it("a subsidiary whose own parent is the company's own parent belongs to the group (Brussels Airlines, found 2026-12-26)", async () => {
    // Recorded 2026-12-26: Lufthansa (Q9325) lists Brussels Airlines (Q153571) as a subsidiary with no share, and names
    // Lufthansa Group (Q62589018) as its own parent; Brussels Airlines' entry names Lufthansa Group as its parent too.
    const lufthansa = node("Q9325", "Lufthansa", { parents: [link("Q62589018", "Lufthansa Group")], subsidiaries: [link("Q153571", "Brussels Airlines"), link("Q108251249", "ITA Airways")] });
    const brussels = node("Q153571", "Brussels Airlines", { parents: [link("Q62589018", "Lufthansa Group")] });
    const ita = node("Q108251249", "ITA Airways", { parents: [link("Q3773971", "Government of Italy")] });
    const { results } = await resolveOwnership(lufthansa, [brussels, ita], noLookups);
    expect(SAME_GROUP_ROLES.has(results.get("Q153571")!.role)).toBe(true);
    expect(results.get("Q153571")!.explanation).not.toContain("does not agree");
    // A parent outside the group still contradicts the statement.
    expect(results.get("Q108251249")!.role).toBe("ownership_unclear");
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
  /** The company's short description, as the name search gives it. */
  description?: string;
  /** What the search in the rest of the company's region finds (a search that names France, Q142, among its countries). */
  regional?: { found: string[]; companies: object[] };
  /**
   * If given, the query service's reply to the regional search's descriptions cannot be read, so Wikidata's search
   * index answers it instead, with these statement keywords and names. Nothing else fails.
   */
  regionalIndex?: { keywords: Record<string, string[]>; names: Record<string, string> };
  /** If given, the traits query's reply cannot be read, so the search index answers it, with these statement keywords. */
  traitsIndex?: Record<string, string[]>;
  /** More names that the entity API gives on the index route. */
  indexNames?: Record<string, string>;
  /** Facts lookups (query service and entity API) that name any of these entries fail with a reply that cannot be read. */
  factsFailFor?: string[];
}

function mockWorld(world: World) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "query.wikidata.org") {
      const query = new URLSearchParams(String(init?.body)).get("query") ?? "";
      if (query.includes("?itemDescription") && world.regionalIndex && query.includes("wd:Q142")) return new Response("not a reply");
      if (query.includes("?itemDescription")) return json({ results: { bindings: world.regional && query.includes("wd:Q142") ? world.regional.companies : (world.companies ?? []) } });
      if (query.includes("GROUP_CONCAT") && world.traitsIndex) return new Response("not a reply");
      if (query.includes("GROUP_CONCAT")) return json({ results: { bindings: world.traits ?? [] } });
      if (world.factsFailFor?.some((id) => query.includes(`wd:${id} `) || query.includes(`wd:${id}}`))) return new Response("not a reply");
      return json({ results: { bindings: world.facts } });
    }
    if (url.searchParams.get("action") === "wbgetentities") {
      const ids = (url.searchParams.get("ids") ?? "").split("|");
      const names = { ...world.regionalIndex?.names, ...world.indexNames };
      if (url.searchParams.get("props")?.startsWith("claims") && world.factsFailFor?.some((id) => ids.includes(id))) return new Response("not a reply");
      if (url.searchParams.get("props")?.startsWith("labels")) return json({ entities: Object.fromEntries(ids.map((id) => [id, names[id] ? { labels: { en: { value: names[id] } } } : {}])) });
      return json({ entities: Object.fromEntries(ids.map((id) => [id, id === world.id ? { sitelinks: { enwiki: { title: world.name } } } : {}])) });
    }
    if (url.searchParams.get("prop") === "cirrusdoc") {
      const keywords = { ...world.regionalIndex?.keywords, ...world.traitsIndex };
      const pages = (url.searchParams.get("titles") ?? "").split("|").map((title) => (keywords[title] ? { title, cirrusdoc: [{ source: { statement_keywords: keywords[title], sitelink_count: 50 } }] } : { title, missing: true }));
      return json({ query: { pages } });
    }
    if (url.searchParams.get("action") === "wbsearchentities") {
      return json({ search: url.searchParams.get("search") === world.name ? [{ id: world.id, label: world.name, ...(world.description ? { description: world.description } : {}) }] : [] });
    }
    if (url.hostname === "en.wikipedia.org") {
      if (url.searchParams.get("gsrsearch")?.startsWith("morelike:")) {
        return json({ query: { pages: (world.similar ?? []).map(({ id, title }, index) => ({ title, index: index + 1, pageprops: { wikibase_item: id } })) } });
      }
      return json({});
    }
    const search = url.searchParams.get("srsearch") ?? "";
    const ids = search.includes("P297=") ? ["Q183"] : world.regional && search.includes("P17=Q142") ? world.regional.found : (world.found ?? []);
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
        // Toyota lists Daihatsu with no share in this recording, and Daihatsu's entry says nothing either way: it stays
        // in Toyota's group, and the reason says that it is not confirmed.
        expect.objectContaining({ name: "Daihatsu", reason: expect.stringContaining("Toyota: subsidiary (P355) Daihatsu, share not stated; Daihatsu's own entry neither confirms nor contradicts it") }),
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

  // Condor's lookups fail on purpose, and are retried with the real waits (http.ts), so this takes about 5 seconds: on
  // the original code too it ran 4.9 to 5.0 seconds, at the edge of the default 5-second limit.
  it("candidates that name the company as owner are checked before the shortlist, and a failed check is not COMPLETE", { timeout: 20_000 }, async () => {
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

describe("find_competitors: region, unclear ownership and further candidates (mocked from recorded statements)", () => {
  // Recorded 2026-12-26 from Wikidata: Lufthansa lists ITA Airways as a subsidiary with no share, and ITA's own entry
  // names the Government of Italy as its parent. Emirates is based in the United Arab Emirates (Q878).
  // The facts query gives each country's ISO code with it, which the region is worked out from.
  const withIso = (row: object, iso: string) => ({ ...row, iso: { value: iso } });
  const FACTS = [
    fact("Q9325", "P31", "Q46970", "airline"),
    withIso(fact("Q9325", "P17", "Q183", "Germany"), "DE"),
    fact("Q9325", "P749", "Q62589018", "Lufthansa Group"),
    fact("Q9325", "P355", "Q108251249", "ITA Airways"),
    fact("Q108251249", "P31", "Q46970", "airline"),
    fact("Q108251249", "P17", "Q38", "Italy"),
    fact("Q108251249", "P749", "Q3773971", "Government of Italy"),
    fact("Q131005", "P31", "Q46970", "airline"),
    fact("Q131005", "P17", "Q142", "France"),
    fact("Q312517", "P31", "Q46970", "airline"),
    fact("Q312517", "P17", "Q183", "Germany"),
  ];
  const world = (extra: Partial<World> = {}): World => ({
    name: "Lufthansa",
    id: "Q9325",
    description: "flag carrier of Germany",
    facts: FACTS,
    found: ["Q312517"],
    companies: [described("Q312517", "Condor", "Q46970", "airline", 60)],
    regional: { found: ["Q131005", "Q108251249"], companies: [described("Q131005", "Air France", "Q46970", "airline", 120), described("Q108251249", "ITA Airways", "Q46970", "airline", 50)] },
    similar: [{ id: "Q180432", title: "Emirates (airline)" }],
    traits: [trait("Q180432", "P31", "Q46970", "airline"), trait("Q180432", "P17", "Q878")],
    ...extra,
  });

  it("defect 4: lists a rival from the same region that only the regional search finds, beside a similar airline from another region", async () => {
    mockWorld(world());
    const { result } = await ask({ company_name: "Lufthansa" });
    const names = result.potential_competitors.map(({ name }) => name);
    expect(names).toContain("Air France");
    expect(names).toContain("Condor");
    // Emirates is not excluded for being outside Europe: a worldwide rival from another region may still be listed.
    expect(names).toContain("Emirates");
    const airFrance = result.potential_competitors.find(({ name }) => name === "Air France")!;
    expect(airFrance.ranking_signals).toMatchObject({ same_country: false, same_region: true });
    expect(airFrance.reason).toContain("Based in Europe, like Lufthansa.");
    expect(result.potential_competitors.find(({ name }) => name === "Emirates")!.reason).not.toContain("Based in Europe");
    expect(result.limitations.join(" ")).toContain("Companies based outside Europe take at most half the places");
  });

  describe("row 12: a candidate's region does not depend on which route answered the regional search", () => {
    // Air Algérie (Q406764), as Wikidata recorded it on 2026-12-26: country (P17) Algeria (Q262), preferred rank, and
    // France (Q142), normal rank, with an end time (P582). The query service reads only Algeria, so it is not in the
    // regional search's answer. The search index keeps both, with no rank, so through the index it matched France.
    const AIR_ALGERIE = "Q406764";
    const indexWorld = () => world({
      facts: [...FACTS, fact(AIR_ALGERIE, "P31", "Q46970", "airline"), withIso(fact(AIR_ALGERIE, "P17", "Q262", "Algeria"), "DZ")],
      regional: { found: ["Q131005", "Q108251249", AIR_ALGERIE], companies: [] },
      regionalIndex: {
        keywords: { Q131005: ["P31=Q46970", "P17=Q142"], Q108251249: ["P31=Q46970", "P17=Q38"], [AIR_ALGERIE]: ["P31=Q46970", "P17=Q262", "P17=Q142"] },
        names: { Q131005: "Air France", Q108251249: "ITA Airways", [AIR_ALGERIE]: "Air Algérie", Q46970: "airline" },
      },
    });
    const everyone = (result: Awaited<ReturnType<typeof ask>>["result"]) => [
      ...result.potential_competitors,
      ...(result.further_candidates ?? []),
      ...((result as { similar_companies_elsewhere?: { name: string }[] }).similar_companies_elsewhere ?? []),
    ] as { name: string; reason?: string; ranking_signals?: { same_region?: boolean } }[];

    it("Air Algérie is not counted as based in Europe because of its old France statement", async () => {
      mockWorld(indexWorld());
      const { result } = await ask({ company_name: "Lufthansa" });
      const all = everyone(result);
      // The index route was used, and the European airlines it found are still counted as European.
      expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).searchParams.get("prop") === "cirrusdoc")).toBe(true);
      expect(all.find(({ name }) => name === "Air France")?.ranking_signals).toMatchObject({ same_region: true });
      const airAlgerie = all.find(({ name }) => name === "Air Algérie");
      expect(airAlgerie, "Air Algérie is still accounted for, not dropped").toBeDefined();
      expect(airAlgerie!.ranking_signals?.same_region ?? false).toBe(false);
      expect(airAlgerie!.reason ?? "").not.toContain("Based in Europe");
      // Its current country, Algeria, was read, so nothing is reported as unread.
      expect(result.limitations.join(" ")).not.toMatch(/current country of/);
    });

    it("bug 3: the answer says which route answered, and a second answer by another route is not blamed on Wikidata", async () => {
      const values = new Map<string, string>();
      const kv = { get: async (key: string) => values.get(key) ?? null, put: async (key: string, value: string) => void values.set(key, value) };
      const askStored = async () => {
        const pending: Promise<unknown>[] = [];
        const answer = await withStore({ kv, waitUntil: (task) => void pending.push(task) }, () => ask({ company_name: "Lufthansa" }));
        await Promise.all(pending);
        return answer.result as typeof answer.result & { changes_since_previous_answer: { verdict: string; explanation: string; route_changes: { step: string }[]; changed_sources: string[] } };
      };
      const indexFacts = withIso(fact(AIR_ALGERIE, "P17", "Q262", "Algeria"), "DZ");
      // First by the query service, which does not find Air Algérie in the rest of Europe.
      mockWorld(world({ facts: [...FACTS, fact(AIR_ALGERIE, "P31", "Q46970", "airline"), indexFacts] }));
      const first = await askStored();
      expect((first.search_details as { retrieval_routes: Record<string, string> }).retrieval_routes["category search: rest of region"]).toBe("search: search_api; descriptions: query_service");
      clearWikidataCache();
      clearIndustryCache();
      clearWikipediaCache();
      // Stored Wikidata replies would answer for 24 hours, so they are removed; the kept answer (snapshot) stays.
      for (const key of [...values.keys()]) if (key.startsWith("wikidata:")) values.delete(key);
      // Then, the same Wikidata data, read through the search index.
      mockWorld(indexWorld());
      const second = await askStored();
      expect((second.search_details as { retrieval_routes: Record<string, string> }).retrieval_routes["category search: rest of region"]).toBe("search: search_api; descriptions: search_index");
      const report = second.changes_since_previous_answer;
      expect(report.route_changes.map(({ step }) => step)).toEqual(["category search: rest of region"]);
      expect(report.verdict).not.toBe("source_changed");
      expect(report.explanation).toContain("read by another route");
    });

    // Czech Airlines (Q192653), as Wikidata recorded it on 2026-12-27: country (P17) Czech Republic (Q213), preferred
    // rank, and Czechoslovakia (Q33946), normal rank with an end time. Czechoslovakia has no ISO code, so it is in no
    // region. The query service reads only the Czech Republic, so it counts as European there.
    const CZECH_AIRLINES = "Q192653";
    const CZECH_FACTS = [fact(CZECH_AIRLINES, "P31", "Q46970", "airline"), withIso(fact(CZECH_AIRLINES, "P17", "Q213", "Czech Republic"), "CZ")];
    const czechKeywords = ["P31=Q46970", "P17=Q213", "P17=Q33946"];

    it("bug 1: a European airline with an ended country outside Europe still counts as European through the index", async () => {
      mockWorld(world({
        facts: [...FACTS, ...CZECH_FACTS],
        regional: { found: ["Q131005", CZECH_AIRLINES], companies: [] },
        regionalIndex: { keywords: { Q131005: ["P31=Q46970", "P17=Q142"], [CZECH_AIRLINES]: czechKeywords }, names: { Q131005: "Air France", [CZECH_AIRLINES]: "Czech Airlines", Q46970: "airline" } },
      }));
      const { result } = await ask({ company_name: "Lufthansa" });
      const czech = everyone(result).find(({ name }) => name === "Czech Airlines");
      expect(czech, "Czech Airlines is accounted for").toBeDefined();
      expect(czech!.ranking_signals).toMatchObject({ same_region: true });
      expect(czech!.reason).toContain("Based in Europe, like Lufthansa.");
    });

    it("bug 1: the same holds for an airline found through Wikipedia whose traits come from the index", async () => {
      mockWorld(world({
        facts: [...FACTS, ...CZECH_FACTS],
        similar: [{ id: CZECH_AIRLINES, title: "Czech Airlines" }],
        traits: [],
        traitsIndex: { [CZECH_AIRLINES]: czechKeywords },
        indexNames: { [CZECH_AIRLINES]: "Czech Airlines", Q46970: "airline" },
      }));
      const { result } = await ask({ company_name: "Lufthansa" });
      const czech = everyone(result).find(({ name }) => name === "Czech Airlines");
      expect(czech, "Czech Airlines is accounted for").toBeDefined();
      expect(czech!.ranking_signals).toMatchObject({ same_region: true });
    });

    it("bug 1: if its current country cannot be read, it is kept, not counted as European, and the answer says so", async () => {
      mockWorld(world({
        facts: [...FACTS, ...CZECH_FACTS],
        regional: { found: ["Q131005", CZECH_AIRLINES], companies: [] },
        regionalIndex: { keywords: { Q131005: ["P31=Q46970", "P17=Q142"], [CZECH_AIRLINES]: czechKeywords }, names: { Q131005: "Air France", [CZECH_AIRLINES]: "Czech Airlines", Q46970: "airline" } },
        factsFailFor: [CZECH_AIRLINES],
      }));
      const { result } = await ask({ company_name: "Lufthansa" });
      const czech = everyone(result).find(({ name }) => name === "Czech Airlines");
      expect(czech, "Czech Airlines is kept").toBeDefined();
      expect(czech!.ranking_signals?.same_region ?? false).toBe(false);
      expect(result.limitations.join(" ")).toMatch(/current country of Czech Airlines could not be read/);
    });
  });

  describe("bug 2: a failed ownership lookup is not evidence of independence", () => {
    it("the row 12 run: the competitors' facts could not be loaded, so their ownership is unknown, and they are still listed", async () => {
      // Every candidate's facts query fails, on both routes, as in the INCOMPLETE run of row 12.
      mockWorld(world({ factsFailFor: ["Q131005", "Q312517", "Q180432"] }));
      const { result, completeness } = await ask({ company_name: "Lufthansa" });
      const listed = result.potential_competitors;
      for (const name of ["Air France", "Condor", "Emirates"]) {
        const entry = listed.find((candidate) => candidate.name === name);
        expect(entry, `${name} is still listed`).toBeDefined();
        expect(entry!.ownership).toMatchObject({ role: "ownership_unknown" });
        expect(entry!.ownership!.explanation).toMatch(/could not be loaded/);
      }
      expect(listed.some(({ ownership }) => ownership?.role === "independent_company")).toBe(false);
      expect(result.not_available).toContainEqual(expect.objectContaining({ item: "ownership", companies: expect.arrayContaining(["Air France", "Condor", "Emirates"]) }));
      expect(completeness.state).toBe("INCOMPLETE");
    });

    it("when the company's own owners could not be looked up, a candidate with an owner is unknown, and one with none stays independent", async () => {
      mockWorld(world({
        facts: [...FACTS, fact("Q180432", "P31", "Q46970", "airline"), fact("Q180432", "P17", "Q878", "United Arab Emirates"), fact("Q180432", "P749", "Q5958080", "Investment Corporation of Dubai")],
        // Lufthansa Group (Q62589018), Lufthansa's parent: its facts cannot be loaded, so Lufthansa's group is not known.
        factsFailFor: ["Q62589018"],
      }));
      const { result, completeness } = await ask({ company_name: "Lufthansa" });
      const roleOf = (name: string) => result.potential_competitors.find((candidate) => candidate.name === name)?.ownership?.role;
      expect(roleOf("Emirates")).toBe("ownership_unknown");
      expect(roleOf("Air France")).toBe("independent_company");
      expect(completeness.state).toBe("INCOMPLETE");
    });
  });

  it("defect 4: candidates from other regions take at most half the places, and the rest go to further_candidates", async () => {
    // Twelve airlines from the United Arab Emirates, and six from Spain that only the regional search finds. Wikipedia
    // finds every Gulf airline more like Lufthansa than the European ones, as it does for the real ones.
    const far = Array.from({ length: 12 }, (_, index) => ({ id: `Q${900200 + index}`, title: `Gulf Airline ${String.fromCharCode(65 + index)}` }));
    const near = Array.from({ length: 6 }, (_, index) => ({ id: `Q${900300 + index}`, title: `Iberian Airline ${String.fromCharCode(65 + index)}` }));
    mockWorld(world({
      facts: [...FACTS, ...near.flatMap(({ id }) => [fact(id, "P31", "Q46970", "airline"), withIso(fact(id, "P17", "Q29", "Spain"), "ES")])],
      regional: { found: near.map(({ id }) => id), companies: near.map(({ id, title }, index) => described(id, title, "Q46970", "airline", 100 - index)) },
      similar: [...far, ...near],
      traits: far.flatMap(({ id }) => [trait(id, "P31", "Q46970", "airline"), trait(id, "P17", "Q878")]),
    }));
    const { result } = await ask({ company_name: "Lufthansa" });
    const listed = result.potential_competitors.map(({ name }) => name);
    const gulf = listed.filter((name) => name.startsWith("Gulf Airline"));
    expect(listed).toHaveLength(10);
    expect(listed.filter((name) => name.startsWith("Iberian Airline"))).toHaveLength(6);
    expect(gulf.length).toBeLessThanOrEqual(5);
    // In order: the Gulf airlines most like Lufthansa are the ones listed.
    expect(gulf).toEqual(far.slice(0, gulf.length).map(({ title }) => title));
    // None is dropped unseen: the Gulf airlines that did not fit are in further_candidates, next in order, with their
    // ownership checked. Condor, rated low and so not ranked beside medium ones, follows, marked as not checked (row 9).
    const further = result.further_candidates ?? [];
    expect(further.map(({ name }) => name)).toEqual([...far.slice(gulf.length).map(({ title }) => title), "Condor"].slice(0, 10));
    expect(further.filter(({ name }) => name.startsWith("Gulf Airline")).every(({ ownership_checked }) => ownership_checked)).toBe(true);
    expect(further.find(({ name }) => name === "Condor")).toMatchObject({ confidence: "low", ownership_checked: false, ownership: null });
  });

  it("defect 5: ITA Airways is listed, not left out as a subsidiary, and its ownership is reported as a conflict", async () => {
    mockWorld(world());
    const { result, completeness } = await ask({ company_name: "Lufthansa" });
    expect((result.left_out ?? []).map(({ name }) => name)).not.toContain("ITA Airways");
    const ita = result.potential_competitors.find(({ name }) => name === "ITA Airways");
    expect(ita?.ownership).toMatchObject({ role: "ownership_unclear", stakes: [{ holder: { id: "Q9325" }, share: { kind: "not_stated" } }] });
    expect(ita?.ownership?.explanation).toContain("Government of Italy");
    expect(result.conflicts).toContainEqual(expect.objectContaining({ wikidata_id: "Q108251249" }));
    expect(completeness.state).toBe("CONFLICTING");
  });

  it("defect 6: candidates past the tenth are shown in further_candidates, in order, and none is dropped unseen", async () => {
    const many = Array.from({ length: 14 }, (_, index) => ({ id: `Q${900100 + index}`, name: `Airline ${String.fromCharCode(65 + index)}` }));
    mockWorld(world({
      facts: [...FACTS, ...many.flatMap(({ id }) => [fact(id, "P31", "Q46970", "airline"), fact(id, "P17", "Q183", "Germany")])],
      found: many.map(({ id }) => id),
      companies: many.map(({ id, name }, index) => described(id, name, "Q46970", "airline", 100 - index)),
      regional: { found: [], companies: [] },
      similar: [],
    }));
    const { result } = await ask({ company_name: "Lufthansa" });
    expect(result.potential_competitors).toHaveLength(10);
    const further = result.further_candidates ?? [];
    expect(further.map(({ rank }) => rank)).toEqual(further.map((_, index) => 11 + index));
    const accounted = new Set([...result.potential_competitors, ...further, ...(result.left_out ?? [])].map(({ wikidata_id }) => wikidata_id));
    for (const { id } of many) expect(accounted).toContain(id);
  });

  describe("find_competitors: every candidate found is accounted for (row 9)", () => {
    const airlines = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `Q${901000 + index}`, name: `Airline ${index + 1}` }));
    const worldOf = (many: { id: string; name: string }[]) => world({
      facts: [...FACTS, ...many.flatMap(({ id }) => [fact(id, "P31", "Q46970", "airline"), fact(id, "P17", "Q183", "Germany")])],
      found: many.map(({ id }) => id),
      companies: many.map(({ id, name }, index) => described(id, name, "Q46970", "airline", 1000 - index)),
      regional: { found: [], companies: [] },
      similar: [],
    });

    it("shows 10 further candidates past the ranked ones, marks those whose ownership was not checked, and counts the rest", async () => {
      // 35 airlines that all meet the evidence rules: more than the 20 checked for ownership and the 10 + 10 shown.
      const many = airlines(35);
      mockWorld(worldOf(many));
      const { result } = await ask({ company_name: "Lufthansa" });
      const further = result.further_candidates ?? [];
      expect(result.potential_competitors).toHaveLength(10);
      expect(further).toHaveLength(10);
      // Ranks 11 to 20 had their ownership checked, so these come first and are marked so.
      expect(further.every(({ ownership_checked }) => ownership_checked)).toBe(true);
      const counts = result.search_details!.candidate_counts!;
      expect(counts).toMatchObject({ found: 35, not_checked: 0, checked: 35, met_evidence_rules: 35, listed: 10, further_shown: 10, further_not_shown: 15, further_ownership_not_checked: 15 });
      // Each of the 35 is listed, shown after the list, left out with a reason, or counted as not shown.
      const shown = new Set([...result.potential_competitors, ...further, ...(result.left_out ?? [])].map(({ wikidata_id }) => wikidata_id));
      expect(many.filter(({ id }) => shown.has(id)).length + counts.further_not_shown).toBe(35);
      expect(result.limitations.join(" ")).toContain("15 more candidates that met the evidence rules are not shown: further_candidates shows the next 10 only.");
      expect(result.limitations.join(" ")).toContain("may still belong to Lufthansa's group (ownership_checked: false)");
    });

    it("says how many companies were found but not checked, when there are more than the limits allow", async () => {
      // 60 found: only the best 40 have their introductions read and are checked.
      mockWorld(worldOf(airlines(60)));
      const { result } = await ask({ company_name: "Lufthansa" });
      const counts = result.search_details!.candidate_counts!;
      expect(counts).toMatchObject({ found: 60, not_checked: 20, checked: 40 });
      expect(counts.listed + counts.further_shown + counts.further_not_shown).toBe(40);
      expect(result.search_details!.limits).toMatchObject({ further_candidates: 10, candidates_checked_for_ownership: 20, weaker_candidates_checked_for_ownership: 5 });
      expect(result.limitations.join(" ")).toContain("20 of the 60 companies found were not checked");
    });

    it("states no hidden candidates when nothing was cut", async () => {
      mockWorld(worldOf(airlines(4)));
      const { result } = await ask({ company_name: "Lufthansa" });
      expect(result.search_details!.candidate_counts).toMatchObject({ found: 4, not_checked: 0, further_not_shown: 0, further_ownership_not_checked: 0 });
      expect(result.limitations.join(" ")).not.toMatch(/candidates .*are not shown: further_candidates|companies found were not checked|ownership_checked: false|outside the market are not shown/);
    });
  });
});

describe("find_competitors: an owner statement with no share (defect 1, as recorded on 2026-12-21 08:12)", () => {
  it("Suzuki with 'owned by Toyota, share not stated' is listed, with its ownership unverified, and not left out", async () => {
    const facts = [
      fact("Q53268", "P31", "Q786820", "automobile manufacturer"),
      fact("Q53268", "P17", "Q17", "Japan"),
      fact("Q181642", "P31", "Q786820", "automobile manufacturer"),
      fact("Q181642", "P17", "Q17", "Japan"),
      fact("Q181642", "P127", "Q53268", "Toyota"),
    ];
    mockWorld({ name: "Toyota", id: "Q53268", facts, found: ["Q181642"], companies: [described("Q181642", "Suzuki Motor Corporation", "Q786820", "automobile manufacturer", 70)] });
    const { result } = await ask({ company_name: "Toyota" });
    expect((result.left_out ?? []).map(({ name }) => name)).not.toContain("Suzuki Motor Corporation");
    const suzuki = result.potential_competitors.find(({ name }) => name === "Suzuki Motor Corporation");
    expect(suzuki?.ownership).toMatchObject({ role: "ownership_unverified", stakes: [{ holder: { id: "Q53268" }, share: { kind: "not_stated" } }] });
    expect(result.not_available).toContainEqual(expect.objectContaining({ item: "ownership share", companies: ["Suzuki Motor Corporation"] }));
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
