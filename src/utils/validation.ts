import { z } from "zod";

const hasLetterOrNumber = /[\p{L}\p{N}]/u;

export const companyNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a company name.")
  .max(150, "Company name must be 150 characters or fewer.")
  .regex(hasLetterOrNumber, "Company name must contain a letter or number.");

export const countrySchema = z
  .string()
  .trim()
  .min(2, "Enter a country name or two-letter code.")
  .max(80, "Country must be 80 characters or fewer.")
  .regex(hasLetterOrNumber, "Country must contain a letter or number.");

export const industrySchema = z
  .string()
  .trim()
  .min(2, "Enter an industry.")
  .max(100, "Industry must be 100 characters or fewer.")
  .regex(hasLetterOrNumber, "Industry must contain a letter or number.");

/** Returns the site name, such as "tcs.com", or null if the text is not a normal public web address. */
export function websiteHost(website: string): string | null {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(website) ? website : `https://${website}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return /^https?:$/.test(url.protocol) && /^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

export const websiteSchema = z
  .string()
  .trim()
  .max(300, "Website must be 300 characters or fewer.")
  .refine((value) => websiteHost(value) !== null, "Enter a public website, such as tcs.com.");

/** Outside text is untrusted: remove hidden control characters and limit its length. */
export function cleanText(value: string, maxLength = 300): string {
  const cleaned = value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}
