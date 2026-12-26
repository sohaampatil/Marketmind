import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";
import { LIST_METHOD } from "../src/tools/find-competitors";

/**
 * LIST_METHOD is stored with every competitor list, so that a list changed by MarketMind's own code is reported as
 * method_changed, not blamed on Wikidata or Wikipedia. It is written by hand, and on 2026-12-26 a change to the
 * ownership rules (commit 04a292d) went out without it: a change MarketMind made was blamed on Wikipedia.
 *
 * This test keeps a fingerprint of the code that builds the list: find-competitors.ts and the modules it imports,
 * with comments, types and layout removed, so that those alone never count as a change. When the code changes, the
 * test fails until the change is recorded, in one of two ways:
 *   - it can change a list, an entry left out, a reason or a classification: change LIST_METHOD, then record it;
 *   - it cannot change any answer (a rename, a refactor, a new log line): record it without changing LIST_METHOD.
 * To record it: MM_UPDATE_METHOD_LOCK=1 npx vitest run tests/list-method.test.ts
 * The lock file then shows, in the commit, which of the two was chosen.
 */
const LOCK = "tests/list-method.lock.json";
const ENTRY = "src/tools/find-competitors.ts";
/** Imports that cannot change a list: they compare answers, keep track of failures, or wrap the reply. */
const NOT_LIST_CODE = new Set(["src/research/snapshot.ts", "src/utils/request-scope.ts", "src/utils/errors.ts", "src/utils/tool-result.ts", "src/utils/citations.ts"]);

interface Lock {
  method: string;
  fingerprint: string;
  files: string[];
  last_recorded: "method changed" | "code changed, recorded as unable to change any answer" | "first record";
}

type Read = (file: string) => string;
const readSource: Read = (file) => readFileSync(file, "utf8");

/** The files that a relative import in this file names: "../utils/http" is src/utils/http.ts. */
const importsOf = (file: string, source: string) =>
  [...source.matchAll(/(?:from|import)\s*"(\.{1,2}\/[^"]+)"/g)].map(([, path]) => new URL(`${path!.replace(/\.(?:js|ts)$/, "")}.ts`, new URL(file, "file:///x/")).pathname.slice("/x/".length));

/**
 * The entry file and every module of this project that it depends on, directly or through other modules, except
 * those that cannot change a list (and what only they import). A change anywhere in the chain counts: on 2026-12-26
 * row 12 was a change in wikidata-search-index.ts, which find-competitors.ts does not import itself.
 */
function listCode(read: Read = readSource): string[] {
  const seen = new Set<string>();
  const queue = [ENTRY];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (seen.has(file) || NOT_LIST_CODE.has(file)) continue;
    seen.add(file);
    queue.push(...importsOf(file, read(file)));
  }
  return [...seen].sort();
}

/** The code as it runs: without comments, types or layout, and with the same line endings on every machine. */
const runnable = (source: string) => transformSync(source.replace(/\r\n/g, "\n"), { loader: "ts", minifyWhitespace: true, legalComments: "none" }).code;

function current(read: Read = readSource): { fingerprint: string; files: string[] } {
  const files = listCode(read);
  const hash = createHash("sha256");
  for (const file of files) hash.update(`${file}\n${runnable(read(file))}\n`);
  return { fingerprint: hash.digest("hex").slice(0, 16), files };
}

describe("LIST_METHOD is changed with the code that builds the list (row 11)", () => {
  const now = current();
  const read = (): Lock | null => {
    try {
      return JSON.parse(readFileSync(LOCK, "utf8")) as Lock;
    } catch {
      return null;
    }
  };

  if (process.env.MM_UPDATE_METHOD_LOCK === "1") {
    const before = read();
    const lock: Lock = {
      method: LIST_METHOD,
      fingerprint: now.fingerprint,
      files: now.files,
      last_recorded: !before ? "first record" : before.method !== LIST_METHOD ? "method changed" : "code changed, recorded as unable to change any answer",
    };
    writeFileSync(LOCK, `${JSON.stringify(lock, null, 2)}\n`);
  }

  it("has a recorded fingerprint for the code as it is now", () => {
    const lock = read();
    expect(lock, `${LOCK} is missing: run MM_UPDATE_METHOD_LOCK=1 npx vitest run tests/list-method.test.ts`).not.toBeNull();
    expect(lock!.method, `LIST_METHOD changed without being recorded: run MM_UPDATE_METHOD_LOCK=1 npx vitest run tests/list-method.test.ts`).toBe(LIST_METHOD);
    expect(
      lock!.fingerprint,
      `The code that builds the competitor list changed (${now.files.join(", ")}). If the change can alter a list, an entry left out, ` +
        "a reason or a classification, change LIST_METHOD in src/tools/find-competitors.ts first. Then record it with " +
        "MM_UPDATE_METHOD_LOCK=1 npx vitest run tests/list-method.test.ts",
    ).toBe(now.fingerprint);
  });

  it("ignores comments, types and layout, but not code", () => {
    const code = "const share = 0.5; export const isControl = (value: number) => value > share;";
    const same = `// The share above which a holding is control.\nconst share = 0.5;\n\nexport const isControl = (value: number): boolean => value > share; /* strict */\r\n`;
    const changed = "const share = 0.5; export const isControl = (value: number) => value >= share;";
    const run = (text: string) => transformSync(text.replace(/\r\n/g, "\n"), { loader: "ts", minifyWhitespace: true, legalComments: "none" }).code;
    expect(run(same)).toBe(run(code));
    expect(run(changed)).not.toBe(run(code));
  });

  it("covers the ownership rules and the scoring, which decide the list", () => {
    expect(now.files).toEqual(expect.arrayContaining(["src/research/ownership.ts", "src/research/competitor-scoring.ts", "src/utils/competition.ts", "src/utils/regions.ts"]));
    expect(now.files).not.toContain("src/research/snapshot.ts");
  });

  it("covers modules that find-competitors.ts reaches only through other modules (row 12)", () => {
    const INDEX = "src/providers/wikidata-search-index.ts";
    // It is not imported by find-competitors.ts itself, only through wikidata-industry.ts.
    expect(importsOf(ENTRY, readSource(ENTRY))).not.toContain(INDEX);
    expect(now.files).toEqual(expect.arrayContaining([INDEX, "src/providers/wikidata-entities.ts", "src/utils/http.ts"]));
    // A change to its code changes the fingerprint; a comment added to it does not.
    const edited = (change: (source: string) => string): Read => (file) => (file === INDEX ? change(readSource(file)) : readSource(file));
    expect(current(edited((source) => source.replace("const DESCRIBED = 100;", "const DESCRIBED = 99;"))).fingerprint).not.toBe(now.fingerprint);
    expect(current(edited((source) => `// A comment.\n${source}`)).fingerprint).toBe(now.fingerprint);
  });

  it("follows every relative import, and leaves out what cannot change a list", () => {
    const sources: Record<string, string> = {
      [ENTRY]: 'import { a } from "../utils/a";\nimport type { T } from "./t";',
      "src/utils/a.ts": 'export { b } from "./b.js";\nimport { s } from "../research/snapshot";',
      "src/utils/b.ts": "export const b = 1;",
      "src/tools/t.ts": "export type T = number;",
    };
    expect(listCode((file) => sources[file] ?? "")).toEqual([ENTRY, "src/tools/t.ts", "src/utils/a.ts", "src/utils/b.ts"]);
  });
});
