import { describe, expect, it } from 'vitest';
import { resolveClubLinks } from './clubLinks';

describe('resolveClubLinks', () => {
  it('uses defaults when env overrides are absent or blank', () => {
    const links = resolveClubLinks({
      VITE_DSE_URL: '   ',
      VITE_TEAMREACH_CODE: '',
    });

    expect(links.dseUrl).toBe(
      'https://unc.dserec.com/online/clubsports/club/15/registration',
    );
    expect(links.dueflowUrl).toBe(
      'https://club-gymnastics-at-unc-ch-1.shop.dueflow.co/shop/uX0D4zrysZCi1Y8VsWFlJ',
    );
    expect(links.teamReachUrl).toBe('https://www.teamreach.com/');
    expect(links.teamReachCode).toBe('UNC-GYM-CODE');
  });

  it('applies trimmed VITE_* overrides when provided', () => {
    const links = resolveClubLinks({
      VITE_DSE_URL: ' https://unc.dserec.com/online/gymnastics ',
      VITE_DUEFLOW_URL: 'https://pay.dueflow.co/unc-gym',
      VITE_TEAMREACH_URL: 'https://teamreach.com/app',
      VITE_TEAMREACH_CODE: ' TARHEELS27 ',
    });

    expect(links).toEqual({
      dseUrl: 'https://unc.dserec.com/online/gymnastics',
      dueflowUrl: 'https://pay.dueflow.co/unc-gym',
      teamReachUrl: 'https://teamreach.com/app',
      teamReachCode: 'TARHEELS27',
    });
  });
});
