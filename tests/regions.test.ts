import { describe, expect, it } from "vitest";
import { countryIdsIn, regionOf, regionsOf } from "../src/utils/regions";
import { listFor, shortlistFor } from "../src/tools/find-competitors";

// Mocked: no requests. Defect 4: a German airline's market region is Europe, not every country with a flag carrier.
describe("market regions", () => {
  it("puts each country in one region", () => {
    expect(regionOf("DE")).toBe("Europe");
    expect(regionOf("tr")).toBe("Europe");
    expect(regionOf("AE")).toBe("Middle East and North Africa");
    expect(regionOf("JP")).toBe("East Asia");
    expect(regionOf("KR")).toBe("East Asia");
    expect(regionOf("ZZ")).toBeNull();
    expect(regionsOf(["DE", "FR", "AE", "ZZ"])).toEqual(["Europe", "Middle East and North Africa"]);
  });

  it("lists the Wikidata ids of a region's countries, from the ISO code copy", () => {
    const europe = countryIdsIn(["Europe"]);
    for (const id of ["Q183", "Q142", "Q145", "Q43", "Q38"]) expect(europe).toContain(id); // Germany, France, UK, Turkey, Italy
    expect(europe).not.toContain("Q878"); // United Arab Emirates
    expect(europe).not.toContain("Q17"); // Japan
    expect(countryIdsIn([])).toEqual([]);
  });
});

describe("the shortlist of candidates whose articles are read", () => {
  const candidate = (id: string, near: boolean) => ({ id, sameRegion: near, sameCountry: false, stated: null, countryUnknown: false });
  it("keeps at least half the places for regional candidates (easyJet was pushed out by flag carriers elsewhere)", () => {
    const far = Array.from({ length: 50 }, (_, index) => candidate(`F${index}`, false));
    const near = Array.from({ length: 50 }, (_, index) => candidate(`N${index}`, true));
    const sorted = [...far, ...near];
    const list = shortlistFor(sorted, true);
    expect(list).toHaveLength(45);
    expect(list.filter(({ id }) => id.startsWith("N"))).toHaveLength(23);
    // The other half by score, so Tidal is still read for Spotify when European software companies are many.
    expect(list.filter(({ id }) => id.startsWith("F")).map(({ id }) => id)).toEqual(far.slice(0, 22).map(({ id }) => id));
    // Best first, as given.
    expect(list[0]!.id).toBe("F0");
    expect(shortlistFor(sorted, true, 20).filter(({ id }) => id.startsWith("N"))).toHaveLength(10);
    // Near candidates that score higher are not limited.
    expect(shortlistFor([...near, ...far], true).filter(({ id }) => id.startsWith("N"))).toHaveLength(45);
  });
  it("keeps the plain order when there is no home region, and fills unused places with the others", () => {
    const sorted = Array.from({ length: 50 }, (_, index) => candidate(`F${index}`, false));
    expect(shortlistFor(sorted, false).map(({ id }) => id)).toEqual(sorted.slice(0, 45).map(({ id }) => id));
    expect(shortlistFor(sorted, true)).toHaveLength(45);
  });
});

describe("the listed competitors (defect 4)", () => {
  const place = (id: string, near: boolean) => ({ id, sameRegion: near, sameCountry: false, stated: null, countryUnknown: false });
  const ids = (list: { id: string }[]) => list.map(({ id }) => id);

  it("gives candidates from other regions at most half the places when enough near ones qualify, keeping score order", () => {
    // Eight flag carriers from other continents score above six European rivals, as on Wikipedia for Lufthansa.
    const ordered = [...Array.from({ length: 8 }, (_, index) => place(`F${index}`, false)), ...Array.from({ length: 6 }, (_, index) => place(`N${index}`, true))];
    expect(ids(listFor(ordered, true))).toEqual(["F0", "F1", "F2", "F3", "F4", "N0", "N1", "N2", "N3", "N4"]);
  });

  it("lets candidates from other regions fill the places that near ones cannot", () => {
    const ordered = [place("F0", false), place("N0", true), place("F1", false), place("F2", false), place("F3", false), place("F4", false), place("F5", false), place("F6", false), place("N1", true)];
    expect(ids(listFor(ordered, true))).toEqual(["F0", "N0", "F1", "F2", "F3", "F4", "F5", "F6", "N1"]);
    const many = [...Array.from({ length: 12 }, (_, index) => place(`F${index}`, false)), place("N0", true), place("N1", true)];
    expect(ids(listFor(many, true))).toEqual(["F0", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "N0", "N1"]);
  });

  it("counts named rivals and candidates of unknown country as near, and applies no cap without a home region", () => {
    const ordered = [...Array.from({ length: 8 }, (_, index) => place(`F${index}`, false)), { ...place("S", false), stated: { text: "rival" } }, { ...place("U", false), countryUnknown: true }];
    expect(ids(listFor(ordered, true))).toEqual(ids(ordered));
    const farOnly = Array.from({ length: 12 }, (_, index) => place(`F${index}`, false));
    expect(listFor(farOnly, false)).toHaveLength(10);
    expect(listFor(farOnly, true)).toHaveLength(10);
  });
});
