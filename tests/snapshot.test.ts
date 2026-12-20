import { describe, expect, it } from "vitest";
import { addEvent, type ChangeEvent, changeEvent, compareSnapshots, compareWithPrevious, fingerprint, type History, type ListSnapshot, MAX_HISTORY, stableJson } from "../src/research/snapshot";
import { withStore } from "../src/utils/store";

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

describe("history of changes (mocked)", () => {
  const at = (time: string, value: ListSnapshot): ListSnapshot => ({ ...value, answered_at: time });
  const fakeKv = () => {
    const values = new Map<string, string>();
    const writes: string[] = [];
    return { values, writes, get: async (key: string) => values.get(key) ?? null, put: async (key: string, value: string) => void (writes.push(key), values.set(key, value)) };
  };
  const ask = async (kv: ReturnType<typeof fakeKv>, value: ListSnapshot, comparable = true) => {
    const pending: Promise<unknown>[] = [];
    const report = await withStore({ kv, waitUntil: (task) => void pending.push(task) }, () => compareWithPrevious("find_competitors\nQ1\n\n", value, comparable));
    await Promise.all(pending);
    return report;
  };

  it("keeps the source address, fetch times, fingerprints, entities, ranks and signals of a change", () => {
    const before = { ...snapshot(["Q1", "Q10"], "s1", { Q10: { similar_article_rank: 42 }, Q11: { similar_article_rank: 46 } }) };
    before.sources["Wikipedia: similar articles"] = { ...before.sources["Wikipedia: similar articles"]!, url: "https://en.wikipedia.org/w/index.php?search=morelike", retrieved_at: "2026-12-19T09:59:00.000Z" };
    const after = at("2026-12-20T10:00:00.000Z", snapshot(["Q1", "Q11"], "s2", { Q10: { similar_article_rank: 45 }, Q11: { similar_article_rank: 42 } }));
    after.sources["Wikipedia: similar articles"] = { ...after.sources["Wikipedia: similar articles"]!, url: "https://en.wikipedia.org/w/index.php?search=morelike", retrieved_at: "2026-12-20T09:59:00.000Z" };
    const event = changeEvent(before, after, compareSnapshots(before, after, true))!;
    expect(event).toMatchObject({ nature: "list_changed", verdict: "source_changed", detected_at: "2026-12-20T10:00:00.000Z", previous_answer_at: "2026-12-19T10:00:00.000Z" });
    expect(event.sources).toEqual([{
      source: "Wikipedia: similar articles",
      url: "https://en.wikipedia.org/w/index.php?search=morelike",
      before: { retrieved_at: "2026-12-19T09:59:00.000Z", fingerprint: "s1", items: 1 },
      after: { retrieved_at: "2026-12-20T09:59:00.000Z", fingerprint: "s2", items: 1 },
    }]);
    expect(event.entities).toEqual([
      { wikidata_id: "Q11", name: "Company Q11", change: "added", previous_rank: null, rank: 2 },
      { wikidata_id: "Q10", name: "Company Q10", change: "removed", previous_rank: 2, rank: null },
    ]);
    expect(event.evidence).toContainEqual({ name: "Company Q11", wikidata_id: "Q11", signal: "similar_article_rank", before: 46, after: 42 });
  });

  it("records a source that changed without changing the list, and nothing when nothing changed", () => {
    const same = snapshot(["Q1"], "s1");
    expect(changeEvent(same, at("2026-12-20T10:00:00.000Z", same), compareSnapshots(same, same, true))).toBeNull();
    const changed = snapshot(["Q1"], "s2");
    expect(changeEvent(same, changed, compareSnapshots(same, changed, true))).toMatchObject({ nature: "sources_changed", verdict: "no_change", entities: [] });
  });

  it("writes history only when something changed, newest first, and keeps it across answers", async () => {
    const kv = fakeKv();
    expect((await ask(kv, at("2026-12-18T10:00:00.000Z", snapshot(["Q1", "Q2"], "s1")))).history).toEqual({ changes_kept: 0, latest: [] });
    await ask(kv, at("2026-12-18T11:00:00.000Z", snapshot(["Q1", "Q2"], "s1")));
    expect(kv.writes.filter((key) => key.startsWith("history:"))).toEqual([]);
    await ask(kv, at("2026-12-19T10:00:00.000Z", snapshot(["Q2", "Q1"], "s2")));
    const third = await ask(kv, at("2026-12-20T10:00:00.000Z", snapshot(["Q2", "Q3"], "s3")));
    expect(kv.writes.filter((key) => key.startsWith("history:"))).toHaveLength(2);
    expect(third.history.changes_kept).toBe(2);
    expect(third.history.latest.map(({ detected_at }) => detected_at)).toEqual(["2026-12-20T10:00:00.000Z", "2026-12-19T10:00:00.000Z"]);
    expect(third.history.latest[1]!.entities).toEqual([
      { wikidata_id: "Q2", name: "Company Q2", change: "moved", previous_rank: 2, rank: 1 },
      { wikidata_id: "Q1", name: "Company Q1", change: "moved", previous_rank: 1, rank: 2 },
    ]);
  });

  it("keeps nothing from a list that is not comparable, such as one with a failed source", async () => {
    const kv = fakeKv();
    await ask(kv, at("2026-12-18T10:00:00.000Z", snapshot(["Q1"], "s1")));
    const report = await ask(kv, at("2026-12-19T10:00:00.000Z", snapshot(["Q9"], "s2")), false);
    expect(report.verdict).toBe("not_comparable");
    expect(kv.writes.filter((key) => key.startsWith("history:"))).toEqual([]);
  });

  it("keeps at most 20 changes", () => {
    const event = (n: number) => ({ detected_at: `t${n}` } as ChangeEvent);
    let history: History | null = null;
    for (let n = 1; n <= MAX_HISTORY + 5; n += 1) history = addEvent(history, event(n));
    expect(history!.events).toHaveLength(MAX_HISTORY);
    expect(history!.events[0]!.detected_at).toBe("t25");
    expect(history!.events.at(-1)!.detected_at).toBe("t6");
  });
});

describe("a change in MarketMind's own method (mocked)", () => {
  it("is reported as method_changed, not blamed on the sources, and names the sources that changed as well", () => {
    const before = { ...snapshot(["Q1", "Q2"], "s1"), method: undefined };
    const after = { ...snapshot(["Q1", "Q3"], "s2"), method: "2026-12-20 ownership chains" };
    const report = compareSnapshots(before, after, true);
    expect(report.verdict).toBe("method_changed");
    expect(report.explanation).toContain("from an earlier version to 2026-12-20 ownership chains");
    expect(report.explanation).toContain("Wikipedia: similar articles");
    // The same method on both sides still tells a source change from an unexplained one.
    expect(compareSnapshots({ ...before, method: "m" }, { ...after, method: "m" }, true).verdict).toBe("source_changed");
    expect(compareSnapshots({ ...before, method: "m" }, { ...snapshot(["Q1", "Q3"], "s1"), method: "m" }, true).verdict).toBe("unexplained_change");
  });
});
