const LEGAL_SUFFIX = /[\s,]+(limited|ltd|inc|incorporated|plc|corporation|corp|(?:& )?company|(?:& )?co|llc|ag|gmbh|se|sa|s\.a|nv|n\.v|spa|s\.p\.a|ab)\.?$/i;
const GROUP_WORDS = /(?<=\S) (communications|technologies|group|holdings?|international|worldwide)$/;

/** Removes the legal ending and capitals, so "Dell Inc." and "dell" are treated as the same name. */
export function baseName(name: string): string {
  return name.trim().replace(LEGAL_SUFFIX, "").toLowerCase();
}

/** The name people use: "The Lego Group" is Lego, "Heineken International" is Heineken, and "McDonald's" equals "McDonald". */
export const commonName = (name: string): string =>
  baseName(name).normalize("NFD").replace(/\p{M}/gu, "").replace(GROUP_WORDS, "").replace(/^the (?=\S)/, "").replace(/['’]s(?= |$)/g, "");

/** True if the short name is a whole part at the start or end of the long one, as "Domino's" is in "Domino's Pizza". */
export function isShortFor(short: string, long: string): boolean {
  const [part, whole] = [commonName(short), commonName(long)];
  return part.length > 2 && (whole.startsWith(`${part} `) || whole.endsWith(` ${part}`));
}
