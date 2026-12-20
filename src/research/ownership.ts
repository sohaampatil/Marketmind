import { commonName } from "../utils/company-name";
import { sentences } from "../utils/competition";
import { byEntityId } from "../utils/entity-id";

/**
 * Ownership chains: a brand can belong to a subsidiary that belongs to a parent company. Matutano is part of Frito-Lay
 * (Wikipedia says so; Wikidata records no owner for it), and Frito-Lay is a subsidiary of PepsiCo (Wikidata). Each link
 * keeps its evidence, and says whether it is a Wikidata statement or a name that MarketMind matched in Wikipedia's text.
 * The second is weaker, so it is labelled as inferred. Wikidata's owner statements (P127) also list shareholders such as
 * index funds, so an owner counts only when it is the company asked about or a member of its group; it never joins two
 * other companies.
 */

export interface EntityLink {
  id: string;
  label: string;
}

/** What a Wikipedia introduction says about who owns the company, with the sentence that says it. */
export interface TextOwner {
  /** The owner's name as written, such as "Frito Lay". */
  name: string;
  relation: LinkRelation;
  sentence: string;
  url: string;
}

export interface OwnershipNode {
  id: string;
  name: string;
  /** Wikidata's "instance of" labels. */
  types: string[];
  parents: EntityLink[];
  owners: EntityLink[];
  subsidiaries: EntityLink[];
  text?: TextOwner | null;
}

export type LinkRelation = "subsidiary" | "brand" | "operating_division" | "acquired_entity" | "owned";
export type Role =
  | "the_company"
  | "parent_company"
  | "subsidiary"
  | "brand"
  | "operating_division"
  | "acquired_entity"
  | "same_group_affiliate"
  | "independent_company";

export interface ChainLink {
  from: EntityLink;
  to: EntityLink;
  relation: LinkRelation;
  /** "verified" for a Wikidata statement; "inferred" for an owner named in Wikipedia's text and matched by name. */
  basis: "verified" | "inferred";
  evidence: { source: "Wikidata" | "Wikipedia"; url: string; statement?: string; quote?: string };
}

export interface Ownership {
  role: Role;
  /** From the entry up to the company asked about, or to the top owner found. Empty for an independent company. */
  chain: ChainLink[];
  ultimate_parent: EntityLink | null;
  explanation: string;
}

const entryUrl = (id: string) => `https://www.wikidata.org/wiki/${id}`;

/** Membership is not ownership: "part of Star Alliance" or "part of the FTSE 100". */
const NOT_OWNERSHIP = /\b(alliance|index|association|consortium|federation|league|network|programme|program|family|series|initiative|campaign|movement|coalition|cooperative|co-operative)\b/i;
const OWNER_PHRASE =
  /\b(wholly[- ]owned subsidiary of|subsidiary of|division of|unit of|brand (?:of|owned by)|owned by|acquired by|part of|under (?:the )?ownership of)\s+(?:the\s+)?([^.,;()]{3,80})/i;
const RELATIONS: [RegExp, LinkRelation][] = [
  [/subsidiary/i, "subsidiary"],
  [/division|unit/i, "operating_division"],
  [/brand/i, "brand"],
  [/acquired/i, "acquired_entity"],
];

/** The first run of capitalised words: "multinational Frito Lay" gives "Frito Lay". */
export function properName(phrase: string): string | null {
  const match = /\p{Lu}[\p{L}\p{N}&'’.-]*(?:\s+(?:of|and|&|de|du)?\s*\p{Lu}[\p{L}\p{N}&'’.-]*)*/u.exec(phrase);
  return match ? match[0].replace(/\s+(?:of|and|&|de|du)$/u, "").trim() : null;
}

/** Reads who owns a company from its Wikipedia introduction, or null. Only the first statement of ownership counts. */
export function textOwner(intro: string, url: string): TextOwner | null {
  for (const sentence of sentences(intro)) {
    const match = OWNER_PHRASE.exec(sentence);
    if (!match) continue;
    const phrase = match[2]!.replace(/ (?:since|that|which|who|with|after|until|in \d{4})\b.*$/, "");
    if (NOT_OWNERSHIP.test(phrase)) continue;
    const name = properName(phrase);
    if (!name || name.length < 3) continue;
    const relation = RELATIONS.find(([pattern]) => pattern.test(match[1]!))?.[1] ?? "owned";
    return { name, relation, sentence: sentence.slice(0, 400), url };
  }
  return null;
}

/** Lower case, accents and hyphens gone, legal suffixes gone: "Frito-Lay" and "Frito Lay" become "frito lay". */
const normalise = (name: string) => commonName(name.replace(/[-‐–]/g, " ")).replace(/\s+/g, " ").trim();

/** The known entry whose name the text names, preferring the longest name. Names shorter than 3 letters never match. */
export function matchName(name: string, known: readonly EntityLink[]): EntityLink | null {
  const text = ` ${normalise(name)} `;
  let best: EntityLink | null = null;
  for (const link of known) {
    const label = normalise(link.label);
    if (label.length < 3 || !text.includes(` ${label} `)) continue;
    if (!best || label.length > normalise(best.label).length) best = link;
  }
  return best;
}

/** The company asked about, its parents and its subsidiaries, as Wikidata records them. Only these can absorb a candidate. */
export interface Group {
  company: OwnershipNode;
  /** Id to how it belongs: the company, a parent above it, or a subsidiary below it. A parent found up a chain keeps the chain. */
  members: Map<string, { link: EntityLink; place: "company" | "parent" | "subsidiary"; via?: ChainLink[] }>;
}

/**
 * The group of the company asked about: itself, its parents (P749), the owners found up its own chain (each with the
 * chain that leads to it), and its subsidiaries (P355).
 */
export function groupOf(company: OwnershipNode, ownChain: readonly ChainLink[] = []): Group {
  const members: Group["members"] = new Map([[company.id, { link: { id: company.id, label: company.name }, place: "company" }]]);
  ownChain.forEach((step, index) => {
    if (!members.has(step.to.id)) members.set(step.to.id, { link: step.to, place: "parent", via: ownChain.slice(0, index + 1) });
  });
  for (const link of company.parents) if (!members.has(link.id)) members.set(link.id, { link, place: "parent" });
  for (const link of company.subsidiaries) if (!members.has(link.id)) members.set(link.id, { link, place: "subsidiary" });
  return { company, members };
}

const BRAND = /\bbrand\b/i;
const DIVISION = /\bdivision\b/i;

/** The kind of entry, from Wikidata's types: brand, division or company. */
const typeRelation = (node: OwnershipNode | undefined): LinkRelation =>
  node?.types.some((type) => BRAND.test(type)) ? "brand" : node?.types.some((type) => DIVISION.test(type)) ? "operating_division" : "subsidiary";

/**
 * The links one step up from an entry: Wikidata parents (P749), parents that list it as a subsidiary (P355), owners
 * (P127, only into the group), and the owner named in its Wikipedia introduction, once matched to a known id.
 */
function linksUp(node: OwnershipNode, nodes: ReadonlyMap<string, OwnershipNode>, group: Group, textIds: ReadonlyMap<string, EntityLink>): ChainLink[] {
  const self = { id: node.id, label: node.name };
  const links: ChainLink[] = [];
  const seen = new Set<string>();
  const add = (link: ChainLink) => {
    if (link.to.id === node.id || seen.has(link.to.id)) return;
    seen.add(link.to.id);
    links.push(link);
  };
  for (const parent of [...node.parents].sort((a, b) => byEntityId(a.id, b.id))) {
    add({ from: self, to: parent, relation: typeRelation(node), basis: "verified", evidence: { source: "Wikidata", url: entryUrl(node.id), statement: `${node.name}: parent organisation (P749) ${parent.label}` } });
  }
  const listing = [...nodes.values(), group.company].filter((other) => other.subsidiaries.some(({ id }) => id === node.id)).sort((a, b) => byEntityId(a.id, b.id));
  for (const parent of listing) {
    add({ from: self, to: { id: parent.id, label: parent.name }, relation: typeRelation(node), basis: "verified", evidence: { source: "Wikidata", url: entryUrl(parent.id), statement: `${parent.name}: subsidiary (P355) ${node.name}` } });
  }
  for (const owner of node.owners) {
    if (!group.members.has(owner.id)) continue;
    add({ from: self, to: owner, relation: typeRelation(node) === "subsidiary" ? "owned" : typeRelation(node), basis: "verified", evidence: { source: "Wikidata", url: entryUrl(node.id), statement: `${node.name}: owned by (P127) ${owner.label}` } });
  }
  const said = node.text ? textIds.get(node.text.name) : undefined;
  if (node.text && said) {
    add({ from: self, to: said, relation: node.text.relation, basis: "inferred", evidence: { source: "Wikipedia", url: node.text.url, quote: node.text.sentence } });
  }
  return links;
}

const MAX_DEPTH = 4;

/**
 * Follows ownership up from an entry, breadth first, until it reaches the group of the company asked about, or runs out
 * of known links. Only entries whose facts were loaded can be followed further up.
 */
export function chainToGroup(start: OwnershipNode, nodes: ReadonlyMap<string, OwnershipNode>, group: Group, textIds: ReadonlyMap<string, EntityLink>): { chain: ChainLink[]; reached: boolean; top: EntityLink | null } {
  let frontier: { node: OwnershipNode; chain: ChainLink[] }[] = [{ node: start, chain: [] }];
  const visited = new Set([start.id]);
  let longest: ChainLink[] = [];
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth += 1) {
    const next: typeof frontier = [];
    for (const { node, chain } of frontier) {
      for (const link of linksUp(node, nodes, group, textIds)) {
        if (visited.has(link.to.id)) continue;
        visited.add(link.to.id);
        const path = [...chain, link];
        if (group.members.has(link.to.id)) return { chain: path, reached: true, top: link.to };
        if (path.length > longest.length) longest = path;
        const loaded = nodes.get(link.to.id);
        if (loaded) next.push({ node: loaded, chain: path });
      }
    }
    frontier = next;
  }
  return { chain: longest, reached: false, top: longest.at(-1)?.to ?? null };
}

const describeLink = (link: ChainLink) =>
  link.basis === "verified"
    ? `${link.from.label} → ${link.to.label} (Wikidata: ${link.evidence.statement})`
    : `${link.from.label} → ${link.to.label} (Wikipedia: "${link.evidence.quote}"; the name was matched by MarketMind, so this link is inferred)`;

/** Where an entry stands relative to the company asked about, with the chain that shows it. */
export function ownershipOf(start: OwnershipNode, nodes: ReadonlyMap<string, OwnershipNode>, group: Group, textIds: ReadonlyMap<string, EntityLink>): Ownership {
  const company = group.company;
  const member = group.members.get(start.id);
  if (member?.place === "company") return { role: "the_company", chain: [], ultimate_parent: null, explanation: "This is the company asked about." };
  if (member?.place === "parent") {
    return {
      role: "parent_company",
      chain: member.via ?? [],
      ultimate_parent: null,
      explanation: member.via ? `It owns ${company.name}: ${member.via.map(describeLink).join("; then ")}.` : `Wikidata lists it as a parent organisation of ${company.name}.`,
    };
  }
  if (member?.place === "subsidiary") {
    const link: ChainLink = { from: { id: start.id, label: start.name }, to: { id: company.id, label: company.name }, relation: typeRelation(start), basis: "verified", evidence: { source: "Wikidata", url: entryUrl(company.id), statement: `${company.name}: subsidiary (P355) ${start.name}` } };
    return { role: link.relation === "owned" ? "subsidiary" : link.relation, chain: [link], ultimate_parent: { id: company.id, label: company.name }, explanation: `Belongs to ${company.name}: ${describeLink(link)}.` };
  }
  const { chain, reached, top } = chainToGroup(start, nodes, group, textIds);
  if (!reached) {
    return {
      role: "independent_company",
      chain,
      ultimate_parent: top,
      explanation: chain.length > 0
        ? `No link to ${company.name} was found. Its owners as found: ${chain.map(describeLink).join("; ")}.`
        : `No owner linking it to ${company.name} was found in Wikidata or in its Wikipedia introduction.`,
    };
  }
  const end = group.members.get(top!.id)!;
  const first = chain[0]!;
  const role: Role = end.place === "parent" ? "same_group_affiliate" : first.relation === "owned" || first.relation === "subsidiary" ? "subsidiary" : first.relation;
  const path = chain.map(describeLink).join("; then ");
  return {
    role,
    chain,
    ultimate_parent: end.place === "parent" ? top : { id: company.id, label: company.name },
    explanation: end.place === "parent"
      ? `It belongs to ${top!.label}, which also owns ${company.name}: ${path}${end.via ? `; and ${end.via.map(describeLink).join("; then ")}` : ""}.`
      : `It belongs to ${company.name}: ${path}${end.place === "subsidiary" ? `; and Wikidata lists ${top!.label} as a subsidiary of ${company.name}` : ""}.`,
  };
}

/** Loads more facts, as the caller's Wikidata and Wikipedia lookups do. Both may fail; the chain then stops where it is. */
export interface OwnershipLoaders {
  facts: (links: EntityLink[]) => Promise<OwnershipNode[]>;
  /** Wikipedia article titles to Wikidata ids. */
  byName: (names: string[]) => Promise<Map<string, EntityLink>>;
}

/** At most this many entries are looked up at each level, so a chain never costs more than a few requests. */
const MAX_LOOKUPS = 10;
const MAX_LEVELS = 2;

/**
 * Resolves the ownership of each candidate relative to the company asked about. First with what is already known, then
 * by looking up owners named in Wikipedia that are not yet known (one Wikipedia request), and by loading the facts of
 * owners not yet loaded (one Wikidata request per level, at most two levels). A failed lookup leaves the chains as far as
 * they got; `complete` is then false, and an "independent" result means only that no link was found.
 */
export async function resolveOwnership(
  company: OwnershipNode,
  candidates: readonly OwnershipNode[],
  loaders: OwnershipLoaders,
  ownChain: readonly ChainLink[] = [],
): Promise<{ results: Map<string, Ownership>; complete: boolean; lookups: number }> {
  const group = groupOf(company, ownChain);
  const nodes = new Map(candidates.map((node): [string, OwnershipNode] => [node.id, node]));
  const known = () => [...group.members.values()].map(({ link }) => link).concat([...nodes.values()].map(({ id, name }) => ({ id, label: name })));
  const textIds = new Map<string, EntityLink>();
  let complete = true;
  let lookups = 0;

  const matchTexts = () => {
    for (const node of nodes.values()) {
      if (!node.text || textIds.has(node.text.name)) continue;
      const match = matchName(node.text.name, known());
      if (match) textIds.set(node.text.name, match);
    }
  };
  matchTexts();
  const unknownNames = [...new Set([...nodes.values()].flatMap((node) => (node.text && !textIds.has(node.text.name) ? [node.text.name] : [])))].slice(0, MAX_LOOKUPS);
  if (unknownNames.length > 0) {
    try {
      lookups += 1;
      for (const [name, link] of await loaders.byName(unknownNames)) textIds.set(name, link);
    } catch {
      complete = false;
    }
  }

  for (let level = 0; level < MAX_LEVELS; level += 1) {
    const pending = new Map<string, EntityLink>();
    for (const node of candidates) {
      const { reached, chain } = chainToGroup(node, nodes, group, textIds);
      const top = chain.at(-1)?.to;
      if (!reached && top && !nodes.has(top.id) && !group.members.has(top.id)) pending.set(top.id, top);
    }
    const wanted = [...pending.values()].sort((a, b) => byEntityId(a.id, b.id)).slice(0, MAX_LOOKUPS);
    if (wanted.length === 0) break;
    try {
      lookups += 1;
      for (const node of await loaders.facts(wanted)) nodes.set(node.id, node);
    } catch {
      complete = false;
      break;
    }
    matchTexts();
  }
  const results = new Map(candidates.map((node): [string, Ownership] => [node.id, ownershipOf(node, nodes, group, textIds)]));
  return { results, complete, lookups };
}
