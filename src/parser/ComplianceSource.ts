/**
 * Minimal PII record extracted from a DSE compliance source.
 */
export interface NormalizedDseRecord {
  unc_email: string;
  name: string;
  dse_status: string;
}

/**
 * Non-fatal row issue recorded during compliance source parsing.
 */
export interface ParseWarning {
  lineNumber: number;
  rawLine: string;
  reason: string;
}

/**
 * Result returned by any ComplianceSource implementation.
 */
export interface ComplianceParseResult {
  records: NormalizedDseRecord[];
  duplicates: number;
  warnings: ParseWarning[];
}

/**
 * Dependency-inversion boundary for DSE compliance ingestion.
 * Allows copy/paste input to be swapped for a direct export or API later
 * without changing database or UI code.
 */
export interface ComplianceSource {
  parse(rawInput: string): ComplianceParseResult;
}
