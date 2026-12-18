import { describe, expect, it } from 'vitest';
import {
  CHAT_INVITE_FALLBACK_MESSAGE,
  DEFAULT_DUEFLOW_URL,
  DEFAULT_DSE_URL,
  formatChannelAccessHint,
  formatChatChannelList,
  memberNeedsChatInvite,
  parseChatChannels,
  resolveChatChannels,
  resolveClubLinks,
} from './clubLinks';

describe('resolveClubLinks & unified chatChannels', () => {
  it('defaults to GroupMe and TeamReach in order when VITE_CHAT_CHANNELS is unset or blank', () => {
    expect(parseChatChannels(undefined)).toEqual(['groupme', 'teamreach']);
    expect(parseChatChannels('   ')).toEqual(['groupme', 'teamreach']);

    const links = resolveClubLinks({
      VITE_DSE_URL: '   ',
      VITE_TEAMREACH_CODE: '',
    });

    expect(links.dseUrl).toBe(DEFAULT_DSE_URL);
    expect(links.dueflowUrl).toBe(DEFAULT_DUEFLOW_URL);
    expect(links.chatChannels).toEqual([
      {
        id: 'groupme',
        label: 'GroupMe',
        inviteField: 'groupme_invited',
        url: null,
        code: null,
      },
      {
        id: 'teamreach',
        label: 'TeamReach',
        inviteField: 'teamreach_invited',
        url: null,
        code: null,
      },
    ]);
  });

  it('supports both channels with configured URLs and codes', () => {
    const links = resolveClubLinks({
      VITE_DSE_URL: ' https://unc.dserec.com/online/gymnastics ',
      VITE_DUEFLOW_URL: 'https://pay.dueflow.co/unc-gym',
      VITE_CHAT_CHANNELS: 'groupme,teamreach',
      VITE_GROUPME_URL: ' https://groupme.com/join_group/12345 ',
      VITE_GROUPME_CODE: ' GYM2027 ',
      VITE_TEAMREACH_URL: 'https://www.teamreach.com/',
      VITE_TEAMREACH_CODE: ' TARHEELS27 ',
    });

    expect(links).toEqual({
      dseUrl: 'https://unc.dserec.com/online/gymnastics',
      dueflowUrl: 'https://pay.dueflow.co/unc-gym',
      chatChannels: [
        {
          id: 'groupme',
          label: 'GroupMe',
          inviteField: 'groupme_invited',
          url: 'https://groupme.com/join_group/12345',
          code: 'GYM2027',
        },
        {
          id: 'teamreach',
          label: 'TeamReach',
          inviteField: 'teamreach_invited',
          url: 'https://www.teamreach.com/',
          code: 'TARHEELS27',
        },
      ],
    });
    expect(formatChatChannelList(links.chatChannels)).toBe(
      'GroupMe & TeamReach',
    );
  });

  it('supports GroupMe-only, TeamReach-only, case-insensitivity, and custom order', () => {
    const groupMeOnly = resolveChatChannels({
      VITE_CHAT_CHANNELS: ' GroupMe ',
      VITE_GROUPME_URL: 'https://groupme.com/join/abc',
      VITE_TEAMREACH_CODE: 'IGNORED',
    });
    expect(groupMeOnly).toEqual([
      {
        id: 'groupme',
        label: 'GroupMe',
        inviteField: 'groupme_invited',
        url: 'https://groupme.com/join/abc',
        code: null,
      },
    ]);
    expect(formatChatChannelList(groupMeOnly)).toBe('GroupMe');

    const teamReachOnly = resolveChatChannels({
      VITE_CHAT_CHANNELS: 'TEAMREACH',
      VITE_TEAMREACH_CODE: 'HEELS27',
    });
    expect(teamReachOnly).toEqual([
      {
        id: 'teamreach',
        label: 'TeamReach',
        inviteField: 'teamreach_invited',
        url: null,
        code: 'HEELS27',
      },
    ]);
    expect(formatChatChannelList(teamReachOnly)).toBe('TeamReach');

    const reversed = resolveChatChannels({
      VITE_CHAT_CHANNELS: 'teamreach, groupme, teamreach',
    });
    expect(reversed.map((ch) => ch.id)).toEqual(['teamreach', 'groupme']);
  });

  it('returns the neutral fallback message when an enabled channel has no public URL or code', () => {
    expect(formatChannelAccessHint({ url: null, code: null })).toBe(
      CHAT_INVITE_FALLBACK_MESSAGE,
    );
    expect(
      formatChannelAccessHint({
        url: 'https://groupme.com/join/abc',
        code: null,
      }),
    ).toBe('Join once your eligibility is cleared.');
    expect(
      formatChannelAccessHint({ url: null, code: 'TARHEELS27' }),
    ).toBe('Join once your eligibility is cleared.');
  });

  it('checks memberNeedsChatInvite strictly against active channels only', () => {
    const groupMeOnly = resolveChatChannels({ VITE_CHAT_CHANNELS: 'groupme' });
    const teamReachOnly = resolveChatChannels({
      VITE_CHAT_CHANNELS: 'teamreach',
    });
    const both = resolveChatChannels({
      VITE_CHAT_CHANNELS: 'groupme,teamreach',
    });

    const clearedOnlyGroupMe = {
      dse_status: 'Approved-Active',
      dues_status: 'paid',
      groupme_invited: true,
      teamreach_invited: false,
    };
    const clearedNotInvited = {
      dse_status: 'Approved-Active',
      dues_status: 'exempt',
      groupme_invited: false,
      teamreach_invited: false,
    };
    const notCleared = {
      dse_status: 'Pending',
      dues_status: 'unpaid',
      groupme_invited: false,
      teamreach_invited: false,
    };

    expect(memberNeedsChatInvite(clearedOnlyGroupMe, both)).toBe(true);
    expect(memberNeedsChatInvite(clearedOnlyGroupMe, groupMeOnly)).toBe(false);
    expect(memberNeedsChatInvite(clearedOnlyGroupMe, teamReachOnly)).toBe(true);
    expect(memberNeedsChatInvite(clearedNotInvited, groupMeOnly)).toBe(true);
    expect(memberNeedsChatInvite(notCleared, both)).toBe(false);
  });
});
