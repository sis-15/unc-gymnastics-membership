import { describe, expect, it } from 'vitest';
import changelogRaw from '../../CHANGELOG.md?raw';
import { parseChangelog } from './changelogParser';

describe('parseChangelog', () => {
  it('parses milestone headings, dates, and bullet items', () => {
    const sample = [
      '# Changelog',
      '',
      'Intro paragraph ignored cleanly.',
      '',
      '## 2026-12-16 — Roster Tools & Normalization',
      '',
      '- Added preset filter chips (`All`, `Cleared`).',
      '* Normalized `@email.unc.edu` aliases.',
      '',
      '## Unreleased Fixes',
      '- Small layout polish.',
    ].join('\n');

    expect(parseChangelog(sample)).toEqual([
      {
        heading: '2026-12-16 — Roster Tools & Normalization',
        date: '2026-12-16',
        title: 'Roster Tools & Normalization',
        items: [
          'Added preset filter chips (`All`, `Cleared`).',
          'Normalized `@email.unc.edu` aliases.',
        ],
      },
      {
        heading: 'Unreleased Fixes',
        date: null,
        title: 'Unreleased Fixes',
        items: ['Small layout polish.'],
      },
    ]);
  });

  it('parses the repository CHANGELOG.md cleanly with milestone entries', () => {
    const sections = parseChangelog(changelogRaw);
    expect(sections.length).toBeGreaterThanOrEqual(3);
    for (const section of sections) {
      expect(section.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(section.title.length).toBeGreaterThan(0);
      expect(section.items.length).toBeGreaterThan(0);
    }
  });
});
