export interface ClubLinksConfig {
  dseUrl: string;
  dueflowUrl: string;
  teamReachUrl: string;
  teamReachCode: string;
}

interface ClubLinksEnv {
  VITE_DSE_URL?: string;
  VITE_DUEFLOW_URL?: string;
  VITE_TEAMREACH_URL?: string;
  VITE_TEAMREACH_CODE?: string;
}

export const DEFAULT_CLUB_LINKS: ClubLinksConfig = {
  dseUrl:
    import.meta.env.VITE_DSE_URL || 'https://example.com/dse-registration',
  dueflowUrl:
    import.meta.env.VITE_DUEFLOW_URL || 'https://example.com/dueflow-dues',
  teamReachUrl:
    import.meta.env.VITE_TEAMREACH_URL || 'https://www.teamreach.com/',
  teamReachCode: import.meta.env.VITE_TEAMREACH_CODE || 'YOUR-GROUP-CODE',
};

function pickEnvOrDefault(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Resolves public onboarding links from optional VITE_* environment overrides
 * with centralized fallback defaults for future officer handoffs.
 */
export function resolveClubLinks(env: ClubLinksEnv): ClubLinksConfig {
  return {
    dseUrl: pickEnvOrDefault(env.VITE_DSE_URL, DEFAULT_CLUB_LINKS.dseUrl),
    dueflowUrl: pickEnvOrDefault(
      env.VITE_DUEFLOW_URL,
      DEFAULT_CLUB_LINKS.dueflowUrl,
    ),
    teamReachUrl: pickEnvOrDefault(
      env.VITE_TEAMREACH_URL,
      DEFAULT_CLUB_LINKS.teamReachUrl,
    ),
    teamReachCode: pickEnvOrDefault(
      env.VITE_TEAMREACH_CODE,
      DEFAULT_CLUB_LINKS.teamReachCode,
    ),
  };
}

export const clubLinks: ClubLinksConfig = resolveClubLinks(import.meta.env);
