import { useEffect, useMemo, type ReactNode } from 'react';
import changelogRaw from '../../CHANGELOG.md?raw';
import { parseChangelog } from '../lib/changelogParser';
import { SpotlightCard } from './SpotlightCard';

interface ChangelogModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const INLINE_TOKEN_REGEX = /(\*\*[^*]+\*\*|`[^`]+`)/g;

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(INLINE_TOKEN_REGEX);
  return parts
    .filter((part) => part.length > 0)
    .map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return <strong key={index}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        return <code key={index}>{part.slice(1, -1)}</code>;
      }
      return <span key={index}>{part}</span>;
    });
}

export function ChangelogModal({ isOpen, onClose }: ChangelogModalProps) {
  const sections = useMemo(() => parseChangelog(changelogRaw), []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <SpotlightCard
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="changelog-modal-title"
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">Release Notes</span>
            <h2 id="changelog-modal-title">Changelog</h2>
          </div>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Close changelog"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="modal-body">
          {sections.length === 0 ? (
            <p className="empty-state">No changelog entries recorded yet.</p>
          ) : (
            <div className="changelog-sections">
              {sections.map((section) => (
                <section key={section.heading} className="changelog-section">
                  <div className="changelog-section-head">
                    {section.date && (
                      <span className="tag-mono tabular-cell changelog-date">
                        {section.date}
                      </span>
                    )}
                    <h3>{section.title}</h3>
                  </div>

                  {section.items.length > 0 && (
                    <ul className="changelog-list">
                      {section.items.map((item, idx) => (
                        <li key={idx}>{renderInlineMarkdown(item)}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      </SpotlightCard>
    </div>
  );
}
