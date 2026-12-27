import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { clearIndustryCache } from "../src/providers/wikidata-industry";
import { clearWikipediaCache, getArticles, getFullText, isDescribedAsPast, removePastCompanies, withoutPronunciation } from "../src/providers/wikipedia";
import { analyseCompany } from "../src/tools/analyse-company";
import { findCompetitors, industryFromDescription } from "../src/tools/find-competitors";
import type { EvidenceCompleteness } from "../src/utils/completeness";
import { runTool } from "../src/utils/tool-result";
import { withStore } from "../src/utils/store";
import type { ChangeReport } from "../src/research/snapshot";

// These tests use made-up replies, so they are fast and never contact the real services.
const fetchMock = vi.fn<typeof fetch>();
const json = (data: unknown) => new Response(JSON.stringify(data));
const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });
const link = (id: string, prop: string, valueId: string, label: string) => ({
  item: entity(id),
  prop: { value: `http://www.wikidata.org/prop/direct/${prop}` },
  value: entity(valueId),
  valueLabel: { value: label },
});
const listed = (id: string, name: string, typeId: string, type: string, links: number) => ({
  item: entity(id),
  itemLabel: { value: name },
  prop: { value: "http://www.wikidata.org/prop/direct/P31" },
  industry: entity(typeId),
  industryLabel: { value: type },
  links: { value: String(links) },
});

/** Articles by Wikidata id. The article title is "Title Q1" and so on. */
function mockServices(options: {
  articles?: Record<string, string>;
  names?: { id: string; label: string; description?: string }[];
  facts?: ReturnType<typeof link>[];
  companies?: ReturnType<typeof listed>[];
  wikipediaDown?: boolean;
  /** Similar articles, most similar first, with the type each one has. */
  similar?: { id: string; name: string; typeId: string; type: string }[];
  /** Ids of companies whose articles link to Acme's, and the other way round. */
  linked?: string[];
  categorySearchDown?: boolean;
  /** Articles that name Acme as a rival, with the words around it. */
  callers?: { id: string; name: string; snippet: string }[];
  /** Wikidata's query for company traits fails. */
  traitsDown?: boolean;
  /** Wikidata's lookup of Wikipedia titles fails. */
  titlesDown?: boolean;
}) {
  const { articles = {}, names = [], facts = [], companies = [], wikipediaDown, similar = [], linked = [], categorySearchDown, callers = [], traitsDown, titlesDown } = options;
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const params = url.searchParams;
    if (url.hostname === "en.wikipedia.org") {
      if (wikipediaDown) return new Response("", { status: 429 });
      if (params.get("list") === "search") {
        const pages = callers.map(({ id, name }, index) => ({ title: name, index: index + 1, pageprops: { wikibase_item: id } }));
        // Like the real service, which leaves "pages" out when nothing is found.
        const search = callers.map(({ name, snippet }) => ({ title: name, snippet }));
        return json({ query: callers.length > 0 ? { search, pages } : { searchinfo: { totalhits: 0 }, search } });
      }
      if (params.get("prop") === "pageprops|description" && !params.has("generator")) {
        const pages = params.get("titles")!.split("|").map((title) => {
          const id = similar.find(({ name }) => name === title)?.id;
          return { title, pageprops: id ? { wikibase_item: id } : undefined };
        });
        return json({ query: { pages } });
      }
      if (params.get("generator") === "search") {
        const found = similar.map(({ id, name }, index) => ({ title: `${name} (company)`, index: index + 1, pageprops: { wikibase_item: id } }));
        return json({ query: { pages: found.reverse() } });
      }
      if (params.get("prop") === "links") {
        const fromAcme = params.get("titles") === "Title Q1";
        const ids = linked.map((id) => `Title ${id}`);
        return json({
          query: {
            pages: fromAcme
              ? [{ title: "Title Q1", links: ids.map((title) => ({ title })) }]
              : params.get("titles")!.split("|").map((title) => ({ title, links: ids.includes(title) ? [{ title: "Title Q1" }] : undefined })),
          },
        });
      }
      const pages = params.get("titles")!.split("|").map((title) => ({ title, extract: articles[title.replace("Title ", "")] }));
      return json({ query: { pages } });
    }
    if (params.get("action") === "wbgetentities" && params.get("props")?.startsWith("labels")) {
      const known = [...similar, ...callers.map(({ id }) => ({ id, typeId: "Q51", type: "snack company" }))];
      const ids = params.get("ids")!.split("|");
      return json({ entities: Object.fromEntries(ids.map((id) => [id, { labels: { en: { value: known.find(({ typeId }) => typeId === id)?.type ?? id } } }])) });
    }
    if (params.get("action") === "wbgetentities") {
      if (titlesDown) return new Response("", { status: 400 });
      const ids = params.get("ids")!.split("|");
      const links = ids.map((id) => [id, { sitelinks: articles[id] ? { enwiki: { title: `Title ${id}` } } : {} }]);
      return json({ entities: Object.fromEntries(links) });
    }
    // The traits query's second route, Wikidata's search index. For a failed traits query, it fails too.
    if (params.get("prop") === "cirrusdoc") {
      if (traitsDown) return new Response("", { status: 400 });
      const known = [...similar, ...callers.map(({ id }) => ({ id, typeId: "Q51", type: "snack company" }))];
      const pages = params.get("titles")!.split("|").map((title) => {
        const found = known.find(({ id }) => id === title);
        return found ? { title, cirrusdoc: [{ source: { statement_keywords: [`P31=${found.typeId}`], sitelink_count: 0 } }] } : { title, missing: true };
      });
      return json({ query: { pages } });
    }
    if (url.hostname === "query.wikidata.org") {
      const query = new URLSearchParams(String(init?.body)).get("query") ?? "";
      // The category search's second route goes through the query service. For a failed category search, it fails too.
      if (categorySearchDown && query.includes("?item wdt:P576 ?closed")) return new Response("", { status: 429 });
      if (query.includes("GROUP_CONCAT")) {
        if (traitsDown) return new Response("", { status: 400 });
        const rows = [...similar, ...callers.map(({ id }) => ({ id, typeId: "Q51", type: "snack company" }))].map(({ id, typeId, type }) => ({
          item: entity(id), prop: { value: "http://www.wikidata.org/prop/direct/P31" }, ids: { value: typeId }, labels: { value: type },
        }));
        return json({ results: { bindings: rows } });
      }
      if (query.includes("P2541")) return json({ results: { bindings: [] } });
      const rows = query.includes("?itemDescription") ? companies : facts;
      return json({ results: { bindings: rows.filter((row) => query.includes(`${row.item.value.split("/").pop()} `)) } });
    }
    if (params.get("action") === "wbsearchentities") {
      return json({ search: params.get("search") === "Acme" ? names : [{ id: "Q60", description: "type of company" }] });
    }
    if (categorySearchDown) return new Response("", { status: 429 });
    const wanted = params.get("srsearch") ?? "";
    const ids = companies.filter(({ industry }) => wanted.includes(industry.value.split("/").pop()!)).map(({ item }) => item.value.split("/").pop()!);
    return json({ query: { searchinfo: { totalhits: ids.length }, search: ids.map((title) => ({ title })) } });
  });
}

beforeEach(() => {
  clearWikidataCache();
  clearIndustryCache();
  clearWikipediaCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Wikipedia", () => {
  it("recognises companies described in the past tense", () => {
    for (const past of [
      "Tata SIA Airlines Limited, doing business as Vistara, was a full-service Indian airline.",
      "Go First, founded as GoAir, was an Indian low-cost airline.",
    ]) expect(isDescribedAsPast(past), past).toBe(true);
    for (const current of [
      "SpiceJet is an Indian low-cost airline. It was the largest in 2010.",
      "Acme, which was the first airline, is a holding company.",
      "Acme was founded in 1990. It is a retailer.",
      "",
    ]) expect(isDescribedAsPast(current), current).toBe(false);
  });

  it("removes pronunciation notes but keeps useful ones", () => {
    expect(withoutPronunciation("Adani Group (Hindi: [\u0259d\u032a]) is large (2025).")).toBe("Adani Group is large (2025).");
    expect(withoutPronunciation("Toyota (Japanese: \u30c8\u30e8\u30bf) is a carmaker (TYO: 7203).")).toBe("Toyota is a carmaker (TYO: 7203).");
  });

  it("cites the article and its licence, and remembers it", async () => {
    mockServices({ articles: { Q1: "Acme is a company." } });
    const article = (await getArticles(["Q1", "Q2"])).get("Q1");
    expect(article).toMatchObject({ summary: "Acme is a company.", source: { source_url: "https://en.wikipedia.org/wiki/Title_Q1" } });
    expect(article?.source.attribution).toContain("CC BY-SA 4.0");
    const requests = fetchMock.mock.calls.length;
    await getArticles(["Q1", "Q2"]);
    expect(fetchMock).toHaveBeenCalledTimes(requests);
  });

  it("says which part of the article a quote comes from", async () => {
    mockServices({ articles: { Q1: "Acme is a company." } });
    expect((await getArticles(["Q1"])).get("Q1")?.source.attribution).toContain("opening sentences, shortened");
    expect((await getFullText("Q1"))?.source.attribution).toBe('Wikipedia contributors, "Title Q1", full article. Licensed under CC BY-SA 4.0.');
  });

  it("removes nothing when Wikipedia cannot be reached, and says so", async () => {
    mockServices({ articles: { Q1: "Acme was a company." }, wikipediaDown: true });
    const result = await removePastCompanies([{ id: "Q1", name: "Acme" }]);
    expect(result).toMatchObject({ checked: false, current: [{ id: "Q1" }], leftOut: [] });
  });
});

describe("answers that use Wikipedia", () => {
  const YEAR = new Date().getUTCFullYear();

  it("summarises a company, and warns about a recent founding year or closure", async () => {
    mockServices({
      names: [{ id: "Q1", label: "Acme", description: "Indian company" }],
      facts: [link("Q1", "P31", "Q50", "business"), { ...link("Q1", "P571", "Q0", ""), value: { value: `${YEAR}-01-01` }, valueLabel: { value: `${YEAR}-01-01` } }],
      articles: { Q1: "Acme was a company." },
    });
    const result = await analyseCompany({ company_name: "Acme" });
    if (!("profile" in result) || !result.profile) throw new Error("Expected a profile");
    expect(result.wikipedia_summary).toMatchObject({ status: "found", data: "Acme was a company." });
    expect(result.profile.business_overview).toMatchObject({ data: { founded_year: YEAR, founded_note: expect.stringContaining("older") } });
    expect(result.limitations.join()).toContain("past tense");
  });

  it("compares a company's own service, and leaves out closed rivals", async () => {
    mockServices({
      names: [{ id: "Q1", label: "Acme, Inc." }],
      facts: [
        link("Q1", "P31", "Q50", "public company"),
        link("Q1", "P31", "Q51", "film distributor"),
        link("Q1", "P17", "Q30", "United States"),
        link("Q1", "P1056", "Q2", "Acme"),
        link("Q2", "P31", "Q53", "website"),
        link("Q2", "P31", "Q52", "video streaming service"),
      ],
      companies: [
        listed("Q3", "Old Studio", "Q51", "film distributor", 90),
        listed("Q4", "Stream Now", "Q52", "video streaming service", 10),
        listed("Q5", "Closed Stream", "Q52", "video streaming service", 20),
        listed("Q6", "Other Stream", "Q52", "video streaming service", 5),
      ],
      articles: { Q4: "Stream Now is a service.", Q5: "Closed Stream was a service." },
    });
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.potential_competitors.map(({ name, confidence }) => [name, confidence])).toEqual([
      ["Stream Now", "low"],
      ["Other Stream", "low"],
      ["Old Studio", "low"],
    ]);
    expect(result.potential_competitors[0]?.reason).toContain('same kind of service as Acme, Inc.: "video streaming service"');
    expect(result).toMatchObject({ left_out: [{ name: "Closed Stream", source: { source_name: "Wikipedia" } }] });
  });

  it("searches worldwide, with low confidence, when few similar services are in the same country", async () => {
    mockServices({
      names: [{ id: "Q1", label: "Acme" }, { id: "Q2", label: "Acme" }],
      facts: [link("Q1", "P31", "Q50", "public company"), link("Q1", "P17", "Q34", "Sweden"), link("Q2", "P31", "Q52", "music streaming service")],
      companies: [listed("Q4", "Rival", "Q52", "music streaming service", 10)],
    });
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.potential_competitors[0]).toMatchObject({ name: "Rival", confidence: "low", reason: expect.stringContaining("All countries") });
  });

  describe("similar articles", () => {
    const acme = {
      names: [{ id: "Q1", label: "Acme Foods" }],
      facts: [link("Q1", "P31", "Q50", "public company"), link("Q1", "P31", "Q51", "snack company"), link("Q1", "P17", "Q30", "United States")],
      articles: Object.fromEntries(["Q1", "Q3", "Q4", "Q5", "Q6", "Q7", "Q8"].map((id) => [id, "It is a company."])),
      similar: [
        { id: "Q4", name: "Acme", typeId: "Q50", type: "business" },
        { id: "Q5", name: "Some Person", typeId: "Q5000", type: "human" },
        { id: "Q6", name: "Big Fund", typeId: "Q6000", type: "venture capital firm" },
        { id: "Q7", name: "Alike", typeId: "Q50", type: "business" },
        { id: "Q8", name: "Alike Too", typeId: "Q50", type: "business" },
        { id: "Q3", name: "Real Rival", typeId: "Q51", type: "snack company" },
      ],
    };

    it("leaves out lookalikes, people, investors and the same group", async () => {
      mockServices({ ...acme, linked: ["Q8"] });
      const { potential_competitors } = await findCompetitors({ company_name: "Acme" });
      expect(potential_competitors.map(({ name, confidence }) => [name, confidence])).toEqual([
        ["Real Rival", "medium"],
      ]);
      expect(potential_competitors[0]?.reason).toContain('"snack company"');
    });

    it("still answers, with a warning, when the category search fails", async () => {
      mockServices({ ...acme, categorySearchDown: true });
      const result = await findCompetitors({ company_name: "Acme" });
      expect(result.potential_competitors).toHaveLength(1);
      // The category search runs on Wikidata, so Wikidata, and not Wikipedia, is named.
      expect(result.limitations.join()).toContain("Wikidata failed during the category search");
    });

    it("names Wikidata, and not Wikipedia, when Wikidata's traits query fails (mocked replies)", async () => {
      mockServices({ ...acme, traitsDown: true, companies: [listed("Q3", "Real Rival", "Q51", "snack company", 5)] });
      const reply = await runTool("find_competitors", () => findCompetitors({ company_name: "Acme" }));
      const result = reply.structuredContent as Awaited<ReturnType<typeof findCompetitors>> & { evidence_completeness: EvidenceCompleteness };
      expect(result.limitations.join()).toContain("Wikidata failed while finding similar companies");
      expect(result.limitations.join()).not.toContain("Wikipedia failed while finding similar companies");
      expect(result.evidence_completeness.state).toBe("INCOMPLETE");
      expect(result.evidence_completeness.failed_operations).toContainEqual(
        expect.objectContaining({ provider: "Wikidata", operation: "company traits (SPARQL)", failure: "unavailable" }),
      );
      expect(result.evidence_completeness.failed_operations.every(({ provider }) => provider === "Wikidata")).toBe(true);
    });

    it("names Wikidata when the lookup of Wikipedia titles fails, because that lookup runs on Wikidata (mocked replies)", async () => {
      mockServices({ ...acme, titlesDown: true, companies: [listed("Q3", "Real Rival", "Q51", "snack company", 5)] });
      const reply = await runTool("find_competitors", () => findCompetitors({ company_name: "Acme" }));
      const result = reply.structuredContent as { evidence_completeness: EvidenceCompleteness; limitations: string[] };
      expect(result.evidence_completeness.failed_operations).toContainEqual(
        expect.objectContaining({ provider: "Wikidata", operation: "Wikipedia title lookup" }),
      );
      expect(result.evidence_completeness.failed_operations.some(({ provider }) => provider === "Wikipedia")).toBe(false);
    });

    it("lists several failed providers at once, each with its operation (mocked replies)", async () => {
      mockServices({ ...acme, traitsDown: true, categorySearchDown: true, wikipediaDown: true, companies: [listed("Q3", "Real Rival", "Q51", "snack company", 5)] });
      const reply = await runTool("find_competitors", () => findCompetitors({ company_name: "Acme" }));
      // With the category search and similar articles both gone there is nothing to show, so the tool returns an error.
      // The error still names each provider and operation that failed.
      expect(reply.isError).toBe(true);
      const text = reply.content[0]?.text ?? "";
      // No answer at all: the data is unavailable. That is not the same as sources answering with nothing.
      expect(text).toContain("Evidence completeness: UNAVAILABLE.");
      expect(text).not.toContain("NO_RELIABLE_DATA");
      // The traits query never runs, because the similar-article search it depends on failed first.
      expect(text).not.toContain("company traits");
      expect(text).toMatch(/- Wikipedia, similar-article search: /);
      expect(text).toMatch(/- Wikidata, category search: /);
    });

    it("counts a subsidiary of another candidate once, under its owner, and says why (mocked replies; defect 3)", async () => {
      mockServices({
        ...acme,
        similar: [
          { id: "Q3", name: "Crunchy Corp", typeId: "Q51", type: "snack company" },
          { id: "Q9", name: "Munch", typeId: "Q51", type: "snack company" },
        ],
        articles: { ...acme.articles, Q9: "It is a company." },
        facts: [...acme.facts, link("Q9", "P749", "Q3", "Crunchy Corp"), link("Q3", "P355", "Q9", "Munch")],
        linked: ["Q3", "Q9"],
      });
      const result = await findCompetitors({ company_name: "Acme" });
      const byName = Object.fromEntries(result.potential_competitors.map((rival) => [rival.name, rival]));
      // Infiniti and Nissan took two places for one group, with the brand first: now the owner is listed once.
      expect(Object.keys(byName)).toEqual(["Crunchy Corp"]);
      expect(byName["Crunchy Corp"]?.brands_counted_here).toEqual([
        expect.objectContaining({ name: "Munch", wikidata_id: "Q9", basis: "Wikidata: Munch: parent organisation (P749) Crunchy Corp" }),
      ]);
      expect(result.left_out).toContainEqual(expect.objectContaining({ name: "Munch", wikidata_id: "Q9", reason: expect.stringContaining("counted once, under Crunchy Corp") }));
      expect(result.corporate_groups).toMatchObject({ independent_groups: 1, shared: [] });
    });

    it("does not report a failure when no article calls the company a rival (mocked replies)", async () => {
      mockServices({ ...acme, companies: [listed("Q3", "Real Rival", "Q51", "snack company", 5)] });
      const reply = await runTool("find_competitors", () => findCompetitors({ company_name: "Acme" }));
      const result = reply.structuredContent as { evidence_completeness: EvidenceCompleteness; limitations: string[] };
      expect(result.evidence_completeness.failed_operations).toEqual([]);
      expect(result.limitations.join()).not.toContain("failed");
    });

    it("says when Wikipedia could not help", async () => {
      mockServices({ ...acme, wikipediaDown: true, companies: [listed("Q3", "Real Rival", "Q51", "snack company", 5)] });
      const result = await findCompetitors({ company_name: "Acme" });
      expect(result.potential_competitors).toHaveLength(1);
      expect(result.limitations.join()).toContain("weaker than usual");
    });
  });

  it("finds Swiggy's real rivals, and not its neighbours, their parent company or foreign lookalikes", async () => {
    const business = (id: string, name: string) => ({ id, name, typeId: "Q50", type: "business" });
    mockServices({
      names: [{ id: "Q1", label: "Swiggy", description: "Indian food delivery company" }],
      facts: [link("Q1", "P31", "Q50", "business"), link("Q1", "P452", "Q52", "food delivery"), link("Q1", "P17", "Q668", "India")],
      similar: [business("Q2", "Rapido"), business("Q3", "Info Edge"), business("Q4", "Eternal Limited"), business("Q5", "DoorDash"), business("Q6", "Zomato"), business("Q7", "Blinkit")],
      linked: ["Q2", "Q3", "Q4", "Q5", "Q6", "Q7"],
      articles: {
        Q1: "Swiggy is an Indian online food ordering and delivery company. Swiggy competes primarily with Zomato in food delivery. Instamart ranks behind competitors Blinkit and Zepto.",
        Q2: "Rapido is an Indian bike taxi company, based in Bengaluru.",
        Q3: "Info Edge is an Indian technology company that runs job sites.",
        Q4: "Eternal Limited is an Indian holding company and the parent company of Zomato and Blinkit. It works in food delivery.",
        Q5: "DoorDash is an American company operating online food ordering and food delivery.",
        Q6: "Zomato is an Indian food delivery company. It is owned by Eternal Limited.",
        Q7: "Blinkit is an Indian quick-commerce company owned by Eternal Limited.",
      },
    });
    const result = await findCompetitors({ company_name: "Acme" });
    if (!("left_out" in result)) throw new Error("Expected results");
    expect(result.potential_competitors.map(({ name, confidence }) => [name, confidence])).toEqual([
      ["Zomato", "high"],
      ["Blinkit", "high"],
    ]);
    expect(result.potential_competitors[0]).toMatchObject({
      relationship: "stated_competitor",
      owned_by: "Eternal Limited",
      reason: expect.stringContaining("Swiggy competes primarily with Zomato"),
      evidence: { source_name: "Wikipedia" },
    });
    expect(result.similar_companies_elsewhere?.map(({ name }) => name)).toEqual(["DoorDash"]);
    expect(result.left_out).toMatchObject([{ name: "Eternal Limited", reason: expect.stringContaining("parent company of") }]);
  });

  it("finds a rival whose own article names this company", async () => {
    mockServices({
      names: [{ id: "Q1", label: "Acme, Inc." }],
      facts: [link("Q1", "P31", "Q51", "snack company"), link("Q1", "P17", "Q30", "United States")],
      articles: { Q1: "Acme is a company.", Q3: "Bright Snacks is a company.", Q4: "Robo is a company." },
      callers: [
        { id: "Q3", name: "Bright Snacks", snippet: 'Bright Snacks grew to compete with <span class="searchmatch">Acme</span> in 2010.' },
        { id: "Q4", name: "Robo", snippet: "Shops use its robots to compete with Acme." },
      ],
    });
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.potential_competitors.map(({ name }) => name)).toEqual(["Bright Snacks"]);
    expect(result.potential_competitors[0]).toMatchObject({ confidence: "high", reason: expect.stringContaining("compete with Acme in 2010") });
  });

  it("uses the description when no industry is listed, with low confidence", async () => {
    expect(industryFromDescription("Indian food delivery service")).toBe("food delivery");
    expect(industryFromDescription("business in Cardiff")).toBeNull();
    mockServices({
      names: [{ id: "Q1", label: "Acme", description: "Indian food delivery service" }],
      facts: [link("Q1", "P31", "Q50", "public company"), link("Q1", "P17", "Q668", "India")],
      companies: [listed("Q4", "Rival", "Q60", "food delivery", 10)],
    });
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.potential_competitors[0]).toMatchObject({ name: "Rival", confidence: "low" });
    expect(result.limitations.join()).toContain('"food delivery" was taken from its description');
  });

  describe("the same data always gives the same answer", () => {
    // Three airlines that are equal in every way, listed by Wikidata in name order.
    const setup = () =>
      mockServices({
        names: [{ id: "Q1", label: "Acme", description: "American airline" }],
        facts: [link("Q1", "P31", "Q51", "airline"), link("Q1", "P452", "Q52", "aviation"), link("Q1", "P17", "Q30", "United States")],
        companies: [listed("Q4", "Beta Air", "Q51", "airline", 5), listed("Q3", "Gamma Air", "Q51", "airline", 5), listed("Q2", "Zeta Air", "Q51", "airline", 5)],
        articles: {
          Q1: "Acme is an American airline flying passengers.",
          Q2: "Zeta Air is an American airline flying passengers.",
          Q3: "Gamma Air is an American airline flying passengers.",
          Q4: "Beta Air is an American airline flying passengers.",
        },
        linked: ["Q2", "Q3", "Q4"],
      });
    /** Wikidata returns rows and search results in no fixed order, so the test sends them the other way round. */
    const reverseWikidata = () => {
      const original = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (input, init) => {
        const reply = await original(input, init);
        if (!new URL(String(input)).hostname.endsWith("wikidata.org")) return reply;
        const data = (await reply.json()) as { results?: { bindings?: unknown[] }; query?: { search?: unknown[] } };
        data.results?.bindings?.reverse();
        data.query?.search?.reverse();
        return json(data);
      });
    };
    const withoutTimes = (value: unknown) => JSON.parse(JSON.stringify(value, (key, v) => (key === "retrieved_at" ? undefined : v)));

    it("breaks ties by Wikidata id, whatever order the rows arrive in", async () => {
      setup();
      const first = await findCompetitors({ company_name: "Acme" });
      clearWikidataCache();
      clearIndustryCache();
      clearWikipediaCache();
      setup();
      reverseWikidata();
      const second = await findCompetitors({ company_name: "Acme" });
      expect(first.potential_competitors.map(({ wikidata_id }) => wikidata_id)).toEqual(["Q2", "Q3", "Q4"]);
      expect(withoutTimes(second)).toEqual(withoutTimes(first));
      expect(first).toMatchObject({ completeness: "complete", search_details: { wikidata_ids: { company: "Q1", types: ["Q51"], countries: ["Q30"] }, sources_failed: [] } });
    });

    it("lists parts of one group once, such as BT Group and BT Consumer", async () => {
      mockServices({
        names: [{ id: "Q1", label: "Acme", description: "American airline" }],
        facts: [link("Q1", "P31", "Q51", "airline"), link("Q1", "P17", "Q30", "United States")],
        companies: [listed("Q2", "Beta Group", "Q51", "airline", 9), listed("Q3", "Beta Consumer", "Q51", "airline", 5), listed("Q4", "Gamma Air", "Q51", "airline", 5)],
        articles: {
          Q1: "Acme is an American airline flying passengers.",
          Q2: "Beta Group is an American airline flying passengers.",
          Q3: "Beta Consumer is an American airline flying passengers.",
          Q4: "Gamma Air is an American airline flying passengers.",
        },
        linked: ["Q2", "Q3", "Q4"],
      });
      const result = await findCompetitors({ company_name: "Acme" });
      expect(result.potential_competitors.map(({ name }) => name)).toEqual(["Beta Group", "Gamma Air"]);
    });

    it("says so when links between articles could not be checked, instead of quietly listing fewer", async () => {
      setup();
      const original = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (input, init) =>
        new URL(String(input)).searchParams.get("prop") === "links" ? new Response("", { status: 400 }) : original(input, init),
      );
      const result = await findCompetitors({ company_name: "Acme" });
      expect(result).toMatchObject({ completeness: "incomplete", search_details: { sources_failed: ["links between Wikipedia articles (Wikipedia)"] } });
      expect(result.limitations.join()).toContain("Wikipedia failed while checking links between Wikipedia articles");
    });
  });
});

describe("find_competitors: weaker candidates beyond the five listed (row 9)", () => {
  // Nine snack makers that share Acme's industry and link to its article both ways, but nothing more: weaker evidence.
  // Recorded on 2026-12-26 for PepsiCo, Mondelez scored 3.996 against 4.006 for the fifth and appeared nowhere.
  const inIndustry = (id: string, name: string, links: number) => ({ ...listed(id, name, "Q70", "snack food", links), prop: { value: "http://www.wikidata.org/prop/direct/P452" } });
  const makers = Array.from({ length: 9 }, (_, index) => ({ id: `Q${200 + index}`, name: `Snack Maker ${index + 1}` }));

  it("shows the next ones in further_candidates, marked as not checked for ownership, and counts every stage", async () => {
    mockServices({
      names: [{ id: "Q1", label: "Acme Foods" }],
      facts: [link("Q1", "P31", "Q50", "public company"), link("Q1", "P452", "Q70", "snack food"), link("Q1", "P17", "Q30", "United States")],
      companies: makers.map(({ id, name }, index) => inIndustry(id, name, 90 - index)),
      articles: { Q1: "Acme Foods is an American company that makes snacks.", ...Object.fromEntries(makers.map(({ id }) => [id, "It is a company."])) },
      linked: makers.map(({ id }) => id),
    });
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.potential_competitors.map(({ name, confidence }) => [name, confidence])).toEqual(makers.slice(0, 5).map(({ name }) => [name, "low"]));
    expect(result.further_candidates?.map(({ name, ownership_checked, ownership }) => [name, ownership_checked, ownership])).toEqual(makers.slice(5).map(({ name }) => [name, false, null]));
    expect(result.further_candidates?.map(({ rank }) => rank)).toEqual([6, 7, 8, 9]);
    expect(result.search_details?.candidate_counts).toMatchObject({
      found: 9, not_checked: 0, checked: 9, met_evidence_rules: 0, checked_with_weaker_evidence: 9, checked_without_evidence: 0,
      listed: 5, further_shown: 4, further_not_shown: 0, further_ownership_not_checked: 4,
    });
    expect(result.limitations.join(" ")).toContain("4 of those after the list may still belong to Acme Foods's group");
  });

  // PepsiCo on staging, 2026-12-27: Keurig Dr Pepper made 3 that met the rules, so the 15 with weaker evidence
  // (Kraft Heinz, Procter & Gamble, Mondelez, Nestlé and others) were shown nowhere. A short list now shows them after it.
  it("shows weaker candidates after a short list even when 3 or more met the rules, rated low and marked as weaker", async () => {
    const strong = makers.slice(0, 3);
    const weak = makers.slice(3);
    mockServices({
      names: [{ id: "Q1", label: "Acme Foods" }],
      facts: [link("Q1", "P31", "Q50", "public company"), link("Q1", "P452", "Q70", "snack food"), link("Q1", "P17", "Q30", "United States")],
      companies: makers.map(({ id, name }, index) => inIndustry(id, name, 90 - index)),
      articles: {
        Q1: "Acme Foods is an American company that makes potato chips.",
        ...Object.fromEntries(strong.map(({ id, name }) => [id, `${name} is an American company that makes potato chips.`])),
        ...Object.fromEntries(weak.map(({ id }) => [id, "It is a company."])),
      },
      linked: makers.map(({ id }) => id),
    });
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.potential_competitors.map(({ name }) => name)).toEqual(strong.map(({ name }) => name));
    expect(result.potential_competitors.every(({ confidence }) => confidence !== "low")).toBe(true);
    expect(result.further_candidates?.map(({ name }) => name)).toEqual(weak.map(({ name }) => name));
    expect(result.further_candidates?.every(({ confidence, weaker_evidence }) => confidence === "low" && weaker_evidence === true)).toBe(true);
    expect(result.further_candidates?.map(({ rank }) => rank)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(result.search_details?.candidate_counts).toMatchObject({ met_evidence_rules: 3, checked_with_weaker_evidence: 6, listed: 3, further_shown: 6, further_not_shown: 0 });
  });

  // P-08, end to end: the same question answered twice through the store, with the list the same and weaker candidates
  // appearing after it the second time. The change report must name them instead of saying no_change.
  it("reports further_candidates that appear after an unchanged list, through the stored answer (P-08)", async () => {
    const strong = makers.slice(0, 3);
    const weak = makers.slice(3);
    const values = new Map<string, string>();
    const kv = { get: async (key: string) => values.get(key) ?? null, put: async (key: string, value: string) => void values.set(key, value) };
    const askStored = async () => {
      const pending: Promise<unknown>[] = [];
      const result = await withStore({ kv, waitUntil: (task) => void pending.push(task) }, () => findCompetitors({ company_name: "Acme" }));
      await Promise.all(pending);
      return result as typeof result & { changes_since_previous_answer: ChangeReport };
    };
    const world = (companies: typeof makers) =>
      mockServices({
        names: [{ id: "Q1", label: "Acme Foods" }],
        facts: [link("Q1", "P31", "Q50", "public company"), link("Q1", "P452", "Q70", "snack food"), link("Q1", "P17", "Q30", "United States")],
        companies: companies.map(({ id, name }) => inIndustry(id, name, 90 - makers.findIndex((maker) => maker.id === id))),
        articles: {
          Q1: "Acme Foods is an American company that makes potato chips.",
          ...Object.fromEntries(strong.map(({ id, name }) => [id, `${name} is an American company that makes potato chips.`])),
          ...Object.fromEntries(weak.map(({ id }) => [id, "It is a company."])),
        },
        linked: companies.map(({ id }) => id),
      });
    world(strong);
    const first = await askStored();
    expect(first.further_candidates).toEqual([]);
    clearWikidataCache();
    clearIndustryCache();
    clearWikipediaCache();
    for (const key of [...values.keys()]) if (key.startsWith("wikidata:")) values.delete(key);
    world(makers);
    const second = await askStored();
    expect(second.potential_competitors.map(({ name }) => name)).toEqual(first.potential_competitors.map(({ name }) => name));
    const report = second.changes_since_previous_answer;
    expect(report.verdict).not.toBe("no_change");
    expect(report).toMatchObject({ result_changed: true, method_changed: false, entries_added: [], entries_removed: [] });
    expect(report.further_added.map(({ name }) => name)).toEqual(weak.map(({ name }) => name));
    expect(report.further_added.every(({ weaker_evidence }) => weaker_evidence)).toBe(true);
    for (const { name } of weak) expect(report.explanation).toContain(name);
  });

  it("still shows no weaker candidates once the list is full", async () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ id: `Q${300 + index}`, name: `Chip Maker ${index + 1}` }));
    mockServices({
      names: [{ id: "Q1", label: "Acme Foods" }],
      facts: [link("Q1", "P31", "Q50", "public company"), link("Q1", "P452", "Q70", "snack food"), link("Q1", "P17", "Q30", "United States")],
      companies: [...many, ...makers].map(({ id, name }, index) => inIndustry(id, name, 90 - index)),
      articles: {
        Q1: "Acme Foods is an American company that makes potato chips.",
        ...Object.fromEntries(many.map(({ id, name }) => [id, `${name} is an American company that makes potato chips.`])),
        ...Object.fromEntries(makers.map(({ id }) => [id, "It is a company."])),
      },
      linked: [...many, ...makers].map(({ id }) => id),
    });
    const result = await findCompetitors({ company_name: "Acme" });
    expect(result.potential_competitors).toHaveLength(10);
    expect(result.further_candidates?.map(({ name }) => name)).toEqual(many.slice(10).map(({ name }) => name));
    expect(result.further_candidates?.some(({ weaker_evidence }) => weaker_evidence)).toBe(false);
  });
});
