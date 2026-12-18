import { z } from "zod";
import { cleanText } from "../utils/validation";
import { load } from "./load";
import { readSetting } from "./registry";

const schema = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      title: z.string().nullable(),
      doi: z.string().nullable(),
      publication_date: z.string().nullable(),
      cited_by_count: z.number(),
      primary_location: z.object({ source: z.object({ display_name: z.string() }).nullable().optional() }).nullable(),
    }),
  ),
});

export interface Paper {
  title: string;
  journal: string | null;
  published: string | null;
  citations: number;
  url: string;
}

const isTrustedLink = (url: string) => /^https:\/\/(doi\.org|openalex\.org)\//.test(url);

/**
 * Finds papers from the last eight years whose title is about the topic. Only the title, journal and date are
 * used: describing the findings of a paper that was not read would not be evidence.
 */
export async function findPapers(topic: string, limit = 5): Promise<Paper[]> {
  const words = topic.replace(/[^\p{L}\p{N} -]/gu, " ").trim();
  const url = new URL("https://api.openalex.org/works");
  url.search = new URLSearchParams({
    filter: `title.search:${words},type:article,from_publication_date:${new Date().getUTCFullYear() - 8}-01-01`,
    sort: "cited_by_count:desc",
    "per-page": "15",
    select: "id,title,doi,publication_date,primary_location,cited_by_count",
  }).toString();
  const cacheKey = url.href;
  const key = readSetting("OPENALEX_API_KEY");
  if (key) url.searchParams.set("api_key", key);

  const { results } = await load("openalex", schema, url, { operation: "paper search", timeoutMs: 10_000, maxBytes: 400_000, cacheKey });
  return results
    .flatMap(({ id, doi, title, primary_location, publication_date, cited_by_count }): Paper[] => {
      const link = doi && isTrustedLink(doi) ? doi : id;
      if (!title || !isTrustedLink(link)) return [];
      const journal = primary_location?.source?.display_name;
      return [
        {
          title: cleanText(title.replace(/<[^>]*>/g, "")),
          journal: journal ? cleanText(journal) : null,
          published: publication_date,
          citations: cited_by_count,
          url: link,
        },
      ];
    })
    .slice(0, limit);
}
