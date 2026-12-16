const UNC_SUBDOMAIN_ALIAS_REGEX = /@(?:email|ad|live)\.unc\.edu$/;

/**
 * Normalizes an email address by trimming whitespace, lowercasing, and
 * collapsing UNC subdomain aliases (`@email.unc.edu`, `@ad.unc.edu`,
 * `@live.unc.edu`) to `@unc.edu`.
 */
export function normalizeUncEmail(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(UNC_SUBDOMAIN_ALIAS_REGEX, '@unc.edu');
}
