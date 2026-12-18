/**
 * Corporate relationships between companies, from Wikidata's parent organisation (P749), owner (P127) and
 * subsidiary (P355) statements. Wikidata is edited by volunteers, so these are leads to check against annual reports,
 * not proof. Related companies are kept apart, because each can be a brand that customers choose between, but they are
 * marked as one corporate group so that they are not counted as independent competitors.
 */
export interface EntityLink {
  id: string;
  label: string;
}

export interface EntityFacts {
  id: string;
  name: string;
  /** Wikidata's "instance of" labels, such as "brand" or "public company". */
  types: string[];
  parents: EntityLink[];
  owners: EntityLink[];
  subsidiaries: EntityLink[];
}

export type EntityType = "brand" | "subsidiary" | "company";
export type Relation = "subsidiary_of" | "parent_of" | "owned_by" | "owns" | "same_parent";

export interface CorporateGroup {
  entity_type: EntityType;
  parent_organisations: { name: string; wikidata_id: string }[];
  related_listed_companies: { name: string; wikidata_id: string; relation: Relation; via?: string }[];
}

const BRAND = /\bbrand\b/i;
const byId = (a: { wikidata_id: string }, b: { wikidata_id: string }) => Number(a.wikidata_id.slice(1)) - Number(b.wikidata_id.slice(1));

/** What kind of entity it is. Owners alone do not make a subsidiary, because Wikidata lists shareholders as owners too. */
export function entityType(entity: Pick<EntityFacts, "types" | "parents">): EntityType {
  if (entity.types.some((type) => BRAND.test(type))) return "brand";
  return entity.parents.length > 0 ? "subsidiary" : "company";
}

/** How `a` is related to `b`, if it is. */
function relationOf(a: EntityFacts, b: EntityFacts): { relation: Relation; via?: string } | null {
  const has = (links: EntityLink[], id: string) => links.some((link) => link.id === id);
  if (has(a.parents, b.id) || has(b.subsidiaries, a.id)) return { relation: "subsidiary_of" };
  if (has(b.parents, a.id) || has(a.subsidiaries, b.id)) return { relation: "parent_of" };
  if (has(a.owners, b.id)) return { relation: "owned_by" };
  if (has(b.owners, a.id)) return { relation: "owns" };
  const shared = a.parents.find((parent) => has(b.parents, parent.id));
  return shared ? { relation: "same_parent", via: shared.label } : null;
}

/** Describes each company's place in its corporate group, and links the listed companies that belong together. */
export function corporateGroups(entities: readonly EntityFacts[]): Map<string, CorporateGroup> {
  const groups = new Map<string, CorporateGroup>();
  for (const entity of entities) {
    const related = entities.flatMap((other) => {
      const found = other.id === entity.id ? null : relationOf(entity, other);
      return found ? [{ name: other.name, wikidata_id: other.id, ...found }] : [];
    });
    // A parent may record the link only on its own side (P355), so a listed parent counts as a parent here too.
    const parents = new Map(entity.parents.map(({ id, label }) => [id, label]));
    for (const { wikidata_id, name, relation } of related) if (relation === "subsidiary_of") parents.set(wikidata_id, name);
    const parentLinks = [...parents].map(([id, label]) => ({ id, label }));
    groups.set(entity.id, {
      entity_type: entityType({ types: entity.types, parents: parentLinks }),
      parent_organisations: parentLinks.map(({ id, label }) => ({ name: label, wikidata_id: id })).sort(byId),
      related_listed_companies: related.sort(byId),
    });
  }
  return groups;
}

/**
 * Splits the listed companies into corporate groups: companies linked by a parent, an owner or a subsidiary statement
 * are one group. The number of groups is the number of independent competitors.
 */
export function groupMembers(entities: readonly EntityFacts[], groups: ReadonlyMap<string, CorporateGroup>): string[][] {
  const parent = new Map(entities.map(({ id }) => [id, id]));
  const root = (id: string): string => {
    const up = parent.get(id) ?? id;
    return up === id ? id : root(up);
  };
  for (const [id, group] of groups) {
    for (const { wikidata_id } of group.related_listed_companies) {
      const [a, b] = [root(id), root(wikidata_id)].sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));
      if (a !== b) parent.set(b!, a!);
    }
  }
  const members = new Map<string, string[]>();
  for (const { id } of entities) members.set(root(id), [...(members.get(root(id)) ?? []), id]);
  return [...members.values()];
}
