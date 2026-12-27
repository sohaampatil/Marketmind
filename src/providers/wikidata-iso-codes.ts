/**
 * Wikidata entries that have an ISO 3166-1 country code (P297, best rank), and the code: 261 entries, fetched from
 * the Wikidata query service on 2026-12-20. The entity-API fallback uses it to give the same country codes as the
 * facts query without fetching each country's (very large) entry. An entry missing here is looked up on Wikidata.
 * Query: SELECT ?c ?iso WHERE { ?c p:P297 ?s . ?s ps:P297 ?iso ; a wikibase:BestRank . }
 */
/** The day the copy below was taken. scripts/refresh-iso-codes.mjs checks it against Wikidata and writes a new one. */
export const ISO_CODES_TAKEN_ON = "2026-12-20";

export const ISO_CODES_BY_ENTITY: Readonly<Record<string, string>> = {
  Q16: "CA", Q17: "JP", Q20: "NO", Q27: "IE", Q28: "HU", Q29: "ES", Q30: "US", Q31: "BE",
  Q32: "LU", Q33: "FI", Q34: "SE", Q35: "DK", Q36: "PL", Q37: "LT", Q38: "IT", Q39: "CH",
  Q40: "AT", Q41: "GR", Q43: "TR", Q45: "PT", Q51: "AQ", Q77: "UY", Q79: "EG", Q96: "MX",
  Q114: "KE", Q115: "ET", Q117: "GH", Q142: "FR", Q145: "GB", Q148: "CN", Q155: "BR", Q159: "RU",
  Q183: "DE", Q184: "BY", Q189: "IS", Q191: "EE", Q211: "LV", Q212: "UA", Q213: "CZ", Q214: "SK",
  Q215: "SI", Q217: "MD", Q218: "RO", Q219: "BG", Q221: "MK", Q222: "AL", Q223: "GL", Q224: "HR",
  Q225: "BA", Q227: "AZ", Q228: "AD", Q229: "CY", Q230: "GE", Q232: "KZ", Q233: "MT", Q235: "MC",
  Q236: "ME", Q237: "VA", Q238: "SM", Q241: "CU", Q242: "BZ", Q244: "BB", Q252: "ID", Q258: "ZA",
  Q262: "DZ", Q265: "UZ", Q298: "CL", Q334: "SG", Q347: "LI", Q398: "BH", Q399: "AM", Q403: "RS",
  Q408: "AU", Q414: "AR", Q419: "PE", Q423: "KP", Q424: "KH", Q574: "TL", Q657: "TD", Q664: "NZ",
  Q668: "IN", Q672: "TV", Q678: "TO", Q683: "WS", Q685: "SB", Q686: "VU", Q691: "PG", Q695: "PW",
  Q697: "NR", Q702: "FM", Q709: "MH", Q710: "KI", Q711: "MN", Q712: "FJ", Q717: "VE", Q730: "SR",
  Q733: "PY", Q734: "GY", Q736: "EC", Q739: "CO", Q750: "BO", Q754: "TT", Q757: "VC", Q760: "LC",
  Q763: "KN", Q766: "JM", Q769: "GD", Q774: "GT", Q778: "BS", Q781: "AG", Q783: "HN", Q784: "DM",
  Q785: "JE", Q786: "DO", Q790: "HT", Q792: "SV", Q794: "IR", Q796: "IQ", Q800: "CR", Q801: "IL",
  Q804: "PA", Q805: "YE", Q810: "JO", Q811: "NI", Q813: "KG", Q817: "KW", Q819: "LA", Q822: "LB",
  Q826: "MV", Q833: "MY", Q836: "MM", Q837: "NP", Q842: "OM", Q843: "PK", Q846: "QA", Q851: "SA",
  Q854: "LK", Q858: "SY", Q863: "TJ", Q865: "TW", Q869: "TH", Q874: "TM", Q878: "AE", Q881: "VN",
  Q884: "KR", Q889: "AF", Q902: "BD", Q912: "ML", Q916: "AO", Q917: "BT", Q921: "BN", Q924: "TZ",
  Q928: "PH", Q929: "CF", Q945: "TG", Q948: "TN", Q953: "ZM", Q954: "ZW", Q958: "SS", Q962: "BJ",
  Q963: "BW", Q965: "BF", Q967: "BI", Q970: "KM", Q971: "CG", Q974: "CD", Q977: "DJ", Q983: "GQ",
  Q986: "ER", Q1000: "GA", Q1005: "GM", Q1006: "GN", Q1007: "GW", Q1008: "CI", Q1009: "CM", Q1011: "CV",
  Q1013: "LS", Q1014: "LR", Q1016: "LY", Q1019: "MG", Q1020: "MW", Q1025: "MR", Q1027: "MU", Q1028: "MA",
  Q1029: "MZ", Q1030: "NA", Q1032: "NE", Q1033: "NG", Q1036: "UG", Q1037: "RW", Q1039: "ST", Q1041: "SN",
  Q1042: "SC", Q1044: "SL", Q1045: "SO", Q1049: "SD", Q1050: "SZ", Q1183: "PR", Q1246: "XK", Q1410: "GI",
  Q3769: "GF", Q4628: "FO", Q5689: "AX", Q5785: "KY", Q6250: "EH", Q8646: "HK", Q9648: "FK", Q9676: "IM",
  Q11703: "VI", Q13353: "MS", Q14773: "MO", Q15180: "SU", Q16635: "GU", Q16641: "AS", Q16644: "MP", Q16645: "UM",
  Q16957: "DD", Q17012: "GP", Q17054: "MQ", Q17063: "YT", Q17070: "RE", Q18221: "TC", Q21203: "AW", Q23408: "BV",
  Q23635: "BM", Q25227: "AN", Q25228: "AI", Q25230: "GG", Q25279: "CW", Q25305: "VG", Q25362: "BL", Q26273: "SX",
  Q26988: "CK", Q27561: "BQ", Q29999: "NL", Q30971: "PF", Q31057: "NF", Q31063: "CX", Q33788: "NC", Q34020: "NU",
  Q34617: "PM", Q35086: "GS", Q35555: "WF", Q35672: "PN", Q36004: "CC", Q36704: "YU", Q36823: "TK", Q43448: "IO",
  Q126125: "MF", Q129003: "TF", Q129237: "PC", Q131198: "HM", Q161258: "CP", Q184851: "DG", Q192184: "SH", Q219060: "PS",
  Q644636: "CY", Q842829: "SJ", Q3405693: "CQ", Q31890709: "AC", Q34625512: "TA",
};

/**
 * Keeps the copy above from drifting silently away from Wikidata. Every live facts query also returns the country codes
 * (P297) of the entries it links to; each is checked against the copy here. A difference is logged, so the copy can be
 * refreshed, and the live code is kept for 30 days (in memory and in KV storage), so the entity-API fallback gives the
 * same code as the query instead of the copy's older one. The live query is the authority: it reads Wikidata itself.
 */
const CORRECTIONS_KEY = "reference:iso-code-corrections";
const CORRECTIONS_TTL_S = 30 * 24 * 60 * 60;
/** Entry id to the code the live query gave, or null if it gave none for an entry the copy has. */
const corrections = new Map<string, string | null>();

export function clearIsoCorrections(): void {
  corrections.clear();
}

/**
 * Checks one code from a live facts query against the copy. Returns true if they differ. `live` is null when the query
 * gave no code for the entry; only entries the copy has are checked then, since most linked entries are not countries.
 */
export function checkLiveIsoCode(entityId: string, live: string | null): boolean {
  const copy = Object.hasOwn(ISO_CODES_BY_ENTITY, entityId) ? ISO_CODES_BY_ENTITY[entityId]! : null;
  if (live === copy || (live === null && copy === null)) {
    corrections.delete(entityId);
    return false;
  }
  if (corrections.get(entityId) !== live) {
    corrections.set(entityId, live);
    console.warn(JSON.stringify({ reference: "iso_codes", entity: entityId, copy, live, copy_taken_on: ISO_CODES_TAKEN_ON, action: "refresh with scripts/refresh-iso-codes.mjs" }));
  }
  return true;
}

/** The codes for the fallback: the copy, with any differences found live applied. Pure given its inputs. */
export function isoCodesWith(found: ReadonlyMap<string, string | null>): Record<string, string> {
  const codes: Record<string, string> = { ...ISO_CODES_BY_ENTITY };
  for (const [id, code] of found) {
    if (code === null) delete codes[id];
    else codes[id] = code;
  }
  return codes;
}

/** The differences found live in this copy of the Worker. */
export const isoCorrections = (): ReadonlyMap<string, string | null> => corrections;

export { CORRECTIONS_KEY, CORRECTIONS_TTL_S };
