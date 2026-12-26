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

/** The entry file and the modules of this project that it imports, except those that cannot change a list. */
function listCode(): string[] {
  const source = readFileSync(ENTRY, "utf8");
  const imported = [...source.matchAll(/from "(\.{1,2}\/[^"]+)"/g)].map(([, path]) => new URL(`${path}.ts`, new URL(ENTRY, "file:///x/")).pathname.slice("/x/".length));
  return [ENTRY, ...new Set(imported)].filter((file) => !NOT_LIST_CODE.has(file)).sort();
}

/** The code as it runs: without comments, types or layout, and with the same line endings on every machine. */
const runnable = (file: string) => transformSync(readFileSync(file, "utf8").replace(/\r\n/g, "\n"), { loader: "ts", minifyWhitespace: true, legalComments: "none" }).code;

function current(): { fingerprint: string; files: string[] } {
  const files = listCode();
  const hash = createHash("sha256");
  for (const file of files) hash.update(`${file}\n${runnable(file)}\n`);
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
});
