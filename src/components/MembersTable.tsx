import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  formatMemberEmailsForBcc,
  getExceptionBadges,
  type RosterSortConfig,
  type RosterSortField,
} from '../lib/dashboardMetrics';
import type { CurrentTermMembership, DuesStatus } from '../types/database';

interface MembersTableProps {
  members: CurrentTermMembership[];
  mode: 'exceptions' | 'all';
  emptyMessage: string;
  filterToolbar?: ReactNode;
  sortConfig: RosterSortConfig;
  onSortChange: (field: RosterSortField) => void;
  onUpdateDuesStatus: (uncEmail: string, duesStatus: DuesStatus) => Promise<void>;
  onAddPaymentEmail: (
    uncEmail: string,
    currentPaymentEmails: string[],
    newEmail: string,
  ) => Promise<void>;
  onRemovePaymentEmail: (
    uncEmail: string,
    currentPaymentEmails: string[],
    emailToRemove: string,
  ) => Promise<void>;
}

const DUES_OPTIONS: readonly DuesStatus[] = ['unpaid', 'paid', 'exempt'];

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function getAriaSort(
  sortConfig: RosterSortConfig,
  field: RosterSortField,
): 'ascending' | 'descending' | 'none' {
  if (sortConfig.field !== field) {
    return 'none';
  }
  return sortConfig.direction === 'asc' ? 'ascending' : 'descending';
}

function getSortSymbol(
  sortConfig: RosterSortConfig,
  field: RosterSortField,
): string {
  if (sortConfig.field !== field) {
    return '↕';
  }
  return sortConfig.direction === 'asc' ? '↑' : '↓';
}

export function MembersTable({
  members,
  mode,
  emptyMessage,
  filterToolbar,
  sortConfig,
  onSortChange,
  onUpdateDuesStatus,
  onAddPaymentEmail,
  onRemovePaymentEmail,
}: MembersTableProps) {
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [editingPaymentFor, setEditingPaymentFor] = useState<string | null>(
    null,
  );
  const [newPaymentEmail, setNewPaymentEmail] = useState('');
  const [rowError, setRowError] = useState<{
    email: string;
    message: string;
  } | null>(null);
  const [copiedState, setCopiedState] = useState<{
    count: number;
    text: string;
  } | null>(null);
  const [fallbackCopyText, setFallbackCopyText] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const emailList = formatMemberEmailsForBcc(members);
  const showCopiedConfirmation =
    copiedState !== null && copiedState.text === emailList.text;

  async function handleCopyEmails() {
    if (emailList.count === 0) {
      return;
    }

    const copied = await copyTextWithFallback(emailList.text);
    if (!copied) {
      setCopiedState(null);
      setFallbackCopyText(emailList.text);
      return;
    }

    setFallbackCopyText(null);
    setCopiedState({ count: emailList.count, text: emailList.text });

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedState(null);
      copyTimerRef.current = null;
    }, 2500);
  }

  async function handleDuesChange(uncEmail: string, nextStatus: DuesStatus) {
    setBusyEmail(uncEmail);
    setRowError(null);
    try {
      await onUpdateDuesStatus(uncEmail, nextStatus);
    } catch (err) {
      setRowError({
        email: uncEmail,
        message:
          err instanceof Error ? err.message : 'Failed to update dues status.',
      });
    } finally {
      setBusyEmail(null);
    }
  }

  async function handleAddEmailSubmit(
    event: FormEvent<HTMLFormElement>,
    member: CurrentTermMembership,
  ) {
    event.preventDefault();
    setBusyEmail(member.unc_email);
    setRowError(null);
    try {
      await onAddPaymentEmail(
        member.unc_email,
        member.payment_emails,
        newPaymentEmail,
      );
      setNewPaymentEmail('');
      setEditingPaymentFor(null);
    } catch (err) {
      setRowError({
        email: member.unc_email,
        message:
          err instanceof Error ? err.message : 'Failed to add payment email.',
      });
    } finally {
      setBusyEmail(null);
    }
  }

  async function handleRemoveEmail(
    member: CurrentTermMembership,
    emailToRemove: string,
  ) {
    setBusyEmail(member.unc_email);
    setRowError(null);
    try {
      await onRemovePaymentEmail(
        member.unc_email,
        member.payment_emails,
        emailToRemove,
      );
    } catch (err) {
      setRowError({
        email: member.unc_email,
        message:
          err instanceof Error
            ? err.message
            : 'Failed to remove payment email.',
      });
    } finally {
      setBusyEmail(null);
    }
  }

  const controlsBar = (
    <div className="roster-controls-bar">
      {filterToolbar ?? <div />}
      <div className="copy-emails-wrap">
        <span className="copy-bcc-hint" title="Comma-separated for Gmail BCC">
          Gmail BCC
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-small tabular-cell"
          disabled={emailList.count === 0}
          title="Copy deduplicated @unc.edu emails formatted for Gmail BCC"
          onClick={handleCopyEmails}
        >
          {showCopiedConfirmation
            ? `Copied ${copiedState.count} emails`
            : `Copy Emails (${emailList.count})`}
        </button>
      </div>
    </div>
  );

  const fallbackRow = fallbackCopyText !== null && (
    <div className="copy-fallback-row">
      <span className="muted">
        Clipboard unavailable — copy Gmail BCC list:
      </span>
      <input
        type="text"
        className="table-input"
        aria-label="Gmail BCC email list"
        value={fallbackCopyText}
        readOnly
        onFocus={(event) => event.currentTarget.select()}
      />
      <button
        type="button"
        className="btn-ghost"
        onClick={() => setFallbackCopyText(null)}
      >
        Dismiss
      </button>
    </div>
  );

  if (members.length === 0) {
    return (
      <>
        {controlsBar}
        <p className="empty-state">{emptyMessage}</p>
      </>
    );
  }

  return (
    <>
      {controlsBar}
      {fallbackRow}
      <div className="table-scroll">
        <table className="members-table">
          <thead>
            <tr>
              <th aria-sort={getAriaSort(sortConfig, 'name')}>
                <button
                  type="button"
                  className={`sort-header-btn ${
                    sortConfig.field === 'name' ? 'is-sorted' : ''
                  }`}
                  onClick={() => onSortChange('name')}
                >
                  <span>Member</span>
                  <span className="sort-indicator" aria-hidden="true">
                    {getSortSymbol(sortConfig, 'name')}
                  </span>
                </button>
              </th>
              <th>Status / Issues</th>
              <th aria-sort={getAriaSort(sortConfig, 'dse_status')}>
                <button
                  type="button"
                  className={`sort-header-btn ${
                    sortConfig.field === 'dse_status' ? 'is-sorted' : ''
                  }`}
                  onClick={() => onSortChange('dse_status')}
                >
                  <span>DSE Status</span>
                  <span className="sort-indicator" aria-hidden="true">
                    {getSortSymbol(sortConfig, 'dse_status')}
                  </span>
                </button>
              </th>
              <th aria-sort={getAriaSort(sortConfig, 'dues_status')}>
                <button
                  type="button"
                  className={`sort-header-btn ${
                    sortConfig.field === 'dues_status' ? 'is-sorted' : ''
                  }`}
                  onClick={() => onSortChange('dues_status')}
                >
                  <span>Dues Status</span>
                  <span className="sort-indicator" aria-hidden="true">
                    {getSortSymbol(sortConfig, 'dues_status')}
                  </span>
                </button>
              </th>
              <th>Linked Payment Emails</th>
            </tr>
          </thead>
        <tbody>
          {members.map((member) => {
            const badges = getExceptionBadges(member);
            const isBusy = busyEmail === member.unc_email;
            const isAddingEmail = editingPaymentFor === member.unc_email;
            const hasError = rowError?.email === member.unc_email;

            return (
              <tr key={member.id}>
                <td>
                  <div className="member-name">{member.name}</div>
                  <div className="member-email">{member.unc_email}</div>
                  {hasError && (
                    <div className="row-error" role="alert">
                      {rowError.message}
                    </div>
                  )}
                </td>

                <td>
                  <div className="status-stack">
                    {member.is_active ? (
                      <span className="status-indicator status-active">
                        <span className="status-dot" aria-hidden="true" />
                        Active
                      </span>
                    ) : badges.length > 0 ? (
                      badges.map((badge) => (
                        <span
                          key={badge.kind}
                          className={`status-indicator status-${badge.kind}`}
                        >
                          <span className="status-dot" aria-hidden="true" />
                          {badge.label}
                        </span>
                      ))
                    ) : (
                      <span className="status-indicator status-dse_incomplete">
                        <span className="status-dot" aria-hidden="true" />
                        {mode === 'exceptions' ? 'Needs review' : 'Inactive'}
                      </span>
                    )}
                  </div>
                </td>

                <td>
                  <span className="tag-mono">{member.dse_status}</span>
                </td>

                <td>
                  <select
                    aria-label={`Dues status for ${member.name}`}
                    className="dues-select"
                    value={member.dues_status}
                    disabled={isBusy}
                    onChange={(event) =>
                      handleDuesChange(
                        member.unc_email,
                        event.target.value as DuesStatus,
                      )
                    }
                  >
                    {DUES_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </td>

                <td>
                  <div className="payment-emails-cell">
                    <div className="email-chips">
                      {member.payment_emails.map((email) => (
                        <span key={email} className="email-chip">
                          {email}
                          <button
                            type="button"
                            className="chip-remove"
                            aria-label={`Remove ${email}`}
                            disabled={isBusy}
                            onClick={() => handleRemoveEmail(member, email)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>

                    {isAddingEmail ? (
                      <form
                        className="inline-email-form"
                        onSubmit={(event) => handleAddEmailSubmit(event, member)}
                      >
                        <input
                          type="email"
                          value={newPaymentEmail}
                          onChange={(event) =>
                            setNewPaymentEmail(event.target.value)
                          }
                          placeholder="parent@gmail.com"
                          aria-label={`New payment email for ${member.name}`}
                          required
                          autoFocus
                        />
                        <button
                          type="submit"
                          className="btn btn-small btn-primary"
                          disabled={isBusy}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-small btn-secondary"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingPaymentFor(null);
                            setNewPaymentEmail('');
                            setRowError(null);
                          }}
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="btn-link btn-small-link"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingPaymentFor(member.unc_email);
                          setNewPaymentEmail('');
                          setRowError(null);
                        }}
                      >
                        + Link email
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
          </tbody>
        </table>
      </div>
    </>
  );
}
