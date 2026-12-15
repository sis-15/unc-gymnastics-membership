import { useState, type FormEvent } from 'react';
import { getExceptionBadges } from '../lib/dashboardMetrics';
import type { CurrentTermMembership, DuesStatus } from '../types/database';

interface MembersTableProps {
  members: CurrentTermMembership[];
  mode: 'exceptions' | 'all';
  emptyMessage: string;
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

export function MembersTable({
  members,
  mode,
  emptyMessage,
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

  if (members.length === 0) {
    return <p className="empty-state">{emptyMessage}</p>;
  }

  return (
    <div className="table-scroll">
      <table className="members-table">
        <thead>
          <tr>
            <th>Member</th>
            <th>Status / Issues</th>
            <th>DSE Status</th>
            <th>Dues Status</th>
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
  );
}
