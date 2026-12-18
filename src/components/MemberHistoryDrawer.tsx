import { useCallback, useEffect, useState } from 'react';
import {
  computeAuditDiff,
  extractRevertPayload,
} from '../lib/adminWorkflows';
import {
  fetchMemberAuditHistory,
  revertMemberMembership,
} from '../lib/membershipApi';
import type {
  CurrentTermMembership,
  MemberAuditLogEntry,
} from '../types/database';

interface MemberHistoryDrawerProps {
  member: CurrentTermMembership;
  activeTermId: string;
  onClose: () => void;
  onReverted: () => Promise<void>;
}

function formatAuditTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function MemberHistoryDrawer({
  member,
  activeTermId,
  onClose,
  onReverted,
}: MemberHistoryDrawerProps) {
  const [entries, setEntries] = useState<MemberAuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [revertingId, setRevertingId] = useState<number | null>(null);
  const [revertNotice, setRevertNotice] = useState<string | null>(null);

  const reloadHistory = useCallback(async () => {
    const data = await fetchMemberAuditHistory(activeTermId, member.unc_email);
    setEntries(data);
  }, [activeTermId, member.unc_email]);

  useEffect(() => {
    let mounted = true;

    void fetchMemberAuditHistory(activeTermId, member.unc_email)
      .then((data) => {
        if (mounted) {
          setEntries(data);
          setErrorMessage(null);
        }
      })
      .catch((err: unknown) => {
        if (mounted) {
          setErrorMessage(
            err instanceof Error ? err.message : 'Failed to load audit history.',
          );
        }
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [activeTermId, member.unc_email]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && revertingId === null) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, revertingId]);

  async function handleConfirmRevert(entry: MemberAuditLogEntry) {
    setRevertingId(entry.id);
    setErrorMessage(null);
    setRevertNotice(null);
    try {
      await revertMemberMembership(
        member.unc_email,
        activeTermId,
        entry.old_data,
      );
      setConfirmingId(null);
      await onReverted();
      await reloadHistory();
      setRevertNotice('State reverted and logged in audit history.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to revert member state.',
      );
    } finally {
      setRevertingId(null);
    }
  }

  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && revertingId === null) {
          onClose();
        }
      }}
    >
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-drawer-title"
      >
        <div className="drawer-header">
          <div>
            <span className="eyebrow">Audit History · {activeTermId}</span>
            <h2 id="history-drawer-title">{member.name}</h2>
            <p className="member-email">{member.unc_email}</p>
          </div>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Close member history"
            disabled={revertingId !== null}
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="drawer-body">
          {errorMessage && (
            <div className="alert alert-error" role="alert">
              {errorMessage}
            </div>
          )}

          {revertNotice && (
            <div className="alert alert-success" role="status">
              {revertNotice}
            </div>
          )}

          {loading ? (
            <p className="loading-state">Loading audit history…</p>
          ) : entries.length === 0 ? (
            <p className="empty-state">
              No audit events recorded for this member in {activeTermId} yet.
            </p>
          ) : (
            <ol className="audit-timeline">
              {entries.map((entry) => {
                const diffs = computeAuditDiff(entry.old_data, entry.new_data);
                const canRevert =
                  entry.action === 'UPDATE' &&
                  extractRevertPayload(entry.old_data) !== null;
                const isConfirming = confirmingId === entry.id;
                const isReverting = revertingId === entry.id;

                return (
                  <li key={entry.id} className="audit-entry">
                    <div className="audit-entry-head">
                      <div className="audit-entry-meta">
                        <span
                          className={`tag-mono audit-action-${entry.action.toLowerCase()}`}
                        >
                          {entry.action}
                        </span>
                        <span className="tag-mono audit-actor">
                          {entry.changed_by}
                        </span>
                      </div>
                      <span className="muted tabular-cell audit-time">
                        {formatAuditTimestamp(entry.changed_at)}
                      </span>
                    </div>

                    {diffs.length > 0 ? (
                      <ul className="audit-diff-list">
                        {diffs.map((diff) => (
                          <li key={diff.field} className="audit-diff-item">
                            <span className="tag-mono">{diff.label}:</span>{' '}
                            <code>{diff.oldDisplay}</code>{' '}
                            <span aria-hidden="true">→</span>{' '}
                            <code>{diff.newDisplay}</code>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted audit-no-diff">
                        No tracked field differences.
                      </p>
                    )}

                    {canRevert && (
                      <div className="audit-revert-block">
                        {isConfirming ? (
                          <div className="audit-confirm-box">
                            <p className="muted">
                              Restore editable fields to their values before
                              this update?
                            </p>
                            <div className="audit-confirm-actions">
                              <button
                                type="button"
                                className="btn btn-primary btn-small"
                                disabled={revertingId !== null}
                                onClick={() => handleConfirmRevert(entry)}
                              >
                                {isReverting ? 'Reverting…' : 'Confirm Revert'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-small"
                                disabled={revertingId !== null}
                                onClick={() => setConfirmingId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn-ghost btn-ghost-primary"
                            disabled={revertingId !== null}
                            onClick={() => setConfirmingId(entry.id)}
                          >
                            Revert to this state
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </aside>
    </div>
  );
}
