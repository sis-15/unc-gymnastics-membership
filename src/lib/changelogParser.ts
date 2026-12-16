export interface ChangelogSection {
  heading: string;
  date: string | null;
  title: string;
  items: string[];
}

const DATE_HEADING_REGEX = /^(\d{4}-\d{2}-\d{2})\s*(?:—|–|-|:)\s*(.+)$/;

/**
 * Parses `CHANGELOG.md` (`## YYYY-MM-DD — Title` sections and `- ` bullet entries)
 * into structured milestone sections for the `/admin` Changelog modal.
 */
export function parseChangelog(rawMarkdown: string): ChangelogSection[] {
  const sections: ChangelogSection[] = [];
  let current: ChangelogSection | null = null;

  for (const rawLine of rawMarkdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    if (line.startsWith('## ')) {
      const heading = line.slice(3).trim();
      if (!heading) {
        continue;
      }

      const dateMatch = DATE_HEADING_REGEX.exec(heading);
      current = {
        heading,
        date: dateMatch ? dateMatch[1] : null,
        title: dateMatch ? dateMatch[2].trim() : heading,
        items: [],
      };
      sections.push(current);
      continue;
    }

    if ((line.startsWith('- ') || line.startsWith('* ')) && current) {
      const itemText = line.slice(2).trim();
      if (itemText) {
        current.items.push(itemText);
      }
    }
  }

  return sections;
}
