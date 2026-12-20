import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearWikidataCache } from "../src/providers/wikidata";
import { matchCountry, pickWebsite, searchCompany } from "../src/tools/search-company";
import { fetchJson } from "../src/utils/http";
import { runTool } from "../src/utils/tool-result";
import { cleanText, companyNameSchema } from "../src/utils/validation";

// These tests use made-up replies, so they are fast and never contact Wikidata.
const fetchMock = vi.fn<typeof fetch>();

const json = (data: unknown) => new Response(JSON.stringify(data));
const row = (id: string, prop: string, value: string, iso?: string) => ({
  item: { value: `http://www.wikidata.org/entity/${id}` },
  prop: { value: `http://www.wikidata.org/prop/direct/${prop}` },
  value: { value },
  valueLabel: { value },
  ...(iso ? { iso: { value: iso } } : {}),
});

function mockWikidata(search: object[], rows: object[]) {
  fetchMock.mockResolvedValueOnce(json({ search }));
  fetchMock.mockResolvedValueOnce(json({ results: { bindings: rows } }));
}

const SEARCH = [
  { id: "Q1", label: "Acme Prize", description: "award" },
  { id: "Q2", label: "Acme Ltd", description: "Indian company" },
  { id: "Q3", label: "Acme Inc", description: "American company" },
  { id: "Q4", label: "Acme Unknown" },
];
const ROWS = [
  row("Q1", "P31", "award"),
  row("Q2", "P31", "business"),
  row("Q2", "P17", "India", "IN"),
  row("Q2", "P856", "https://acme.example/in/"),
  row("Q2", "P856", "https://acme.example"),
  row("Q2", "P571", "1981-07-02T00:00:00Z"),
  row("Q2", "P452", "Q999"),
  row("Q3", "P31", "public company"),
  row("Q3", "P17", "United States", "US"),
  row("Q4", "P1454", "private limited company"),
];

beforeEach(() => {
  clearWikidataCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("search_company", () => {
  it("returns companies, leaves out other things and reports missing details", async () => {
    mockWikidata(SEARCH, ROWS);
    const result = await searchCompany({ company_name: "Acme" });
    expect(result.status).toBe("found");
    expect(result.results.map((r) => r.company_name)).toEqual(["Acme Ltd", "Acme Inc", "Acme Unknown"]);
    expect(result.results[0]).toMatchObject({ website: "https://acme.example", founded_year: "1981", industry: [] });
    expect(result.results[0]?.missing_information).toContain("industry");
  });

  it("gives every result a complete citation", async () => {
    mockWikidata(SEARCH, ROWS);
    const { results } = await searchCompany({ company_name: "Acme" });
    expect(results.length).toBeGreaterThan(0);
    for (const { source, identifiers } of results) {
      expect(source.source_name).toBe("Wikidata");
      expect(source.source_url).toBe(`https://www.wikidata.org/wiki/${identifiers.wikidata}`);
      expect(Number.isNaN(Date.parse(source.retrieved_at))).toBe(false);
      expect(source.data_type).not.toBe("");
      expect(source.evidence_status).toBe("source_derived");
    }
  });

  it("filters by country and ranks confirmed matches above unknown ones", async () => {
    mockWikidata([...SEARCH].reverse(), ROWS);
    const { results } = await searchCompany({ company_name: "Acme", country: "India" });
    expect(results.map((r) => r.company_name)).toEqual(["Acme Ltd", "Acme Unknown"]);
    expect(results[1]?.notes.join()).toContain("could not be checked");
  });

  it("puts the best-known company first, with a boost for an exact name", async () => {
    const order = async (entries: [string, string, number][]) => {
      clearWikidataCache();
      mockWikidata(
        entries.map(([id, label]) => ({ id, label })),
        entries.map(([id, , pages]) => ({ ...row(id, "P31", "business"), pages: { value: String(pages) } })),
      );
      return (await searchCompany({ company_name: "Dell" })).results.map((r) => r.company_name);
    };
    expect(await order([["Q1", "Dell Publishing", 12], ["Q2", "Dell Inc.", 81]])).toEqual(["Dell Inc.", "Dell Publishing"]);
    // An exact name wins when the other company is only somewhat better known, but not when it is famous.
    expect(await order([["Q1", "Dell Books", 12], ["Q2", "Dell", 3]])).toEqual(["Dell", "Dell Books"]);
    expect(await order([["Q1", "Dell", 0], ["Q2", "Dell Platforms", 90]])).toEqual(["Dell Platforms", "Dell"]);
  });

  it("asks Wikidata to leave out facts that have ended", async () => {
    mockWikidata(SEARCH, ROWS);
    await searchCompany({ company_name: "Acme" });
    const query = new URLSearchParams(String(fetchMock.mock.lastCall?.[1]?.body)).get("query");
    expect(query).toContain("FILTER NOT EXISTS { ?statement pq:P582 ?end");
  });

  it("says not_found when nothing matches, without a second request", async () => {
    fetchMock.mockResolvedValueOnce(json({ search: [] }));
    const result = await searchCompany({ company_name: "Nope" });
    expect(result).toMatchObject({ status: "not_found", results: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reuses a recent result instead of asking Wikidata again", async () => {
    mockWikidata(SEARCH, ROWS);
    await searchCompany({ company_name: "Acme" });
    await searchCompany({ company_name: "ACME" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("failures", () => {
  const failure = () => searchCompany({ company_name: "Acme" });

  it("reports rate limits with the waiting time", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "30" } }));
    await expect(failure()).rejects.toMatchObject({ kind: "rate_limited", message: expect.stringContaining("30 seconds") });
  });

  // The name search has a fallback through Wikipedia's article search, which is tried after the Wikidata search fails
  // for good. The retry counts below are for Wikidata's own host; the fallback's tries are checked separately.
  const callsTo = (host: string) => fetchMock.mock.calls.filter(([url]) => new URL(String(url)).hostname === host).length;

  // Each route waits between its tries, and two routes are now tried, so this takes several seconds.
  it("reports API errors, redirects, lost connections and timeouts", { timeout: 20_000 }, async () => {
    // A server error is brief more often than not, so it is tried three times in all before it is reported.
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    await expect(failure()).rejects.toMatchObject({ kind: "unavailable" });
    expect(callsTo("www.wikidata.org")).toBe(3);
    // The fallback failed the same way, three tries in all, so the failure stands.
    expect(callsTo("en.wikipedia.org")).toBe(3);
    fetchMock.mockReset();
    // A redirect is never followed, because it could lead to another host, and it is not tried again.
    fetchMock.mockResolvedValueOnce(new Response("", { status: 302, headers: { Location: "http://127.0.0.1" } }));
    await expect(failure()).rejects.toMatchObject({ kind: "unavailable" });
    expect(callsTo("www.wikidata.org")).toBe(1);
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new TypeError("network"));
    await expect(failure()).rejects.toMatchObject({ kind: "unavailable" });
    expect(callsTo("www.wikidata.org")).toBe(3);
    expect(callsTo("en.wikipedia.org")).toBe(3);
    fetchMock.mockReset();
    // A lookup that timed out has already waited, so it is tried only twice in all, to keep the answer within time.
    fetchMock.mockRejectedValue(new DOMException("slow", "TimeoutError"));
    await expect(failure()).rejects.toMatchObject({ kind: "timeout" });
    expect(callsTo("www.wikidata.org")).toBe(2);
    expect(callsTo("en.wikipedia.org")).toBe(2);
  });

  it("tries once more after a brief failure or a lookup that hangs, but not after a rate limit", async () => {
    for (const problem of [new TypeError("network"), new DOMException("slow", "TimeoutError")]) {
      clearWikidataCache();
      fetchMock.mockReset();
      fetchMock.mockRejectedValueOnce(problem).mockResolvedValueOnce(json({ search: [] }));
      expect((await failure()).status).toBe("not_found");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
    clearWikidataCache();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(json({ error: { code: "cirrussearch-too-busy-error" } })).mockResolvedValueOnce(json({ search: [] }));
    expect((await failure()).status).toBe("not_found");

    clearWikidataCache();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response("", { status: 429 }));
    await expect(failure()).rejects.toThrow();
    expect(callsTo("www.wikidata.org")).toBe(1);
    expect(callsTo("en.wikipedia.org")).toBe(1);
    // The log must not reveal what was searched for.
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("Acme");
  });

  it("rejects malformed, unexpected and oversized replies", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>"));
    await expect(failure()).rejects.toMatchObject({ kind: "invalid_response" });
    fetchMock.mockResolvedValueOnce(json({ surprise: true }));
    await expect(failure()).rejects.toMatchObject({ kind: "invalid_response" });
    fetchMock.mockResolvedValueOnce(new Response("x".repeat(1_000_001)));
    await expect(failure()).rejects.toMatchObject({ kind: "too_large" });
  });

  it("does not leak internal error details or search text", async () => {
    const result = await runTool("test", () => {
      throw new Error("token=super-secret");
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain("super-secret");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("super-secret");
  });
});

describe("safety helpers", () => {
  it("refuses to contact unapproved or unencrypted addresses", async () => {
    for (const url of ["http://127.0.0.1/", "https://169.254.169.254/", "https://example.com/", "http://www.wikidata.org/"]) {
      await expect(fetchJson(new URL(url), { provider: "Test" })).rejects.toThrow("Blocked");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives Wikidata the project page as a contact, and no email address", async () => {
    fetchMock.mockImplementation(async () => json({}));
    const agentFor = async (url: string) => {
      await fetchJson(new URL(url), { provider: "Test" });
      return new Headers(fetchMock.mock.lastCall?.[1]?.headers).get("User-Agent");
    };
    for (const url of ["https://www.wikidata.org/", "https://query.wikidata.org/"]) {
      const agent = await agentFor(url);
      expect(agent).toContain("https://github.com/sohaampatil/Marketmind");
      expect(agent).not.toContain("@");
    }
    expect(await agentFor("https://api.worldbank.org/")).not.toContain("github.com");
  });

  it("rejects bad company names", () => {
    for (const name of ["", "   ", "!!!", "a".repeat(151)]) {
      expect(companyNameSchema.safeParse(name).success).toBe(false);
    }
    expect(companyNameSchema.parse("  3M ")).toBe("3M");
  });

  it("cleans outside text and ignores unsafe website addresses", () => {
    expect(cleanText("a\u0000b​\n c")).toBe("a b c");
    expect(cleanText("x".repeat(400))).toHaveLength(300);
    expect(pickWebsite(["javascript:alert(1)", "not a url"])).toBeNull();
  });

  it("prefers an international or home-country website over a foreign one", () => {
    expect(pickWebsite(["https://shop.ru", "https://www.shop-online.com"], ["GB"])).toBe("https://www.shop-online.com");
    expect(pickWebsite(["https://shop.ie", "https://www.shop.co.uk"], ["GB"])).toBe("https://www.shop.co.uk");
    expect(pickWebsite(["https://shop.ru"], ["GB"])).toBe("https://shop.ru");
  });

  it("understands common country names and codes", () => {
    const us = { id: "Q3", name: "", description: null, facts: { countries: ["United States"] }, links: {}, countryCodes: ["US"], linkedPages: 0 };
    for (const name of ["US", "us", "USA", "United States", "united states of america"]) {
      expect(matchCountry(us, name)).toBe("match");
    }
    expect(matchCountry(us, "India")).toBe("mismatch");
  });
});

describe("brands that share a common name", () => {
  // Wikidata's own search for "Zara" returns a first name, a city and an actress, but not the retailer.
  const nameSearch = { search: [{ id: "Q4023853", label: "Zara", description: "female given name" }, { id: "Q10305", label: "Zaragoza" }] };
  const wikipedia = (pages: object[]) => ({ query: { pages } });

  it("also asks Wikipedia, and keeps only a business with exactly that name", async () => {
    fetchMock.mockResolvedValueOnce(json(nameSearch));
    fetchMock.mockResolvedValueOnce(json({ results: { bindings: [row("Q4023853", "P31", "female given name")] } }));
    fetchMock.mockResolvedValueOnce(
      json(wikipedia([
        { title: "Zara Larsson", index: 2, pageprops: { wikibase_item: "Q4177928" } },
        { title: "Zara (retailer)", index: 1, description: "Spanish clothing retailer", pageprops: { wikibase_item: "Q147662" } },
      ])),
    );
    fetchMock.mockResolvedValueOnce(json({ results: { bindings: [row("Q147662", "P31", "clothing store chain"), row("Q147662", "P17", "Spain", "ES")] } }));
    const { status, results } = await searchCompany({ company_name: "Zara" });
    expect(status).toBe("found");
    expect(results.map((r) => r.company_name)).toEqual(["Zara"]);
    expect(results[0]?.identifiers.wikidata).toBe("Q147662");
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("en.wikipedia.org");
    // The facts are only asked for the one new entry, so user text never reaches the query.
    expect(new URLSearchParams(String(fetchMock.mock.calls[3]?.[1]?.body)).get("query")).toContain("wd:Q147662");
  });

  it("never swaps in a company with another name, and still says not_found", async () => {
    fetchMock.mockResolvedValueOnce(json({ search: [{ id: "Q1", label: "Glimmerwick", description: "village" }] }));
    fetchMock.mockResolvedValueOnce(json({ results: { bindings: [] } }));
    fetchMock.mockResolvedValueOnce(json(wikipedia([{ title: "Rapido (company)", index: 1, pageprops: { wikibase_item: "Q83827956" } }])));
    expect(await searchCompany({ company_name: "Glimmerwick" })).toMatchObject({ status: "not_found", results: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps the first answer if Wikipedia fails", async () => {
    mockWikidata(nameSearch.search, [row("Q4023853", "P31", "female given name")]);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    expect(await searchCompany({ company_name: "Zara" })).toMatchObject({ status: "not_found" });
  });

  it("does not ask Wikipedia when a business already has the name", async () => {
    mockWikidata([{ id: "Q2", label: "Acme Ltd" }], [row("Q2", "P31", "business")]);
    await searchCompany({ company_name: "Acme" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
