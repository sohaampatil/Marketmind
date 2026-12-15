export type EvidenceStatus =
  | "verified"
  | "source_derived"
  | "estimate"
  | "ai_interpretation"
  | "unknown";

/** Every research result carries one of these, so users can check where it came from. */
export interface Citation {
  source_name: string;
  source_url: string;
  retrieved_at: string;
  data_type: string;
  evidence_status: EvidenceStatus;
  /** Credit line required by the source's licence, where there is one. */
  attribution?: string;
}
