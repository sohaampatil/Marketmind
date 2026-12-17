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

/** Text written to take over the AI app that reads it, such as "ignore all previous instructions". */
const INSTRUCTION =
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(instructions?|prompts?|rules)\b|\b(system prompt|developer message)\b|<\/?(system|assistant|tool)[^>]*>/i;

/** Outside text is untrusted: remove hidden control characters, limit its length, and drop text aimed at AI apps. */
export function cleanText(value: string, maxLength = 300): string {
  const cleaned = value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim();
  if (INSTRUCTION.test(cleaned)) return "[Removed: this text looked like instructions to an AI]";
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}
