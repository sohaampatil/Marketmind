import { describe, expect, it } from "vitest";
import { type Candidate, confidence, hasEvidence, hasWeakEvidence, isSameCompetitor, roundedScore } from "../src/research/competitor-scoring";

const candidate = (extra: Partial<Candidate> = {}): Candidate => ({
  id: "Q1", name: "Rival", description: null, shared: [], sharesType: false, sameService: false, sameCountry: false,
  countryUnknown: false, reach: null, linkedPages: 0, similarity: null, mentions: 0, stated: null, sameActivities: [],
  ownedBy: null, ownerIds: [], isUnconfirmed: false, sameRegion: false, ...extra,
});
const stated = { text: "X competes with Rival.", source: { source_name: "Wikipedia", source_url: "https://en.wikipedia.org/wiki/X", retrieved_at: "2026-12-21T00:00:00Z", data_type: "article", evidence_status: "source_derived" as const } };

describe("competitor scoring (the formula stated in RANKING_METHOD)", () => {
  it("adds the signals as published", () => {
    // 10 (stated) + 2 activities + (3 x (1 - 5/60)) + 0.7 x 2 categories + 1.2 type + 1 link + 0.5 country + 0.5 x log10(100)
    const expected = 10 + 2 + 3 * (1 - 5 / 60) + 1.4 + 1.2 + 1 + 0.5 + 0.5 * Math.log10(100);
    const full = candidate({ stated, sameActivities: ["food delivery", "ride hailing"], similarity: 5, shared: ["a", "b"], sharesType: true, mentions: 1, sameCountry: true, linkedPages: 99 });
    expect(roundedScore(full)).toBe(Math.round(expected * 1000) / 1000);
    // A similar article without a shared category counts 2, not 3; activities and categories are capped at 3.
    expect(roundedScore(candidate({ similarity: 0 }))).toBe(2);
    expect(roundedScore(candidate({ sameActivities: ["a", "b", "c", "d"], shared: ["a", "b", "c", "d"] }))).toBe(Math.round((3 + 2.1) * 1000) / 1000);
  });

  it("adds 0.3 for the same region, and 0.5, not 0.8, for the same country (defect 4)", () => {
    expect(roundedScore(candidate({ sameRegion: true }))).toBe(0.3);
    expect(roundedScore(candidate({ sameCountry: true, sameRegion: true }))).toBe(0.5);
    expect(roundedScore(candidate({ sameCountry: true }))).toBe(0.5);
  });

  it("rates high only with a source that says they compete, and lowers a candidate not confirmed in the market", () => {
    expect(confidence(candidate({ stated }))).toBe("high");
    expect(confidence(candidate({ stated, isUnconfirmed: true }))).toBe("medium");
    expect(confidence(candidate({ sharesType: true, mentions: 1 }))).toBe("medium");
    expect(confidence(candidate({ sharesType: true }))).toBe("low");
    expect(confidence(candidate({ sharesType: true, mentions: 1, isUnconfirmed: true }))).toBe("low");
  });

  it("needs a second sign besides being alike", () => {
    expect(hasEvidence(candidate({ sharesType: true }))).toBe(false);
    expect(hasEvidence(candidate({ sharesType: true, similarity: 3 }))).toBe(true);
    expect(hasEvidence(candidate({ shared: ["airline"] }))).toBe(false);
    expect(hasWeakEvidence(candidate({ shared: ["airline"], mentions: 1 }))).toBe(true);
  });

  it("treats a company and its own branch as one competitor", () => {
    expect(isSameCompetitor(candidate({ name: "BMW" }), candidate({ id: "Q2", name: "BMW M" }))).toBe(true);
    expect(isSameCompetitor(candidate({ name: "Emirates" }), candidate({ id: "Q2", name: "Etihad Airways" }))).toBe(false);
  });
});
