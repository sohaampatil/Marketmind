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
 *
 * How much is held matters. Wikidata can record the share (P1107) on an owner (P127) or subsidiary (P355) statement:
 * Toyota holds 20% of Subaru Corporation, which makes Toyota a shareholder, not Subaru's owner. A share above 50% is
 * control; 50% exactly is control only if a parent-organisation (P749) or subsidiary (P355) statement says so, because
 * a 50:50 joint venture belongs to neither partner; less than 50% is a minority stake. Such stakes are reported, with
 * the share and the statement, but never used to leave a company out. Shares that disagree (30% and 60% for the same
 * owner) are reported as conflicting, and are not used to leave a company out either.
 *
 * A statement that gives no share is read for what it says, and checked against the other entry:
 * - "Owned by" (P127) also lists shareholders (Suzuki's entry lists Toyota, which holds about 5%), so with no share it
 *   is control only if the owned entry also names the owner as its parent organisation (P749), or is a brand or
 *   division, which are not held in part. Otherwise it is a holding of unknown size, and the company is listed, with
 *   its ownership marked unverified.
 * - "Subsidiary" (P355) says that the parent controls it. With no share it is control unless the subsidiary's own entry
 *   names another parent organisation: Lufthansa's entry lists ITA Airways (41% held in 2026), while ITA's own entry
 *   names the Government of Italy. Such a company is listed, with its ownership marked unclear. In a sample of 168
 *   such statements (December 2026), 143 were confirmed by the subsidiary's entry, 11 named another parent and 14 said
 *   nothing; a statement the subsidiary does not confirm says so in its evidence.
 */

/** What a recorded share means for control. */
export type ShareKind = "full" | "majority" | "half" | "minority" | "not_stated" | "conflicting";

export interface Share {
  kind: ShareKind;
  /** The shares Wikidata records, from 0 to 1, lowest first. Empty if none is stated. */
  values: number[];
}

/** A share at or above this is the whole company; values a rounding away from 50% count as 50%. */
const FULL = 0.995;
const HALF_BAND = 0.005;

/** What the shares recorded for one holder add up to. Values from statements without a share are not in the list. */
export function shareOf(values: readonly number[] | undefined): Share {
  const sorted = [...new Set(values ?? [])].sort((a, b) => a - b);
  if (sorted.length === 0) return { kind: "not_stated", values: [] };
  const controlling = sorted.filter((value) => value > 0.5 + HALF_BAND);
  if (controlling.length === sorted.length) return { kind: sorted.every((value) => value >= FULL) ? "full" : "majority", values: sorted };
  if (controlling.length > 0) return { kind: "conflicting", values: sorted };
  return { kind: sorted.every((value) => Math.abs(value - 0.5) <= HALF_BAND) ? "half" : "minority", values: sorted };
}

/**
 * Whether a statement with this share makes one company part of the other's group. An owner statement (P127) at 50% is
 * not enough on its own; a subsidiary statement (P355) at 50% says in itself that the parent controls it.
 */
export function isControl(share: Share, statement: "P127" | "P355"): boolean {
  if (share.kind === "half") return statement === "P355";
  return share.kind === "full" || share.kind === "majority";
}

/**
 * Whether an entry confirms a holder's statement that gives no share: it names the holder as its parent organisation
 * (P749), or, for a subsidiary statement, as its owner (P127); or it is a brand or a division.
 */
export function confirmsHolder(node: Pick<OwnershipNode, "parents" | "types"> & Partial<Pick<OwnershipNode, "owners" | "shares">>, holderId: string, ownersCount = false, holderParents: readonly string[] = []): boolean {
  // An owner statement confirms only if it does not itself record less than control: SunExpress's entry names
  // Lufthansa as an owner with 49%, which is a joint venture, not a subsidiary.
  const ownerConfirms = ownersCount && (node.owners ?? []).some(({ id }) => id === holderId) && ["not_stated", "full", "majority"].includes(shareOf(node.shares?.owners?.[holderId]).kind);
  // Its parent may be the holder's own parent: Brussels Airlines names Lufthansa Group, which owns Lufthansa.
  return node.parents.some(({ id }) => id === holderId || holderParents.includes(id)) || ownerConfirms || typeRelation(node as OwnershipNode) !== "subsidiary";
}

/**
 * What a subsidiary statement (P355) with no share means for this entry: "confirmed" by its own entry, "contradicted"
 * because its own entry names another parent organisation or records the holder's share as less than control, or
 * "unconfirmed" if its entry says nothing either way. A parent that is one of the holder's own parents (holderParents)
 * confirms it.
 */
export function subsidiaryClaim(node: Pick<OwnershipNode, "parents" | "types"> & Partial<Pick<OwnershipNode, "owners" | "shares">>, holderId: string, holderParents: readonly string[] = []): "confirmed" | "contradicted" | "unconfirmed" {
  // A share below control recorded on its own entry outweighs a parent shared with the holder: SunExpress names
  // Lufthansa Group as its parent, but records Lufthansa's share as 49%, beside Turkish Airlines' 50%.
  const ownShare = shareOf(node.shares?.owners?.[holderId]).kind;
  if (["minority", "half", "conflicting"].includes(ownShare)) return "contradicted";
  if (confirmsHolder(node, holderId, true, holderParents)) return "confirmed";
  // Its own entry names another parent.
  return node.parents.length > 0 ? "contradicted" : "unconfirmed";
}

const percent = (value: number) => `${Number((value * 100).toFixed(2))}%`;

/** "20%", "20% to 25%", or "share not stated". */
export function shareText(share: Share): string {
  if (share.values.length === 0) return "share not stated";
  const [low, high] = [share.values[0]!, share.values.at(-1)!];
  return low === high ? percent(low) : `${share.values.map(percent).join(" and ")}${share.kind === "conflicting" ? ", which conflict" : ""}`;
}

/** A holding by a member of the company's group that does not make the holder its owner. */
export interface Stake {
  holder: EntityLink;
  held: EntityLink;
  share: Share;
  evidence: { source: "Wikidata"; url: string; statement: string };
}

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
  /** Shares (P1107) recorded on its owner and subsidiary statements, by the linked entry's id. Missing means not stated. */
  shares?: { owners?: Readonly<Record<string, number[]>>; subsidiaries?: Readonly<Record<string, number[]>> };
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
  /** A member of the company's group holds a stake that is not control: below 50%, or 50% with no statement of control. */
  | "minority_stake"
  /** A member of the company's group is recorded as its owner or parent with no share, and nothing confirms control. */
  | "ownership_unverified"
  /** Wikidata gives shares for a holding by the company's group that disagree about whether it is control. */
  | "ownership_unclear"
  /**
   * A lookup that the answer depends on failed: its own facts, an owner up its chain, or an owner named in Wikipedia.
   * Nothing links it to the company's group, but nothing shows that it is independent either. It is listed, never
   * left out, and never counted as independent (bug 2, after row 12).
   */
  | "ownership_unknown"
  | "independent_company";

/** Roles that make an entry part of the company's own group, so that it is not its competitor. */
export const SAME_GROUP_ROLES: ReadonlySet<Role> = new Set(["the_company", "parent_company", "subsidiary", "brand", "operating_division", "acquired_entity", "same_group_affiliate"]);

export interface ChainLink {
  from: EntityLink;
  to: EntityLink;
  relation: LinkRelation;
  /** "verified" for a Wikidata statement; "inferred" for an owner named in Wikipedia's text and matched by name. */
  basis: "verified" | "inferred";
  evidence: { source: "Wikidata" | "Wikipedia"; url: string; statement?: string; quote?: string };
  /** For an owner (P127) or subsidiary (P355) statement: the share it records, if any. */
  share?: Share;
}

export interface Ownership {
  role: Role;
  /** From the entry up to the company asked about, or to the top owner found. Empty for an independent company. */
  chain: ChainLink[];
  ultimate_parent: EntityLink | null;
  explanation: string;
  /** Holdings by the company's group, found on the entry or up its chain, that are not control. */
  stakes: Stake[];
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
 * chain that leads to it), and its subsidiaries (P355), except those recorded with less than control.
 */
export function groupOf(company: OwnershipNode, ownChain: readonly ChainLink[] = []): Group {
  const members: Group["members"] = new Map([[company.id, { link: { id: company.id, label: company.name }, place: "company" }]]);
  ownChain.forEach((step, index) => {
    if (!members.has(step.to.id)) members.set(step.to.id, { link: step.to, place: "parent", via: ownChain.slice(0, index + 1) });
  });
  for (const link of company.parents) if (!members.has(link.id)) members.set(link.id, { link, place: "parent" });
  // Subsidiaries recorded with no share are members too, unless their own entry names another parent (see ownershipOf).
  for (const link of [...controlledSubsidiaries(company), ...unstatedSubsidiaries(company)]) if (!members.has(link.id)) members.set(link.id, { link, place: "subsidiary" });
  return { company, members };
}

/**
 * The subsidiaries (P355) an entry controls, as its own statements show: those recorded with more than 50%, or 50%.
 * Those recorded with no share are not here: whether they are controlled depends on the subsidiary's own entry.
 */
export function controlledSubsidiaries(node: Pick<OwnershipNode, "subsidiaries" | "shares">): EntityLink[] {
  return node.subsidiaries.filter(({ id }) => isControl(shareOf(node.shares?.subsidiaries?.[id]), "P355"));
}

/** The subsidiaries (P355) an entry records with no share, whose control is shown only by their own entries. */
export function unstatedSubsidiaries(node: Pick<OwnershipNode, "subsidiaries" | "shares">): EntityLink[] {
  return node.subsidiaries.filter(({ id }) => shareOf(node.shares?.subsidiaries?.[id]).kind === "not_stated");
}

/**
 * The owners (P127) that control an entry: those recorded with more than 50%, and those recorded with no share that
 * the entry also names as its parent organisation (P749) or that own it as a brand or division.
 */
export function controllingOwners(node: Pick<OwnershipNode, "owners" | "shares"> & Partial<Pick<OwnershipNode, "parents" | "types">>): EntityLink[] {
  return node.owners.filter(({ id }) => {
    const share = shareOf(node.shares?.owners?.[id]);
    return isControl(share, "P127") || (share.kind === "not_stated" && confirmsHolder({ parents: node.parents ?? [], types: node.types ?? [] }, id));
  });
}

const BRAND = /\bbrand\b/i;
const DIVISION = /\bdivision\b/i;

/** The kind of entry, from Wikidata's types: brand, division or company. */
const typeRelation = (node: OwnershipNode | undefined): LinkRelation =>
  node?.types.some((type) => BRAND.test(type)) ? "brand" : node?.types.some((type) => DIVISION.test(type)) ? "operating_division" : "subsidiary";

/**
 * The links one step up from an entry: Wikidata parents (P749), parents that list it as a subsidiary (P355), owners
 * (P127, only into the group), and the owner named in its Wikipedia introduction, once matched to a known id. A
 * subsidiary or owner statement whose share is not control is not a link: it is returned as a stake.
 */
function linksUp(node: OwnershipNode, nodes: ReadonlyMap<string, OwnershipNode>, group: Group, textIds: ReadonlyMap<string, EntityLink>): { links: ChainLink[]; stakes: Stake[] } {
  const self = { id: node.id, label: node.name };
  const links: ChainLink[] = [];
  const stakes: Stake[] = [];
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
    const share = shareOf(parent.shares?.subsidiaries?.[node.id]);
    const to = { id: parent.id, label: parent.name };
    const holderParents = parent.id === group.company.id ? groupParents(group) : parent.parents.map(({ id }) => id);
    const claim = share.kind === "not_stated" ? subsidiaryClaim(node, parent.id, holderParents) : null;
    const note = claim === "unconfirmed" ? `, share not stated; ${node.name}'s own entry neither confirms nor contradicts it` : "";
    const evidence = { source: "Wikidata" as const, url: entryUrl(parent.id), statement: `${parent.name}: subsidiary (P355) ${node.name}${share.values.length > 0 ? `, share (P1107) ${shareText(share)}` : ""}${note}` };
    if (isControl(share, "P355") || claim === "confirmed" || claim === "unconfirmed") add({ from: self, to, relation: typeRelation(node), basis: "verified", evidence, share });
    else if (group.members.has(parent.id)) stakes.push({ holder: to, held: self, share, evidence });
  }
  for (const owner of node.owners) {
    if (!group.members.has(owner.id)) continue;
    const share = shareOf(node.shares?.owners?.[owner.id]);
    const evidence = { source: "Wikidata" as const, url: entryUrl(node.id), statement: `${node.name}: owned by (P127) ${owner.label}, ${share.values.length > 0 ? `share (P1107) ${shareText(share)}` : "share not stated"}` };
    const confirmed = share.kind === "not_stated" && confirmsHolder(node, owner.id);
    if (isControl(share, "P127") || confirmed) add({ from: self, to: owner, relation: typeRelation(node) === "subsidiary" ? "owned" : typeRelation(node), basis: "verified", evidence, share });
    else stakes.push({ holder: owner, held: self, share, evidence });
  }
  const said = node.text ? textIds.get(node.text.name) : undefined;
  if (node.text && said) {
    add({ from: self, to: said, relation: node.text.relation, basis: "inferred", evidence: { source: "Wikipedia", url: node.text.url, quote: node.text.sentence } });
  }
  return { links, stakes };
}

const MAX_DEPTH = 4;

/**
 * Follows ownership up from an entry, breadth first, until it reaches the group of the company asked about, or runs out
 * of known links. Only entries whose facts were loaded can be followed further up.
 */
export function chainToGroup(start: OwnershipNode, nodes: ReadonlyMap<string, OwnershipNode>, group: Group, textIds: ReadonlyMap<string, EntityLink>): { chain: ChainLink[]; reached: boolean; top: EntityLink | null; stakes: Stake[] } {
  let frontier: { node: OwnershipNode; chain: ChainLink[] }[] = [{ node: start, chain: [] }];
  const visited = new Set([start.id]);
  let longest: ChainLink[] = [];
  const stakes = new Map<string, Stake>();
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth += 1) {
    const next: typeof frontier = [];
    for (const { node, chain } of frontier) {
      const up = linksUp(node, nodes, group, textIds);
      for (const stake of up.stakes) if (!stakes.has(`${stake.holder.id}>${stake.held.id}`)) stakes.set(`${stake.holder.id}>${stake.held.id}`, stake);
      for (const link of up.links) {
        if (visited.has(link.to.id)) continue;
        visited.add(link.to.id);
        const path = [...chain, link];
        if (group.members.has(link.to.id)) return { chain: path, reached: true, top: link.to, stakes: [...stakes.values()] };
        if (path.length > longest.length) longest = path;
        const loaded = nodes.get(link.to.id);
        if (loaded) next.push({ node: loaded, chain: path });
      }
    }
    frontier = next;
  }
  return { chain: longest, reached: false, top: longest.at(-1)?.to ?? null, stakes: [...stakes.values()] };
}

/** The company's own parents and the owners up its chain. */
const groupParents = (group: Group) => [...group.members].filter(([, { place }]) => place === "parent").map(([id]) => id);

/** What in an entry's own statements disagrees with a subsidiary statement about it. */
function contradiction(node: OwnershipNode, holder: OwnershipNode): string {
  const share = shareOf(node.shares?.owners?.[holder.id]);
  return [
    node.parents.length > 0 ? `its own entry names ${node.parents.map(({ label }) => label).join(" and ")} as its parent organisation (P749)` : "",
    share.values.length > 0 && !isControl(share, "P127") ? `its own entry records ${holder.name}'s share as ${shareText(share)} (owned by, P127)` : "",
  ].filter(Boolean).join(", and ");
}

const describeLink = (link: ChainLink) =>
  link.basis === "verified"
    ? `${link.from.label} → ${link.to.label} (Wikidata: ${link.evidence.statement})`
    : `${link.from.label} → ${link.to.label} (Wikipedia: "${link.evidence.quote}"; the name was matched by MarketMind, so this link is inferred)`;

/** Where an entry stands relative to the company asked about, with the chain that shows it. */
export function ownershipOf(start: OwnershipNode, nodes: ReadonlyMap<string, OwnershipNode>, group: Group, textIds: ReadonlyMap<string, EntityLink>): Ownership {
  const company = group.company;
  const member = group.members.get(start.id);
  if (member?.place === "company") return { role: "the_company", chain: [], ultimate_parent: null, explanation: "This is the company asked about.", stakes: [] };
  if (member?.place === "parent") {
    return {
      role: "parent_company",
      chain: member.via ?? [],
      ultimate_parent: null,
      explanation: member.via ? `It owns ${company.name}: ${member.via.map(describeLink).join("; then ")}.` : `Wikidata lists it as a parent organisation of ${company.name}.`,
      stakes: [],
    };
  }
  if (member?.place === "subsidiary") {
    const share = shareOf(company.shares?.subsidiaries?.[start.id]);
    const claim = share.kind === "not_stated" ? subsidiaryClaim(start, company.id, groupParents(group)) : null;
    if (claim === "contradicted") {
      const statement = `${company.name}: subsidiary (P355) ${start.name}, share not stated`;
      const stake: Stake = { holder: { id: company.id, label: company.name }, held: { id: start.id, label: start.name }, share, evidence: { source: "Wikidata", url: entryUrl(company.id), statement } };
      return {
        role: "ownership_unclear",
        chain: [],
        ultimate_parent: null,
        explanation: `Wikidata does not agree about who controls it: ${statement}, but ${contradiction(start, company)}. It is listed, because control by ${company.name}'s group is not shown, but check its ownership.`,
        stakes: [stake],
      };
    }
    const note = claim === "unconfirmed" ? `, share not stated; ${start.name}'s own entry neither confirms nor contradicts it` : "";
    const statement = `${company.name}: subsidiary (P355) ${start.name}${share.values.length > 0 ? `, share (P1107) ${shareText(share)}` : ""}${note}`;
    const link: ChainLink = { from: { id: start.id, label: start.name }, to: { id: company.id, label: company.name }, relation: typeRelation(start), basis: "verified", evidence: { source: "Wikidata", url: entryUrl(company.id), statement }, share };
    return { role: link.relation === "owned" ? "subsidiary" : link.relation, chain: [link], ultimate_parent: { id: company.id, label: company.name }, explanation: `Belongs to ${company.name}: ${describeLink(link)}.`, stakes: [] };
  }
  const { chain, reached, top, stakes } = chainToGroup(start, nodes, group, textIds);
  if (!reached) {
    const owners = chain.length > 0 ? ` Its owners as found: ${chain.map(describeLink).join("; ")}.` : "";
    const holdings = stakes.map((stake) => `${stake.holder.label} holds ${shareText(stake.share)} of ${stake.held.label} (Wikidata: ${stake.evidence.statement})`).join("; ");
    const unstated = stakes.filter(({ share }) => share.kind === "not_stated");
    // Its own entry names a parent outside the company's group: the two entries disagree about who controls it.
    const otherParents = start.parents.filter(({ id }) => !group.members.has(id));
    if (unstated.length > 0 && otherParents.length > 0) {
      return {
        role: "ownership_unclear",
        chain,
        ultimate_parent: top,
        explanation: `Wikidata does not agree about who controls it: ${unstated.map((stake) => `${stake.evidence.statement}`).join("; ")}, but its own entry names ${otherParents.map(({ label }) => label).join(" and ")} as its parent organisation (P749). It is listed, because control by ${company.name}'s group is not shown, but check its ownership.${owners}`,
        stakes,
      };
    }
    if (unstated.length > 0) {
      return {
        role: "ownership_unverified",
        chain,
        ultimate_parent: top,
        explanation: `${unstated.map((stake) => stake.evidence.statement).join("; ")}. No share is recorded, and its own entry does not name ${company.name}'s group as its parent, so control is not shown. It is listed, but it may belong to ${company.name}'s group: check its ownership.${owners}`,
        stakes,
      };
    }
    if (stakes.some(({ share }) => share.kind === "conflicting")) {
      return {
        role: "ownership_unclear",
        chain,
        ultimate_parent: top,
        explanation: `Wikidata gives shares that disagree about whether ${company.name}'s group controls it: ${holdings}. It is listed, because control is not shown, but check its ownership.${owners}`,
        stakes,
      };
    }
    if (stakes.length > 0) {
      return {
        role: "minority_stake",
        chain,
        ultimate_parent: top,
        explanation: `${holdings}. That is a shareholding, not control, so it is not part of ${company.name}'s group and is listed as a competitor.${owners}`,
        stakes,
      };
    }
    return {
      role: "independent_company",
      chain,
      ultimate_parent: top,
      explanation: chain.length > 0
        ? `No link to ${company.name} was found.${owners}`
        : `No owner linking it to ${company.name} was found in Wikidata or in its Wikipedia introduction.`,
      stakes: [],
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
    stakes: [],
  };
}

/** The same entry, with its ownership marked unknown for this reason. The chain found so far is kept. */
export const ownershipUnknown = (found: Ownership, explanation: string): Ownership => ({ ...found, role: "ownership_unknown", explanation });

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
): Promise<{ results: Map<string, Ownership>; complete: boolean; lookups: number; unresolved: string[] }> {
  const group = groupOf(company, ownChain);
  const nodes = new Map(candidates.map((node): [string, OwnershipNode] => [node.id, node]));
  const known = () => [...group.members.values()].map(({ link }) => link).concat([...nodes.values()].map(({ id, name }) => ({ id, label: name })));
  const textIds = new Map<string, EntityLink>();
  let complete = true;
  let lookups = 0;
  // Which kinds of lookup failed: a chain that stops at one of them was cut short by the failure, not followed to its end.
  let namesFailed = false;
  let factsFailed = false;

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
      namesFailed = true;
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
      factsFailed = true;
      break;
    }
    matchTexts();
  }
  const results = new Map(candidates.map((node): [string, Ownership] => [node.id, ownershipOf(node, nodes, group, textIds)]));
  // A failed lookup is not a finding: where "independent" rests on a chain that the failure cut short, it is unknown.
  for (const { id, text } of candidates) {
    const found = results.get(id)!;
    if (found.role !== "independent_company") continue;
    const top = chainToGroup(nodes.get(id)!, nodes, group, textIds).chain.at(-1)?.to;
    if (factsFailed && top && !nodes.has(top.id) && !group.members.has(top.id)) {
      results.set(id, ownershipUnknown(found, `Its owners lead to ${top.label}, whose own owners could not be looked up because the lookup failed, so whether it belongs to ${company.name}'s group is not known.`));
    } else if (namesFailed && text && !textIds.has(text.name) && unknownNames.includes(text.name)) {
      results.set(id, ownershipUnknown(found, `Wikipedia names "${text.name}" as its owner, but that name could not be looked up because the lookup failed, so whether it belongs to ${company.name}'s group is not known.`));
    }
  }
  // Chains that stop at an owner whose facts were never loaded, or at an owner's name that was never looked up,
  // because of the limits above: for these, "independent" means only that the chain was not followed further.
  const unresolved = candidates.flatMap(({ id, text }) => {
    if (results.get(id)?.role !== "independent_company") return [];
    const { chain } = chainToGroup(nodes.get(id)!, nodes, group, textIds);
    const top = chain.at(-1)?.to;
    const stopped = top !== undefined && !nodes.has(top.id) && !group.members.has(top.id);
    const unnamed = Boolean(text && !textIds.has(text.name) && !unknownNames.includes(text.name));
    return stopped || unnamed ? [id] : [];
  });
  return { results, complete, lookups, unresolved };
}
