const LEGAL_SUFFIX = /[\s,]+(limited|ltd|inc|incorporated|plc|corporation|corp|company|co|llc|ag|gmbh|se|sa|nv)\.?$/i;

/** Removes the legal ending and capitals, so "Dell Inc." and "dell" are treated as the same name. */
export function baseName(name: string): string {
  return name.trim().replace(LEGAL_SUFFIX, "").toLowerCase();
}
