import type { WarningLetterMetadata } from './types';

function toStringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

/**
 * Extracts compact FDA Warning Letter telemetry (`21 CFR` citations, deficiency tags,
 * urgency, issuing office, postedDate) from `signal_events.raw_payload` on the server
 * so client views never receive unparsed raw JSON blobs.
 */
export function extractWarningMetadata(
  signalType: string,
  rawPayload: unknown
): WarningLetterMetadata | null {
  if (signalType !== 'fda_warning_letter' && signalType !== 'fda_warning_letter_displacement') {
    return null;
  }

  let parsed: Record<string, unknown> | null = null;
  if (typeof rawPayload === 'string' && rawPayload.trim()) {
    try {
      const obj = JSON.parse(rawPayload);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsed = obj as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  } else if (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)) {
    parsed = rawPayload as Record<string, unknown>;
  }

  if (!parsed) return null;

  const cfrCitations = toStringList(parsed.cfr_citations, 12);
  const deficiencyCategories = toStringList(parsed.deficiency_categories, 6);
  const rawUrgency = String(parsed.remediation_urgency ?? 'high')
    .trim()
    .toLowerCase();
  const remediationUrgency =
    rawUrgency === 'critical' || rawUrgency === 'high' || rawUrgency === 'moderate'
      ? rawUrgency
      : 'high';

  return {
    cfrCitations,
    deficiencyCategories,
    remediationUrgency,
    issuingOffice:
      typeof parsed.center_code === 'string' && parsed.center_code.trim()
        ? parsed.center_code.trim()
        : typeof parsed.issuing_office === 'string' && parsed.issuing_office.trim()
          ? parsed.issuing_office.trim()
          : null,
    postedDate: typeof parsed.posted_date === 'string' ? parsed.posted_date.slice(0, 10) : null,
    issueDate: typeof parsed.issue_date === 'string' ? parsed.issue_date.slice(0, 10) : null,
    cmsCaseNumber:
      typeof parsed.cms_case_number === 'string' && parsed.cms_case_number.trim()
        ? parsed.cms_case_number.trim()
        : null
  };
}
