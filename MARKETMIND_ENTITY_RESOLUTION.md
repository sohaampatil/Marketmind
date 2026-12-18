# MarketMind V2: how companies, brands and corporate groups are told apart

Branch `marketmind-v2`. This describes the code as it is now, not plans.

## The problem

Business data names the same economic actor in several ways. BT Group is a parent company. EE is its mobile operating company and also a consumer brand. A competitor list that shows "BT Group" and "EE" as two unrelated rivals overstates the competition. A list that silently merges them hides that customers really do choose between EE-branded and BT-branded products. MarketMind does neither: it keeps each entity separate and states how they are related.

## Identifiers

| What | Identifier used | Where it comes from |
|---|---|---|
| Any company, brand or group | Wikidata ID (for example `Q1234`) | Wikidata |
| US-listed company | SEC CIK | SEC EDGAR, matched through Wikidata's P5531 statement |
| UK company | Companies House number | Companies House (only when the optional key is set) |
| Legal entity | LEI, when Wikidata has one (P1278) | Wikidata |

The Wikidata ID is the stable key. Two answers that name the same Wikidata ID are about the same entity, and `compare_companies` refuses to compare an entity with itself ("This is the same Wikidata entry as …").

## Relationships that are read

| Relationship | Wikidata property | How MarketMind uses it |
|---|---|---|
| Parent organisation | P749 | Makes the entity a **subsidiary**. Links it to its parent if the parent is also in the list. |
| Subsidiary | P355 | Links a parent to a listed subsidiary. |
| Owned by | P127 | Links two entities **only when both are in the list**. Wikidata also lists shareholders here (pension funds, other companies), so an owner alone does not make an entity a subsidiary. |
| Instance of | P31 | A type containing the word "brand" makes the entity a **brand**. |
| Same parent | P749 on both | Two listed entities with a common parent are marked `same_parent`, with the parent named. |

Entity types given: `company`, `subsidiary`, `brand`. Divisions, joint ventures and acquired companies are not given their own type, because Wikidata does not record them consistently. An acquired company usually appears as a subsidiary (P749) after the acquisition; a joint venture usually has two owners (P127), and is linked to an owner only if that owner is also listed.

Code: [src/research/entity.ts](src/research/entity.ts). Tests: `corporate groups` in [tests/reliability.test.ts](tests/reliability.test.ts) and the group test in [tests/wikipedia.test.ts](tests/wikipedia.test.ts). All are mocked.

## What `find_competitors` returns

- Each competitor has `corporate_group`: its type, its parent organisations, and the other **listed** competitors it is related to, with the relation (`subsidiary_of`, `parent_of`, `owned_by`, `owns`, `same_parent`).
- `corporate_groups.shared` lists the groups with more than one listed member.
- `corporate_groups.independent_groups` is the number of independent competitors: the number of listed entities minus the extra members of each shared group. It is `null` when the facts could not be loaded, because then it is unknown, not zero.
- A limitation says, for example: "BT Group and EE belong to one corporate group, according to Wikidata. They are listed separately as brands, but they are not independent competitors."

The searched company's own group is handled separately, before this:

- A candidate that Wikipedia says belongs to the same group as the searched company is left out, with that reason in `left_out`.
- When a parent and its brand are both found, the parent is left out and the brand is listed ("It is the parent company of …, which is listed instead.").

## Preventing double counting

- `research_question` adds a note to each competitor claim that belongs to a shared group ("Same corporate group as …, so not an independent competitor.").
- Its SWOT rule "has at least N independent named competitors" counts corporate groups, not names, so BT Group and EE count once.
- `generate_research_report` adds "Same corporate group as …, according to Wikidata." to the competitor line.
- Lists are sorted by fixed rules and Wikidata IDs, so the same facts give the same groups in any order (tested).

## Limits

- **Wikidata is supplementary.** Volunteers edit it. Relationships are leads to check against annual reports, and every answer says so in `corporate_groups.basis`.
- **One level only.** A grandparent is not followed. If A's parent is B and B's parent is C, and A and C are listed, they are linked only if Wikidata also states the link directly.
- **Ownership dates depend on Wikidata.** Relationships whose Wikidata statement has an end date (P582) in the past are left out (the `NOT_ENDED` filter in [src/providers/wikidata.ts](src/providers/wikidata.ts), used by both the facts and the details queries). If a sale was recorded without an end date, the old parent still appears.
- **Official registers are partly connected.** SEC EDGAR covers US filers; Companies House needs a free key that is not set on staging. Neither is used for group structure yet.
- **Operating markets** come from Wikidata's country statements (P17 and headquarters), which say where a company is based, not every market it serves.
- **Verification dates** are the retrieval time of each source (`retrieved_at`). Wikidata does not give the date a relationship was last checked.
