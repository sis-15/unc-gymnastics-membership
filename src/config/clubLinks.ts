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

const DEFAULT_CLUB_LINKS: ClubLinksConfig = {
  // Update these defaults (or set VITE_* overrides in Cloudflare Pages / .env.local)
  dseUrl: 'https://unc.dserec.com/online/clubsports/club/15/registration',
  dueflowUrl:
    'https://club-gymnastics-at-unc-ch-1.shop.dueflow.co/shop/uX0D4zrysZCi1Y8VsWFlJ',
  teamReachUrl: 'https://www.teamreach.com/',
  teamReachCode: 'UNC-GYM-CODE',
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
