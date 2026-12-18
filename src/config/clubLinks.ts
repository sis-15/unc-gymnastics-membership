export type ChatChannelId = 'groupme' | 'teamreach';
export type ChatChannelInviteField = 'groupme_invited' | 'teamreach_invited';

export interface ChatChannelConfig {
  id: ChatChannelId;
  label: string;
  inviteField: ChatChannelInviteField;
  url: string | null;
  code: string | null;
}

export interface ClubLinksConfig {
  dseUrl: string;
  dueflowUrl: string;
  chatChannels: ChatChannelConfig[];
}

export interface ClubLinksEnv {
  VITE_DSE_URL?: string;
  VITE_DUEFLOW_URL?: string;
  VITE_CHAT_CHANNELS?: string;
  VITE_GROUPME_URL?: string;
  VITE_GROUPME_CODE?: string;
  VITE_TEAMREACH_URL?: string;
  VITE_TEAMREACH_CODE?: string;
}

export interface ChatInviteCheckInput {
  dse_status: string;
  dues_status: string;
  groupme_invited: boolean;
  teamreach_invited: boolean;
}

export const DEFAULT_DSE_URL = 'https://example.com/dse-registration';
export const DEFAULT_DUEFLOW_URL = 'https://example.com/dueflow-dues';
export const DEFAULT_CHAT_CHANNELS: readonly ChatChannelId[] = [
  'groupme',
  'teamreach',
];
export const CHAT_INVITE_FALLBACK_MESSAGE =
  'An officer will invite you once cleared.';

const CHANNEL_METADATA: Record<
  ChatChannelId,
  { label: string; inviteField: ChatChannelInviteField }
> = {
  groupme: {
    label: 'GroupMe',
    inviteField: 'groupme_invited',
  },
  teamreach: {
    label: 'TeamReach',
    inviteField: 'teamreach_invited',
  },
};

function pickOptionalEnv(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function pickEnvOrDefault(value: string | undefined, fallback: string): string {
  return pickOptionalEnv(value) ?? fallback;
}

/**
 * Parses `VITE_CHAT_CHANNELS` (case-insensitive comma-separated list of
 * `groupme` and `teamreach`), defaulting to `['groupme', 'teamreach']` when unset.
 */
export function parseChatChannels(rawChannels?: string): ChatChannelId[] {
  const trimmed = rawChannels?.trim();
  if (!trimmed) {
    return [...DEFAULT_CHAT_CHANNELS];
  }

  const parsed: ChatChannelId[] = [];
  const seen = new Set<ChatChannelId>();

  for (const part of trimmed.split(',')) {
    const normalized = part.trim().toLowerCase();
    if (
      (normalized === 'groupme' || normalized === 'teamreach') &&
      !seen.has(normalized)
    ) {
      seen.add(normalized);
      parsed.push(normalized);
    }
  }

  return parsed.length > 0 ? parsed : [...DEFAULT_CHAT_CHANNELS];
}

/**
 * Builds ordered `ChatChannelConfig` entries from `VITE_CHAT_CHANNELS` and
 * optional per-channel URL/code env vars (`null` when unconfigured).
 */
export function resolveChatChannels(env: ClubLinksEnv): ChatChannelConfig[] {
  const ids = parseChatChannels(env.VITE_CHAT_CHANNELS);

  return ids.map((id) => {
    const meta = CHANNEL_METADATA[id];
    const url =
      id === 'groupme'
        ? pickOptionalEnv(env.VITE_GROUPME_URL)
        : pickOptionalEnv(env.VITE_TEAMREACH_URL);
    const code =
      id === 'groupme'
        ? pickOptionalEnv(env.VITE_GROUPME_CODE)
        : pickOptionalEnv(env.VITE_TEAMREACH_CODE);

    return {
      id,
      label: meta.label,
      inviteField: meta.inviteField,
      url,
      code,
    };
  });
}

/**
 * Formats active channel names cleanly (e.g. `"GroupMe & TeamReach"`, `"GroupMe"`, `"TeamReach"`).
 */
export function formatChatChannelList(
  channels: readonly Pick<ChatChannelConfig, 'label'>[],
): string {
  const labels = channels.map((ch) => ch.label);
  if (labels.length === 0) {
    return 'Club Chat';
  }
  if (labels.length === 1) {
    return labels[0];
  }
  return labels.join(' & ');
}

/**
 * Returns a concise public access summary for an enabled channel, or the neutral
 * officer-invite fallback when neither a URL nor join code is configured.
 */
export function formatChannelAccessHint(
  channel: Pick<ChatChannelConfig, 'url' | 'code'>,
): string {
  if (channel.url || channel.code) {
    return 'Join once your eligibility is cleared.';
  }
  return CHAT_INVITE_FALLBACK_MESSAGE;
}

/**
 * Returns true if a member is cleared (`Approved-Active` + `paid` or `exempt`)
 * and is still missing an invite in at least one enabled chat channel.
 */
export function memberNeedsChatInvite(
  member: ChatInviteCheckInput,
  channels: readonly Pick<ChatChannelConfig, 'inviteField'>[] = clubLinks.chatChannels,
): boolean {
  const isCleared =
    member.dse_status === 'Approved-Active' &&
    (member.dues_status === 'paid' || member.dues_status === 'exempt');

  if (!isCleared) {
    return false;
  }

  return channels.some((channel) => !member[channel.inviteField]);
}

/**
 * Resolves public onboarding links and active chat channels from `VITE_*` env overrides.
 */
export function resolveClubLinks(env: ClubLinksEnv): ClubLinksConfig {
  return {
    dseUrl: pickEnvOrDefault(env.VITE_DSE_URL, DEFAULT_DSE_URL),
    dueflowUrl: pickEnvOrDefault(env.VITE_DUEFLOW_URL, DEFAULT_DUEFLOW_URL),
    chatChannels: resolveChatChannels(env),
  };
}

export const DEFAULT_CLUB_LINKS: ClubLinksConfig = resolveClubLinks(
  import.meta.env,
);

export const clubLinks: ClubLinksConfig = DEFAULT_CLUB_LINKS;
