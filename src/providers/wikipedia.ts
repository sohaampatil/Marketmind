import { z } from "zod";
import { TtlCache } from "../utils/cache";
import type { Citation } from "../utils/citations";
import { fetchJson } from "../utils/http";
import { parseReply } from "../utils/parse-reply";
import { cleanText } from "../utils/validation";

const PROVIDER = "Wikipedia";
/** The most articles that Wikipedia introduces in one request. */
export const MAX_ARTICLES = 20;
const MAX_SUMMARY_LENGTH = 600;

export interface Article {
  /** The first two sentences of the article. */
  summary: string;
  /** True if the article says the company "was" something, so it has probably closed or merged. */
  describedAsPast: boolean;
  source: Citation;
}

const linksSchema = z.object({
  entities: z.record(
    z.string(),
    z.object({ sitelinks: z.object({ enwiki: z.object({ title: z.string() }).optional() }).optional() }),
  ),
});
const articlesSchema = z.object({
  query: z.object({ pages: z.array(z.object({ title: z.string(), extract: z.string().optional() })) }).optional(),
});

const cache = new TtlCache<Article | null>(60 * 60 * 1000, 500);

export function clearWikipediaCache(): void {
  cache.clear();
}

/** The first main verb, skipping asides such as "Acme, which was the first airline, is a company". */
const MAIN_VERB = /(?<!\b(?:which|that|who) )\b(is|are|was|were) (?:an?|the|one)\b/i;

export function isDescribedAsPast(summary: string): boolean {
  return /^w/i.test(MAIN_VERB.exec(summary)?.[1] ?? "");
}

/**
 * Finds the English Wikipedia introduction for Wikidata entries. Entries without an article are left out.
 * Uses two requests for up to 20 entries.
 */
export async function getArticles(ids: string[]): Promise<Map<string, Article>> {
  const wanted = ids.filter((id) => /^Q\d+$/.test(id)).slice(0, MAX_ARTICLES);
  const unseen = wanted.filter((id) => cache.get(id) === undefined);
  if (unseen.length > 0) await loadArticles(unseen);
  return new Map(
    wanted.flatMap((id): [string, Article][] => {
      const article = cache.get(id);
      return article ? [[id, article]] : [];
    }),
  );
}

async function loadArticles(ids: string[]): Promise<void> {
  const { entities } = await request(linksSchema, "www.wikidata.org", {
    action: "wbgetentities",
    ids: ids.join("|"),
    props: "sitelinks",
    sitefilter: "enwiki",
  });
  const titles = new Map(ids.map((id) => [id, entities[id]?.sitelinks?.enwiki?.title]));
  const known = [...titles.values()].filter((title) => title !== undefined);

  const summaries = new Map<string, string>();
  if (known.length > 0) {
    const { query } = await request(articlesSchema, "en.wikipedia.org", {
      action: "query",
      prop: "extracts",
      exintro: "1",
      explaintext: "1",
      exsentences: "2",
      exlimit: String(MAX_ARTICLES),
      titles: known.join("|"),
    });
    for (const { title, extract } of query?.pages ?? []) {
      if (extract) summaries.set(title, cleanText(extract, MAX_SUMMARY_LENGTH));
    }
  }

  const retrievedAt = new Date().toISOString();
  for (const [id, title] of titles) {
    const summary = title ? summaries.get(title) : undefined;
    cache.set(id, title && summary ? toArticle(title, summary, retrievedAt) : null);
  }
}

function toArticle(title: string, summary: string, retrievedAt: string): Article {
  return {
    summary,
    describedAsPast: isDescribedAsPast(summary),
    source: {
      source_name: "Wikipedia",
      source_url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
      retrieved_at: retrievedAt,
      data_type: "Community-edited encyclopedia article",
      evidence_status: "source_derived",
      attribution: `Wikipedia contributors, "${cleanText(title)}", opening sentences only. Licensed under CC BY-SA 4.0.`,
    },
  };
}

async function request<T>(schema: z.ZodType<T>, host: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`https://${host}/w/api.php`);
  url.search = new URLSearchParams({ ...params, format: "json", formatversion: "2" }).toString();
  return parseReply(PROVIDER, schema, await fetchJson(url, { provider: PROVIDER }));
}

export interface LeftOut {
  name: string;
  reason: string;
  source: Citation;
}

/**
 * Removes companies that Wikipedia describes in the past tense. Wikidata often has no closing date for them.
 * If Wikipedia cannot be reached, nothing is removed and `checked` is false.
 */
export async function removePastCompanies<T extends { id: string; name: string }>(
  companies: T[],
): Promise<{ current: T[]; leftOut: LeftOut[]; checked: boolean }> {
  let articles: Map<string, Article>;
  try {
    articles = await getArticles(companies.map(({ id }) => id));
  } catch {
    return { current: companies, leftOut: [], checked: false };
  }
  const isPast = ({ id }: T) => articles.get(id)?.describedAsPast === true;
  return {
    current: companies.filter((company) => !isPast(company)),
    leftOut: companies.filter(isPast).map(({ id, name }) => ({
      name,
      reason: "Wikipedia describes it in the past tense, so it has probably closed, merged or been renamed.",
      source: articles.get(id)!.source,
    })),
    checked: true,
  };
}

/** Explains how far the results can be trusted to contain only active companies. */
export const closureNote = (checked: boolean) =>
  checked
    ? "Companies that Wikipedia describes in the past tense were left out. Others may still have closed, especially those without a Wikipedia article."
    : "Wikipedia could not be reached to check for closed companies, so some of these may have closed or merged.";
