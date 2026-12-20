import { describe, expect, it } from "vitest";
import { compareSnapshots, fingerprint, type ListSnapshot, stableJson } from "../src/research/snapshot";

// Mocked: pure comparisons of made-up lists.

const source = (name: string, print: string) => ({ source: name, url: null, retrieved_at: null, items: 1, fingerprint: print });
const snapshot = (order: string[], similar: string, signals: ListSnapshot["signals"] = {}): ListSnapshot => ({
  answered_at: "2026-12-19T10:00:00.000Z",
  sources: { "Wikipedia: similar articles": source("Wikipedia: similar articles", similar), "Wikidata: category search": source("Wikidata: category search", "c1") },
  result: order.map((id) => ({ id, name: `Company ${id}` })),
  signals,
});

describe("comparing a list with the last one given (mocked)", () => {
  it("writes the same data the same way, whatever the key order, and fingerprints it the same way", async () => {
    expect(stableJson({ b: 1, a: new Map([["y", 2], ["x", 1]]) })).toBe(stableJson({ a: new Map([["x", 1], ["y", 2]]), b: 1 }));
    expect(await fingerprint({ b: 1, a: [1, 2] })).toBe(await fingerprint({ a: [1, 2], b: 1 }));
    expect(await fingerprint([1, 2])).not.toBe(await fingerprint([2, 1]));
  });

  it("says when there is nothing to compare with, and when the list is not comparable", () => {
    expect(compareSnapshots(null, snapshot(["Q1"], "s1"), true).verdict).toBe("first_answer");
    const failed = compareSnapshots(snapshot(["Q1"], "s1"), snapshot(["Q2"], "s1"), false);
    expect(failed.verdict).toBe("not_comparable");
    expect(failed.entries_added).toEqual([]);
  });

  it("finds no change when the list and its sources are the same", () => {
    const report = compareSnapshots(snapshot(["Q1", "Q2"], "s1"), snapshot(["Q1", "Q2"], "s1"), true);
    expect(report).toMatchObject({ verdict: "no_change", changed_sources: [], entries_added: [], entries_removed: [], entries_moved: [], duplicates: [] });
  });

  // As on 19 and 20 December 2026: Wikipedia's similar-article order changed, and the 10th Emirates competitor with it.
  it("explains a change in the list by the source that changed, and how each entry's signals moved", () => {
    const before = snapshot(["Q1", "Q2", "Q10"], "s1", { Q10: { score: 3.1, similar_article_rank: 42 }, Q11: { score: 3.0, similar_article_rank: 46 } });
    const after = snapshot(["Q1", "Q2", "Q11"], "s2", { Q10: { score: 2.9, similar_article_rank: 45 }, Q11: { score: 3.2, similar_article_rank: 42 } });
    const report = compareSnapshots(before, after, true);
    expect(report.verdict).toBe("source_changed");
    expect(report.changed_sources).toEqual(["Wikipedia: similar articles"]);
    expect(report.entries_added).toEqual([{ name: "Company Q11", wikidata_id: "Q11", rank: 3 }]);
    expect(report.entries_removed).toEqual([{ name: "Company Q10", wikidata_id: "Q10", previous_rank: 3 }]);
    expect(report.signal_changes).toEqual([
      { name: "Company Q11", wikidata_id: "Q11", signal: "similar_article_rank", before: 46, after: 42 },
      { name: "Company Q10", wikidata_id: "Q10", signal: "similar_article_rank", before: 42, after: 45 },
    ]);
  });

  it("flags a changed list from unchanged sources as unexplained, never as a source change", () => {
    const report = compareSnapshots(snapshot(["Q1", "Q2"], "s1"), snapshot(["Q2", "Q1"], "s1"), true);
    expect(report.verdict).toBe("unexplained_change");
    expect(report.entries_moved).toEqual([
      { name: "Company Q2", wikidata_id: "Q2", previous_rank: 2, rank: 1 },
      { name: "Company Q1", wikidata_id: "Q1", previous_rank: 1, rank: 2 },
    ]);
  });

  it("reports an entry listed twice", () => {
    expect(compareSnapshots(null, snapshot(["Q1", "Q2", "Q1"], "s1"), true).duplicates).toEqual(["Q1"]);
  });
});
