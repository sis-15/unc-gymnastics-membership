import { describe, expect, it } from 'vitest';
import {
  OFFICER_GUIDE_STATUS_LEGEND,
  ROSTER_PRESET_STYLES,
  SEMANTIC_TONE_CLASSES,
  getActiveFlagTone,
  getCompetitionPaymentTone,
  getDseStatusTone,
  getDuesSourceTone,
  getDuesStatusTone,
  getExceptionBadgeTone,
  getInviteStatusTone,
} from './statusStyles';

describe('semantic status styles', () => {
  it('maps roster filter presets to distinct, non-colliding color families', () => {
    expect(ROSTER_PRESET_STYLES.all.tone).toBe('slate');
    expect(ROSTER_PRESET_STYLES.cleared.tone).toBe('emerald');
    expect(ROSTER_PRESET_STYLES.needs_dues.tone).toBe('amber');
    expect(ROSTER_PRESET_STYLES.needs_dse.tone).toBe('rose');
    expect(ROSTER_PRESET_STYLES.needs_invite.tone).toBe('violet');
    expect(ROSTER_PRESET_STYLES.incomplete.tone).toBe('slate');

    // Needs DSE (rose) and Needs Invite (violet) must never share a color family
    expect(ROSTER_PRESET_STYLES.needs_dse.tone).not.toBe(
      ROSTER_PRESET_STYLES.needs_invite.tone,
    );
    expect(ROSTER_PRESET_STYLES.needs_dues.tone).not.toBe(
      ROSTER_PRESET_STYLES.needs_dse.tone,
    );
  });

  it('assigns non-colliding tones to DSE statuses vs invite indicators', () => {
    expect(getDseStatusTone('Approved-Active')).toBe('emerald');
    expect(getDseStatusTone('Approved')).toBe('sky');
    expect(getDseStatusTone('Pending')).toBe('amber');
    expect(getDseStatusTone('not_present')).toBe('rose');

    // Violet is reserved for pending chat-invite indicators, never not_present
    expect(getInviteStatusTone(true)).toBe('emerald');
    expect(getInviteStatusTone(false)).toBe('violet');
    expect(getDseStatusTone('not_present')).not.toBe(getInviteStatusTone(false));
  });

  it('maps dues status, source, competition payment, exception badges, and active flags cleanly', () => {
    expect(getDuesStatusTone('paid')).toBe('emerald');
    expect(getDuesStatusTone('unpaid')).toBe('amber');
    expect(getDuesStatusTone('exempt')).toBe('sky');

    expect(getDuesSourceTone('dueflow')).toBe('emerald');
    expect(getDuesSourceTone('full_year')).toBe('sky');
    expect(getDuesSourceTone('exec')).toBe('sky');
    expect(getDuesSourceTone('manual')).toBe('slate');
    expect(getDuesSourceTone(null)).toBe('slate');

    expect(getCompetitionPaymentTone('paid')).toBe('emerald');
    expect(getCompetitionPaymentTone('waived')).toBe('sky');
    expect(getCompetitionPaymentTone('unpaid')).toBe('amber');

    expect(getExceptionBadgeTone('not_present')).toBe('rose');
    expect(getExceptionBadgeTone('dse_incomplete')).toBe('amber');
    expect(getExceptionBadgeTone('dues_unpaid')).toBe('amber');

    expect(getActiveFlagTone(true)).toBe('emerald');
    expect(getActiveFlagTone(false)).toBe('slate');
  });

  it('defines CSS tone classes and all 6 distinct tones in the Officer Guide legend', () => {
    const tones = OFFICER_GUIDE_STATUS_LEGEND.map((entry) => entry.tone);
    expect(new Set(tones)).toEqual(
      new Set(['emerald', 'amber', 'rose', 'violet', 'sky', 'slate']),
    );

    for (const tone of tones) {
      expect(SEMANTIC_TONE_CLASSES[tone]).toMatch(/^tone-/);
    }
  });
});
