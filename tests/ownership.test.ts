import { describe, expect, it } from "vitest";
import { matchName, type OwnershipNode, properName, resolveOwnership, textOwner } from "../src/research/ownership";

// Real Wikidata ids and statements, as fetched on 20 December 2026 (see MARKETMIND_WIKIDATA_STORE.md):
// PepsiCo (Q334800) lists Frito-Lay (Q1221751) as a subsidiary (P355); Frito-Lay's parent (P749) is PepsiCo;
// Walkers (Q1296097) has parent Frito-Lay; Lay's (Q723513) is owned (P127) by Frito-Lay and PepsiCo;
// Matutano (Q1076068) has no owner in Wikidata, and Wikipedia says it "is part of multinational Frito Lay".
const MATUTANO_INTRO =
  "Matutano (officially Matutano Snack Ventures, S.A.) is a producer and distributor of snacks and potato chips with headquarters in Barcelona, operating the markets of Spain and Portugal (here through its subsidiary Matutano Unipessoal Lda.). The company was founded in 1965 by Luis Matutano Jover, and since 1971 is part of multinational Frito Lay.";
const link = (id: string, label: string) => ({ id, label });
const node = (id: string, name: string, extra: Partial<OwnershipNode> = {}): OwnershipNode => ({ id, name, types: [], parents: [], owners: [], subsidiaries: [], ...extra });

const pepsico = node("Q334800", "PepsiCo", {
  types: ["conglomerate", "enterprise", "public company"],
  owners: [link("Q849363", "The Vanguard Group"), link("Q219635", "BlackRock")],
  subsidiaries: [link("Q1221751", "Frito-Lay"), link("Q304992", "Tropicana Products")],
});
const fritoLay = node("Q1221751", "Frito-Lay", { types: ["business"], parents: [link("Q334800", "PepsiCo")], subsidiaries: [link("Q1296097", "Walkers")] });
const matutano = node("Q1076068", "Matutano", { types: ["enterprise"], text: textOwner(MATUTANO_INTRO, "https://en.wikipedia.org/wiki/Matutano") });
const walkers = node("Q1296097", "Walkers", { types: ["business", "enterprise", "brand"], parents: [link("Q1221751", "Frito-Lay")] });
const lays = node("Q723513", "Lay's", { types: ["brand"], owners: [link("Q1221751", "Frito-Lay"), link("Q334800", "PepsiCo")] });
const keurig = node("Q3116111", "Keurig Dr Pepper", { types: ["public company"], owners: [link("Q849363", "The Vanguard Group")] });

const noLookups = { facts: async () => [], byName: async () => new Map() };

describe("reading ownership from Wikipedia text", () => {
  it("finds Frito Lay as Matutano's owner, with the sentence that says so", () => {
    expect(textOwner(MATUTANO_INTRO, "https://en.wikipedia.org/wiki/Matutano")).toEqual({
      name: "Frito Lay",
      relation: "owned",
      sentence: "The company was founded in 1965 by Luis Matutano Jover, and since 1971 is part of multinational Frito Lay.",
      url: "https://en.wikipedia.org/wiki/Matutano",
    });
  });

  it("tells subsidiaries, divisions, brands and acquisitions apart", () => {
    expect(textOwner("Walkers is a subsidiary of PepsiCo.", "u")?.relation).toBe("subsidiary");
    expect(textOwner("Quaker Foods is a division of PepsiCo.", "u")?.relation).toBe("operating_division");
    expect(textOwner("Doritos is a brand of Frito-Lay.", "u")?.relation).toBe("brand");
    expect(textOwner("Rockstar was acquired by PepsiCo in 2020.", "u")).toMatchObject({ name: "PepsiCo", relation: "acquired_entity" });
  });

  it("does not take membership of an alliance or index for ownership", () => {
    expect(textOwner("Lufthansa is part of Star Alliance.", "u")).toBeNull();
    expect(textOwner("It is part of the FTSE 100 Index.", "u")).toBeNull();
    expect(textOwner("Emirates is an airline based in Dubai.", "u")).toBeNull();
  });

  it("matches a written name to a Wikidata entry, ignoring hyphens and adjectives", () => {
    expect(properName("multinational Frito Lay")).toBe("Frito Lay");
    expect(matchName("Frito Lay", [link("Q334800", "PepsiCo"), link("Q1221751", "Frito-Lay")])).toEqual(link("Q1221751", "Frito-Lay"));
    // A short or partial name never matches.
    expect(matchName("Frito", [link("Q1221751", "Frito-Lay")])).toBeNull();
    expect(matchName("PE", [link("Q1", "PE")])).toBeNull();
  });
});

describe("ownership chains", () => {
  it("indirect: Matutano belongs to PepsiCo through Frito-Lay, the first link inferred from Wikipedia and the second verified in Wikidata", async () => {
    const { results, complete } = await resolveOwnership(pepsico, [matutano], noLookups);
    const owned = results.get("Q1076068")!;
    expect(complete).toBe(true);
    expect(owned.role).toBe("subsidiary");
    expect(owned.ultimate_parent).toEqual(link("Q334800", "PepsiCo"));
    expect(owned.chain).toHaveLength(1);
    expect(owned.chain[0]).toMatchObject({ from: link("Q1076068", "Matutano"), to: link("Q1221751", "Frito-Lay"), basis: "inferred", evidence: { source: "Wikipedia", url: "https://en.wikipedia.org/wiki/Matutano" } });
    expect(owned.explanation).toContain("Wikidata lists Frito-Lay as a subsidiary of PepsiCo");
    expect(owned.explanation).toContain("inferred");
  });

  it("indirect, Wikidata only: Walkers' parent is Frito-Lay, which PepsiCo lists as its subsidiary", async () => {
    const owned = (await resolveOwnership(pepsico, [walkers], noLookups)).results.get("Q1296097")!;
    expect(owned.role).toBe("brand");
    expect(owned.chain.map(({ basis }) => basis)).toEqual(["verified"]);
    expect(owned.chain[0]!.evidence.statement).toBe("Walkers: parent organisation (P749) Frito-Lay");
  });

  it("direct: Frito-Lay is PepsiCo's subsidiary, and PepsiCo is Frito-Lay's parent company", async () => {
    expect((await resolveOwnership(pepsico, [fritoLay], noLookups)).results.get("Q1221751")).toMatchObject({ role: "subsidiary", ultimate_parent: link("Q334800", "PepsiCo") });
    expect((await resolveOwnership(fritoLay, [pepsico], noLookups)).results.get("Q334800")?.role).toBe("parent_company");
  });

  it("direct: a brand that PepsiCo owns (P127) is a brand, not a competitor", async () => {
    expect((await resolveOwnership(pepsico, [lays], noLookups)).results.get("Q723513")?.role).toBe("brand");
  });

  it("sister brands: for Walkers, Lay's belongs to the same group through Frito-Lay, and is not merged into Walkers", async () => {
    const owned = (await resolveOwnership(walkers, [lays], noLookups)).results.get("Q723513")!;
    expect(owned.role).toBe("same_group_affiliate");
    expect(owned.ultimate_parent).toEqual(link("Q1221751", "Frito-Lay"));
  });

  it("an independent company stays independent, and a shared shareholder does not join two companies", async () => {
    // PepsiCo and Keurig Dr Pepper both list The Vanguard Group as an owner. That is a shareholding, not a group.
    const owned = (await resolveOwnership(pepsico, [keurig], noLookups)).results.get("Q3116111")!;
    expect(owned.role).toBe("independent_company");
    expect(owned.chain).toEqual([]);
  });

  it("looks up owners that are not yet known: a name in Wikipedia's text, then that owner's own parent", async () => {
    const stack = node("Q900", "Crisp Co", { text: { name: "Snack Holdings", relation: "subsidiary", sentence: "Crisp Co is a subsidiary of Snack Holdings.", url: "u" } });
    const holdings = node("Q901", "Snack Holdings", { parents: [link("Q334800", "PepsiCo")] });
    const asked: string[][] = [];
    const { results, lookups } = await resolveOwnership(pepsico, [stack], {
      byName: async (names) => new Map(names.filter((name) => name === "Snack Holdings").map((name) => [name, link("Q901", "Snack Holdings")])),
      facts: async (links) => (asked.push(links.map(({ id }) => id)), links.flatMap(({ id }) => (id === "Q901" ? [holdings] : []))),
    });
    expect(asked).toEqual([["Q901"]]);
    expect(lookups).toBe(2);
    const owned = results.get("Q900")!;
    expect(owned.role).toBe("subsidiary");
    expect(owned.chain.map(({ to }) => to.id)).toEqual(["Q901", "Q334800"]);
    expect(owned.chain.map(({ basis }) => basis)).toEqual(["inferred", "verified"]);
  });

  it("says when a lookup failed: the ownership is then unknown, not independent (bug 2)", async () => {
    const stack = node("Q900", "Crisp Co", { parents: [link("Q901", "Snack Holdings")] });
    const { results, complete } = await resolveOwnership(pepsico, [stack], { byName: async () => new Map(), facts: async () => Promise.reject(new Error("down")) });
    expect(complete).toBe(false);
    // Snack Holdings' own owners were never read, so it may belong to PepsiCo: nothing shows that Crisp Co is independent.
    expect(results.get("Q900")).toMatchObject({ role: "ownership_unknown", ultimate_parent: link("Q901", "Snack Holdings") });
    expect(results.get("Q900")!.explanation).toMatch(/could not be looked up/);
  });

  it("bug 2: an owner named in Wikipedia whose lookup failed leaves the ownership unknown", async () => {
    const crisp = node("Q900", "Crisp Co", { text: { name: "Snack Holdings", relation: "subsidiary", sentence: "Crisp Co is a subsidiary of Snack Holdings.", url: "u" } });
    const { results, complete } = await resolveOwnership(pepsico, [crisp], { byName: async () => Promise.reject(new Error("down")), facts: async () => [] });
    expect(complete).toBe(false);
    expect(results.get("Q900")).toMatchObject({ role: "ownership_unknown" });
    expect(results.get("Q900")!.explanation).toContain("Snack Holdings");
  });

  it("bug 2: a failed lookup does not touch a company with no owner recorded, or one whose chain was followed to its end", async () => {
    const plain = node("Q902", "Plain Co");
    const stack = node("Q900", "Crisp Co", { parents: [link("Q901", "Snack Holdings")] });
    const { results, complete } = await resolveOwnership(pepsico, [plain, stack, fritoLay], { byName: async () => new Map(), facts: async () => Promise.reject(new Error("down")) });
    expect(complete).toBe(false);
    expect(results.get("Q902")?.role).toBe("independent_company");
    expect(results.get("Q1221751")?.role).toBe("subsidiary");
    expect(results.get("Q900")?.role).toBe("ownership_unknown");
  });

  it("gives the same chains in the same order every time", async () => {
    const first = await resolveOwnership(pepsico, [matutano, walkers, lays, keurig], noLookups);
    const second = await resolveOwnership(pepsico, [keurig, lays, walkers, matutano], noLookups);
    for (const id of ["Q1076068", "Q1296097", "Q723513", "Q3116111"]) expect(second.results.get(id)).toEqual(first.results.get(id));
  });
});

describe("the company's own chain", () => {
  it("for Matutano, PepsiCo is the parent company and Lay's a brand of the same group, through the chain found for Matutano", async () => {
    const none = node("Q0", "");
    // As live: Wikipedia's title "Frito Lay" leads to Frito-Lay's Wikidata entry, whose facts give its parent.
    const own = (await resolveOwnership(none, [matutano], { byName: async (names) => new Map(names.map((name) => [name, link("Q1221751", "Frito-Lay")])), facts: async (links) => links.flatMap(({ id }) => (id === "Q1221751" ? [fritoLay] : [])) })).results.get("Q1076068")!;
    expect(own.chain.map(({ to }) => to.label)).toEqual(["Frito-Lay", "PepsiCo"]);
    expect(own.chain.map(({ basis }) => basis)).toEqual(["inferred", "verified"]);
    const { results } = await resolveOwnership(matutano, [pepsico, lays, keurig], noLookups, own.chain);
    expect(results.get("Q334800")).toMatchObject({ role: "parent_company" });
    expect(results.get("Q334800")!.explanation).toContain("since 1971 is part of multinational Frito Lay");
    expect(results.get("Q723513")).toMatchObject({ role: "same_group_affiliate" });
    expect(results.get("Q3116111")?.role).toBe("independent_company");
  });
});
