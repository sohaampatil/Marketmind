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

  it("keeps the new method when the answer is the same, so a later data change is not blamed on the method", async () => {
    // As on staging, 2026-12-26 13:06: Lufthansa's answer was the same under the new method, and the old method stayed
    // in the store, so the next change in Wikidata would have been reported as method_changed.
    const kv = fakeKv();
    const old = at("2026-12-26T11:18:00.000Z", { ...snapshot(["Q1", "Q2"], "s1"), method: "2026-12-26" });
    await ask(kv, old);
    const same = await ask(kv, at("2026-12-26T13:06:00.000Z", { ...old, method: "2026-12-26b" }));
    expect(same.verdict).toBe("no_change");
    expect(same.explanation).toContain("method changed (from 2026-12-26 to 2026-12-26b), but that did not change this answer");
    const later = await ask(kv, at("2026-12-26T14:00:00.000Z", { ...snapshot(["Q1", "Q3"], "s2"), method: "2026-12-26b" }));
    expect(later.verdict).toBe("source_changed");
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
    expect(report.verdict).toBe("changed_and_method_changed");
    expect(report.explanation).toContain("from an earlier version to 2026-12-20 ownership chains");
    expect(report.explanation).toContain("Wikipedia: similar articles");
    // The same method on both sides still tells a source change from an unexplained one.
    expect(compareSnapshots({ ...before, method: "m" }, { ...after, method: "m" }, true).verdict).toBe("source_changed");
    expect(compareSnapshots({ ...before, method: "m" }, { ...snapshot(["Q1", "Q3"], "s1"), method: "m" }, true).verdict).toBe("unexplained_change");
  });
});

describe("further_candidates are compared too (P-08)", () => {
  type Further = NonNullable<ListSnapshot["further"]>[number];
  const LISTED = ["Q3295867", "Q1945295", "Q3116111"];
  const entry = (id: string, rank: number, change: Partial<Further> = {}): Further => ({ id, name: `Company ${id}`, rank, confidence: "low", weaker_evidence: true, ownership_checked: true, ownership: "independent_company", ...change });
  const answer = (further: Further[] | undefined, method = "2026-12-27b"): ListSnapshot => ({
    ...snapshot(LISTED, "s1"),
    method,
    excluded: [],
    classes: {},
    ...(further ? { further } : {}),
  });
  const PEPSICO_TEN = ["Q19681433", "Q212405", "Q629998", "Q1852556", "Q12857502", "Q160746", "Q445007", "Q910368", "Q1915049", "Q157062"];

  // PepsiCo on staging, 2026-12-27 18:26: 3 listed both times, 0 further_candidates before 25609b3 and 10 after it.
  // The report said no_change, and that the method change "did not change this answer".
  it("the PepsiCo regression: 10 new further_candidates and a new method are a changed result and a changed method", () => {
    const before = answer([], "2026-12-27a");
    const after = answer(PEPSICO_TEN.map((id, index) => entry(id, 4 + index)), "2026-12-27b");
    const report = compareSnapshots(before, after, true);
    expect(report.verdict).toBe("changed_and_method_changed");
    expect(report).toMatchObject({ result_changed: true, method_changed: true });
    expect(report.entries_added).toEqual([]);
    expect(report.further_added.map(({ wikidata_id }) => wikidata_id)).toEqual(PEPSICO_TEN);
    expect(report.further_added[0]).toMatchObject({ rank: 4, confidence: "low", weaker_evidence: true });
    for (const id of PEPSICO_TEN) expect(report.explanation).toContain(`Company ${id}`);
    expect(report.explanation).not.toContain("did not change this answer");
    expect(changeEvent(before, after, report)).toMatchObject({ nature: "details_changed", verdict: "changed_and_method_changed", details: { further_added: report.further_added } });
  });

  it("with the same method, new further_candidates are a changed result, not no_change", () => {
    const report = compareSnapshots(answer([]), answer([entry("Q1", 4)]), true);
    expect(report.verdict).toBe("details_changed");
    expect(report).toMatchObject({ result_changed: true, method_changed: false });
    expect(report.explanation).toContain("now in further_candidates: Company Q1");
  });

  it("reports a candidate that leaves further_candidates, and says where it went", () => {
    const before = answer([entry("Q1", 4), entry("Q2", 5), entry("Q3", 6)]);
    const after = { ...answer([entry("Q2", 4)]), result: [...answer([]).result, { id: "Q1", name: "Company Q1" }], excluded: [{ id: "Q3", name: "Company Q3", reason: "Belongs to the group." }] };
    const report = compareSnapshots(before, after, true);
    expect(report.further_removed).toEqual([
      { name: "Company Q1", wikidata_id: "Q1", previous_rank: 4, now: "listed" },
      { name: "Company Q3", wikidata_id: "Q3", previous_rank: 6, now: "left_out" },
    ]);
    expect(report.explanation).toContain("no longer in further_candidates: Company Q1 (now listed), Company Q3 (now left out)");
    const gone = compareSnapshots(answer([entry("Q1", 4)]), answer([]), true);
    expect(gone.further_removed).toEqual([{ name: "Company Q1", wikidata_id: "Q1", previous_rank: 4, now: "not_shown" }]);
    expect(gone.verdict).toBe("details_changed");
  });

  it("reports a change of rank within further_candidates", () => {
    const report = compareSnapshots(answer([entry("Q1", 4), entry("Q2", 5)]), answer([entry("Q2", 4), entry("Q1", 5)]), true);
    expect(report.further_moved).toEqual([
      { name: "Company Q2", wikidata_id: "Q2", previous_rank: 5, rank: 4 },
      { name: "Company Q1", wikidata_id: "Q1", previous_rank: 4, rank: 5 },
    ]);
    expect(report.verdict).toBe("details_changed");
    expect(report.explanation).toContain("moved in further_candidates: Company Q2, Company Q1");
  });

  it("reports a change of evidence strength: confidence, and whether the evidence is weaker", () => {
    const report = compareSnapshots(answer([entry("Q1", 4)]), answer([entry("Q1", 4, { confidence: "medium", weaker_evidence: false })]), true);
    expect(report.further_changes).toEqual([
      { name: "Company Q1", wikidata_id: "Q1", field: "confidence", before: "low", after: "medium" },
      { name: "Company Q1", wikidata_id: "Q1", field: "weaker_evidence", before: true, after: false },
    ]);
    expect(report.verdict).toBe("details_changed");
    expect(report.explanation).toContain("changed in further_candidates: Company Q1");
  });

  it("reports a change of ownership verification: whether it was checked, and what was found", () => {
    const report = compareSnapshots(
      answer([entry("Q1", 4, { ownership_checked: false, ownership: null }), entry("Q2", 5)]),
      answer([entry("Q1", 4), entry("Q2", 5, { ownership: "ownership_unverified" })]),
      true,
    );
    expect(report.further_changes).toEqual([
      { name: "Company Q1", wikidata_id: "Q1", field: "ownership_checked", before: false, after: true },
      { name: "Company Q1", wikidata_id: "Q1", field: "ownership", before: null, after: "independent_company" },
      { name: "Company Q2", wikidata_id: "Q2", field: "ownership", before: "independent_company", after: "ownership_unverified" },
    ]);
    expect(report.verdict).toBe("details_changed");
  });

  it("is no_change only when further_candidates are the same too, and says so when the method changed", () => {
    const same = [entry("Q1", 4), entry("Q2", 5)];
    const report = compareSnapshots(answer(same, "m1"), answer(same, "m2"), true);
    expect(report.verdict).toBe("no_change");
    expect(report).toMatchObject({ result_changed: false, method_changed: true, further_added: [], further_removed: [], further_moved: [], further_changes: [] });
    expect(report.explanation).toContain("did not change this answer");
    expect(changeEvent(answer(same), answer(same), compareSnapshots(answer(same), answer(same), true))).toBeNull();
  });

  it("says when the earlier answer did not record further_candidates, instead of claiming they are the same", () => {
    const report = compareSnapshots(answer(undefined, "m1"), answer([entry("Q1", 4)], "m2"), true);
    expect(report.further_added).toEqual([]);
    expect(report.explanation).toContain("did not record further_candidates");
    expect(report.explanation).not.toContain("did not change this answer");
  });
});

describe("changes outside the list itself (defect 2)", () => {
  const withDetails = (excluded: ListSnapshot["excluded"], classes: ListSnapshot["classes"] = {}) => ({ ...snapshot(["Q1", "Q2"], "s1"), method: "m", excluded, classes });

  // As on 21 December 2026: Suzuki was in Toyota's left_out at 08:12 and gone at 08:46, while the list stayed the same
  // and the answer said no_change.
  it("reports an entry that leaves left_out, even when the list is the same", () => {
    const before = withDetails([{ id: "Q181642", name: "Suzuki Motor Corporation", reason: "It belongs to Toyota: owned by (P127) Toyota, share not stated." }]);
    const after = withDetails([]);
    const report = compareSnapshots(before, after, true);
    expect(report.verdict).toBe("details_changed");
    expect(report.exclusions_removed).toEqual([{ name: "Suzuki Motor Corporation", wikidata_id: "Q181642", previous_reason: "It belongs to Toyota: owned by (P127) Toyota, share not stated." }]);
    expect(report.explanation).toContain("no longer left out: Suzuki Motor Corporation");
    expect(report.explanation).toContain("should not happen");
  });

  it("reports a new exclusion, a changed reason and a changed classification", () => {
    const before = withDetails([{ id: "Q5", name: "Old", reason: "Wikidata lists it as a subsidiary." }], { Q1: { confidence: "medium", relationship: "potential_competitor", ownership: "independent_company" } });
    const after = withDetails(
      [{ id: "Q5", name: "Old", reason: "It belongs to the same group." }, { id: "Q6", name: "New", reason: "It is an airport." }],
      { Q1: { confidence: "high", relationship: "stated_competitor", ownership: "independent_company" } },
    );
    const report = compareSnapshots(before, after, true);
    expect(report.verdict).toBe("details_changed");
    expect(report.exclusions_added).toEqual([{ name: "New", wikidata_id: "Q6", reason: "It is an airport." }]);
    expect(report.exclusion_reasons_changed).toEqual([{ name: "Old", wikidata_id: "Q5", before: "Wikidata lists it as a subsidiary.", after: "It belongs to the same group." }]);
    expect(report.classification_changes.map(({ field, before: was, after: now }) => [field, was, now])).toEqual([["confidence", "medium", "high"], ["relationship", "potential_competitor", "stated_competitor"]]);
    // It is kept in the question's history, as a change of its own kind.
    expect(changeEvent(before, after, report)).toMatchObject({ nature: "details_changed", verdict: "details_changed", details: { exclusions_added: [{ wikidata_id: "Q6" }] } });
  });

  it("names a source change or a method change as the likely cause", () => {
    const before = { ...withDetails([]), sources: { ...withDetails([]).sources, "Wikidata: competitor facts": source("Wikidata: competitor facts", "f1") } };
    const after = { ...withDetails([{ id: "Q7", name: "Gone", reason: "Closed." }]), sources: { ...before.sources, "Wikidata: competitor facts": source("Wikidata: competitor facts", "f2") } };
    expect(compareSnapshots(before, after, true).explanation).toContain("Data from Wikidata: competitor facts changed");
    const byMethod = compareSnapshots(before, { ...after, sources: before.sources, method: "m2" }, true);
    expect(byMethod.verdict).toBe("changed_and_method_changed");
    expect(byMethod.explanation).toContain("method for building this list changed");
  });

  it("reports MarketMind's own change as method_changed even when source data changed at the same time (row 11)", () => {
    // As on staging, 2026-12-26 11:18: the list was the same, SunExpress was no longer left out because of a code
    // change, and Wikipedia's data had changed as well. The report blamed Wikipedia.
    const sources = (fingerprint: string) => ({ ...withDetails([]).sources, "Wikipedia: introductions": source("Wikipedia: introductions", fingerprint) });
    const before = { ...withDetails([{ id: "Q1137136", name: "SunExpress", reason: "Belongs to Lufthansa." }]), sources: sources("w1"), method: "2026-12-26" };
    const after = { ...withDetails([]), sources: sources("w2"), method: "2026-12-26b" };
    const report = compareSnapshots(before, after, true);
    expect(report.verdict).toBe("changed_and_method_changed");
    expect(report.exclusions_removed).toEqual([{ name: "SunExpress", wikidata_id: "Q1137136", previous_reason: "Belongs to Lufthansa." }]);
    expect(report.explanation).toContain("no longer left out: SunExpress");
    expect(report.explanation).toContain("from 2026-12-26 to 2026-12-26b");
    // The source change is still named, but as a second cause, not the cause.
    expect(report.explanation).toContain("Data from Wikipedia: introductions also changed");
    expect(changeEvent(before, after, report)).toMatchObject({ nature: "details_changed", verdict: "changed_and_method_changed" });
    // The same holds when the list itself changed.
    const listChanged = compareSnapshots({ ...before, result: [{ id: "Q1", name: "Q1" }] }, after, true);
    expect(listChanged.verdict).toBe("changed_and_method_changed");
    expect(listChanged.explanation).toContain("Data from Wikipedia: introductions also changed");
    // With the same method on both sides, the same data change is still blamed on the source.
    expect(compareSnapshots({ ...before, method: "m" }, { ...after, method: "m" }, true).verdict).toBe("details_changed");
  });

  describe("a source read for only one of the two answers is called new or no longer read, not changed", () => {
    const OLD = "Wikipedia: introductions";
    const NEW = "Wikidata: current countries of candidates placed by them";
    const answer = (sources: Record<string, string>, order = ["Q1", "Q2"], method = "m1"): ListSnapshot => ({
      answered_at: "2026-12-27T10:00:00.000Z",
      method,
      sources: Object.fromEntries(Object.entries(sources).map(([name, print]) => [name, source(name, print)])),
      result: order.map((id) => ({ id, name: `Company ${id}` })),
      signals: {},
      excluded: [],
      classes: {},
    });

    it("the staging run of 2026-12-27: a source added with a new method, and the list unchanged", () => {
      const report = compareSnapshots(answer({ [OLD]: "a" }, ["Q1", "Q2"], "m1"), answer({ [OLD]: "a", [NEW]: "n" }, ["Q1", "Q2"], "m2"), true);
      expect(report.verdict).toBe("no_change");
      expect(report.changed_sources).toEqual([NEW]);
      expect(report.explanation).not.toMatch(/data from .* changed/);
      expect(report.explanation).toContain(`${NEW} was not read for the last answer`);
      expect(report.explanation).toContain("method changed");
    });

    it("names a changed source and a new one apart when both differ", () => {
      const report = compareSnapshots(answer({ [OLD]: "a" }), answer({ [OLD]: "b", [NEW]: "n" }, ["Q1", "Q3"]), true);
      expect(report.verdict).toBe("source_changed");
      expect(report.explanation).toContain(`data from ${OLD} changed`);
      expect(report.explanation).not.toContain(`data from ${NEW}`);
      expect(report.explanation).not.toContain(`${OLD}, ${NEW}`);
      expect(report.explanation).toContain(`${NEW} was not read for the last answer`);
    });

    it("says a source is no longer read, and does not say its data changed", () => {
      const report = compareSnapshots(answer({ [OLD]: "a", [NEW]: "n" }, ["Q1", "Q2"], "m1"), answer({ [OLD]: "a" }, ["Q1", "Q3"], "m2"), true);
      expect(report.verdict).toBe("changed_and_method_changed");
      expect(report.explanation).toContain(`${NEW} was not read for this answer`);
      expect(report.explanation).not.toMatch(/data from .* changed/i);
    });

    it("a list that changed with only a new source, and the same method, does not claim changed data", () => {
      const report = compareSnapshots(answer({ [OLD]: "a" }), answer({ [OLD]: "a", [NEW]: "n" }, ["Q1", "Q3"]), true);
      expect(report.verdict).toBe("source_changed");
      expect(report.explanation).not.toMatch(/because data from/);
      expect(report.explanation).toContain(`${NEW} was not read for the last answer`);
    });
  });

  describe("a change of route is told apart from a change in the data and in the method (bug 3)", () => {
    const CATEGORY = "Wikidata: category search";
    const SIMILAR = "Wikipedia: similar articles";
    const queryRoute = { route: "search: search_api; descriptions: query_service", sources: [CATEGORY] };
    const indexRoute = { route: "search: search_api; descriptions: search_index", sources: [CATEGORY] };
    /** A list and its sources, read by the given route for the regional search, with the given method. */
    const answer = (order: string[], prints: { category: string; similar: string }, regional: typeof queryRoute, method = "m1"): ListSnapshot => ({
      answered_at: "2026-12-27T10:00:00.000Z",
      method,
      sources: { [SIMILAR]: source(SIMILAR, prints.similar), [CATEGORY]: source(CATEGORY, prints.category) },
      result: order.map((id) => ({ id, name: `Company ${id}` })),
      signals: {},
      excluded: [],
      classes: {},
      routes: { "category search: rest of region": regional },
    });

    it("1. names a change of route as the likely cause, not a change in Wikidata's data", () => {
      const before = answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, queryRoute);
      const after = answer(["Q1", "Q3"], { category: "c2", similar: "s1" }, indexRoute);
      const report = compareSnapshots(before, after, true);
      expect(report.verdict).toBe("route_changed");
      expect(report.route_changes).toEqual([{ step: "category search: rest of region", before: queryRoute.route, after: indexRoute.route, sources: [CATEGORY] }]);
      expect(report.changed_sources).toEqual([CATEGORY]);
      expect(report.explanation).toContain("read by another route");
      expect(report.explanation).not.toMatch(/because data from .* changed/);
      expect(changeEvent(before, after, report)).toMatchObject({ verdict: "route_changed", route_changes: report.route_changes });
    });

    it("2. a change in the data, read by the same route both times, is a source change", () => {
      const report = compareSnapshots(answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, indexRoute), answer(["Q1", "Q3"], { category: "c2", similar: "s1" }, indexRoute), true);
      expect(report.verdict).toBe("source_changed");
      expect(report.route_changes).toEqual([]);
      expect(report.explanation).not.toContain("route");
    });

    it("3. a change of method, with the same routes, is a method change and says nothing of routes", () => {
      const report = compareSnapshots(answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, queryRoute, "m1"), answer(["Q1", "Q3"], { category: "c1", similar: "s1" }, queryRoute, "m2"), true);
      expect(report.verdict).toBe("changed_and_method_changed");
      expect(report.route_changes).toEqual([]);
      expect(report.explanation).not.toContain("route");
    });

    it("4. simultaneous changes: each cause is named, and data read the same way is still blamed on its source", () => {
      // Method, route and Wikipedia's data all changed: the method comes first, and the other two are named.
      const all = compareSnapshots(answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, queryRoute, "m1"), answer(["Q1", "Q3"], { category: "c2", similar: "s2" }, indexRoute, "m2"), true);
      expect(all.verdict).toBe("changed_and_method_changed");
      expect(all.route_changes).toHaveLength(1);
      expect(all.explanation).toContain("read by another route");
      expect(all.explanation).toContain(SIMILAR);
      // Route and Wikipedia's data changed, the method did not: Wikipedia was read the same way, so it is a source change,
      // and the category search's difference is put down to its route.
      const both = compareSnapshots(answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, queryRoute), answer(["Q1", "Q3"], { category: "c2", similar: "s2" }, indexRoute), true);
      expect(both.verdict).toBe("source_changed");
      expect(both.explanation).toContain(`data from ${SIMILAR} changed`);
      expect(both.explanation).toContain("read by another route");
      // Only the route changed, and the list did not: no change, but the route is named and the new route kept.
      const routeOnly = compareSnapshots(answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, queryRoute), answer(["Q1", "Q2"], { category: "c2", similar: "s1" }, indexRoute), true);
      expect(routeOnly.verdict).toBe("no_change");
      expect(routeOnly.explanation).toContain("read by another route");
    });

    it("says when the earlier answer did not record its routes, so a change of route cannot be ruled out", () => {
      const { routes: _, ...older } = answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, queryRoute);
      const report = compareSnapshots(older, answer(["Q1", "Q3"], { category: "c2", similar: "s1" }, indexRoute), true);
      expect(report.verdict).toBe("source_changed");
      expect(report.route_changes).toEqual([]);
      expect(report.explanation).toContain("did not record which route");
    });

    it("keeps the new route when only the route changed, so the next answer is compared with it", async () => {
      const values = new Map<string, string>();
      const kv = { get: async (key: string) => values.get(key) ?? null, put: async (key: string, value: string) => void values.set(key, value) };
      const ask = async (value: ListSnapshot) => {
        const pending: Promise<unknown>[] = [];
        const report = await withStore({ kv, waitUntil: (task) => void pending.push(task) }, () => compareWithPrevious("route question", value, true));
        await Promise.all(pending);
        return report;
      };
      await ask(answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, queryRoute));
      const second = await ask({ ...answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, indexRoute), answered_at: "2026-12-27T10:05:00.000Z" });
      expect(second.verdict).toBe("no_change");
      const third = await ask({ ...answer(["Q1", "Q2"], { category: "c1", similar: "s1" }, indexRoute), answered_at: "2026-12-27T10:06:00.000Z" });
      expect(third.route_changes).toEqual([]);
      expect(third.previous_answer_at).toBe("2026-12-27T10:05:00.000Z");
    });
  });

  it("says no_change only when nothing at all differs, and says when the earlier answer did not record exclusions", () => {
    const same = withDetails([{ id: "Q5", name: "Old", reason: "Closed." }], { Q1: { confidence: "medium" } });
    expect(compareSnapshots(same, same, true)).toMatchObject({ verdict: "no_change", exclusions_added: [], classification_changes: [] });
    const older = { ...snapshot(["Q1", "Q2"], "s1"), method: "m" };
    const report = compareSnapshots(older, same, true);
    expect(report.verdict).toBe("no_change");
    expect(report.explanation).toContain("did not record the entries left out");
  });
});
